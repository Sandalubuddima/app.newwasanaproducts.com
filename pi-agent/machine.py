"""Talks to the Hikvision machine over ISAPI (HTTP with digest login), one request at a time.

It can read the clock, users and punches, add, change or delete ONE user at a time, and set the clock.
There is deliberately no code here that reads fingerprints, clears logs or changes any other setting.

Checked on the real DS-K1A8503EF, firmware V1.4.1 build 240318: the clock and access events.
"""

from __future__ import annotations

import hashlib
import http.client
import json
import re
import secrets
import time
import unicodedata
import xml.etree.ElementTree as ET
from collections.abc import Callable
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from urllib.parse import urlsplit
from urllib.request import parse_http_list, parse_keqv_list

SRI_LANKA = timezone(timedelta(hours=5, minutes=30))
USER_ID = re.compile(r"[A-Za-z0-9_-]{1,32}")
MAX_REPLY = 4 * 1024 * 1024
# The machine locks an address after a few refused logins, even when the password is right.
LOGIN_PAUSE = 600  # seconds to wait after a refused login
LOCK_MARGIN = 30  # extra seconds after the machine says the lock ends
LONGEST_LOCK = 3600  # then ask the machine again
LOGIN_REUSE = 20  # seconds. An expired login may count as a refused one, so do not get close to that.

USER_INFO = "/ISAPI/AccessControl/UserInfo"
NEW_USER = {
    "userType": "normal",
    "Valid": {
        "enable": True,
        "beginTime": "2020-01-01T00:00:00",
        "endTime": "2037-12-31T23:59:59",
        "timeType": "local",
    },
    "doorRight": "1",
    "RightPlan": [{"doorNo": 1, "planTemplateNo": "1"}],
}

TIME = "/ISAPI/System/time"
FINGERPRINT_ACCEPTED = 38  # The "minor" number of an event. Its "major" is 5.


@dataclass(frozen=True)
class Punch:
    serial: int | None
    user_id: str
    at: datetime
    minor: int


class MachineError(Exception):
    """`code` goes to the server and is shown in the employee list."""

    def __init__(self, code: str, message: str = ""):
        super().__init__(f"{code}: {message}" if message else code)
        self.code = code
        self.message = message


class Machine:
    def __init__(self, url: str, user: str, password: str, timeout: float = 8):
        parts = urlsplit(url)
        if parts.scheme != "http" or not parts.hostname:
            raise ValueError("MACHINE_URL must look like http://192.168.1.64")
        self.host, self.port = parts.hostname, parts.port or 80
        self.user, self.password, self.timeout = user, password, timeout
        self.challenge: dict[str, str] | None = None
        self.nonce_count = 0
        self.login_blocked_until = 0.0
        self.login_problem = ""
        self.login_works = False  # has the machine accepted a login since the last problem?
        self.challenge_at = 0.0
        self.limits: dict | None = None

    # --- HTTP ---------------------------------------------------------------

    def _forget_login(self) -> None:
        self.challenge = None
        self.nonce_count = 0

    def _pause_logins(self, seconds: float, problem: str) -> MachineError:
        self._forget_login()
        self.login_works = False
        self.login_blocked_until = time.monotonic() + seconds
        self.login_problem = problem
        return MachineError("login_failed", problem)

    def _lock_seconds(self) -> int | None:
        """How long this address is still locked, None if it is not. Asks without a login."""
        self._forget_login()
        try:
            _, reply, _ = self._send("GET", "/ISAPI/Security/userCheck", None)
            fields = _xml(reply)
        except MachineError:
            return None
        if fields.get("lockStatus") != "lock":
            return None
        seconds = fields.get("unlockTime", "")
        return min(int(seconds), LONGEST_LOCK) if re.fullmatch(r"[0-9]{1,9}", seconds) else LOGIN_PAUSE

    def _stop_if_locked(self) -> None:
        seconds = self._lock_seconds()
        if seconds is not None:
            raise self._pause_logins(seconds + LOCK_MARGIN, _lock_text(seconds))

    def _login_header(self, method: str, path: str) -> str:
        c = self.challenge or {}
        name = c.get("algorithm", "MD5").upper()
        if name not in ("MD5", "SHA-256") or ("qop" in c and "auth" not in re.split(r"[,\s]+", c["qop"])):
            self._forget_login()
            raise MachineError("machine_error", "The machine uses an unknown login method")

        def digest(text: str) -> str:
            data = text.encode()
            return (hashlib.sha256(data) if name == "SHA-256" else hashlib.md5(data)).hexdigest()

        realm, nonce = c.get("realm", ""), c.get("nonce", "")
        first = digest(f"{self.user}:{realm}:{self.password}")
        second = digest(f"{method}:{path}")
        header = f'Digest username="{self.user}", realm="{realm}", nonce="{nonce}", uri="{path}", algorithm={name}'
        if "opaque" in c:
            header += f', opaque="{c["opaque"]}"'
        if "qop" in c:
            self.nonce_count += 1
            count, client = f"{self.nonce_count:08x}", secrets.token_hex(8)
            answer = digest(f"{first}:{nonce}:{count}:{client}:auth:{second}")
            return f'{header}, qop=auth, nc={count}, cnonce="{client}", response="{answer}"'
        return f'{header}, response="{digest(f"{first}:{nonce}:{second}")}"'

    def _send(self, method: str, path: str, body: bytes | None) -> tuple[int, bytes, str]:
        headers = {"Connection": "close"}
        if body is not None:
            headers["Content-Type"] = "application/xml" if body.startswith(b"<") else "application/json"
        if self.challenge:
            headers["Authorization"] = self._login_header(method, path)
        connection = http.client.HTTPConnection(self.host, self.port, timeout=self.timeout)
        try:
            connection.request(method, path, body, headers)
            response = connection.getresponse()
            data = response.read(MAX_REPLY + 1)
            return response.status, data, response.getheader("WWW-Authenticate") or ""
        except (OSError, http.client.HTTPException) as error:
            raise MachineError("machine_offline", type(error).__name__) from None
        finally:
            connection.close()

    def request(self, method: str, path: str, body: dict | bytes | None = None) -> tuple[int, bytes]:
        if time.monotonic() < self.login_blocked_until:
            raise MachineError("login_failed", self.login_problem)
        data = json.dumps(body, ensure_ascii=False).encode() if isinstance(body, dict) else body
        if self.challenge and time.monotonic() - self.challenge_at > LOGIN_REUSE:
            self._forget_login()
        had_login = self.challenge is not None
        status, reply, offer = self._send(method, path, data)
        # 401 means the request was not carried out, so sending it again is safe, also for add and delete.
        if status == 401 and had_login and not _is_digest(offer):
            # This machine refuses an expired login without offering a new one. Ask again without a login.
            self._forget_login()
            status, reply, offer = self._send(method, path, data)
        if status == 401:
            self._forget_login()
            if not _is_digest(offer):
                self._stop_if_locked()
                raise MachineError("machine_error", "The machine does not offer digest login")
            # Answer a new challenge once, never more: wrong logins lock the machine.
            if not self.login_works:
                self._stop_if_locked()  # After a start or a problem: do not log in to a locked machine.
            self.challenge = parse_keqv_list(parse_http_list(offer[7:]))
            self.challenge_at = time.monotonic()
            status, reply, _ = self._send(method, path, data)
            if status == 401:
                seconds = self._lock_seconds()
                if seconds is None:
                    raise self._pause_logins(LOGIN_PAUSE, "Wrong user name or password")
                raise self._pause_logins(max(seconds + LOCK_MARGIN, LOGIN_PAUSE), _lock_text(seconds))
            self.login_works = True
        if len(reply) > MAX_REPLY:
            raise MachineError("machine_error", "The reply was too large")
        return status, reply

    def _json(self, method: str, path: str, body: dict | None = None) -> dict:
        status, reply = self.request(method, f"{path}?format=json", body)
        try:
            data = json.loads(reply)
        except ValueError:
            data = None
        if status != 200:
            raise MachineError("machine_error", f"HTTP {status} {_status_text(data)}".strip())
        if not isinstance(data, dict):
            raise MachineError("machine_error", "The reply was not JSON")
        return data

    def _change(self, method: str, path: str, body: dict) -> None:
        """HTTP 200 is not enough: the body must say OK as well."""
        data = self._json(method, path, body)
        if data.get("statusCode") != 1 or str(data.get("statusString", "")).upper() != "OK":
            raise MachineError("machine_error", _status_text(data) or "No status in the reply")

    # --- Reading ------------------------------------------------------------

    def _read_time(self) -> tuple[bytes, dict[str, str]]:
        status, reply = self.request("GET", TIME)
        fields = _xml(reply) if status == 200 else {}
        if not fields.get("localTime"):
            raise MachineError("machine_error", f"No clock in the reply (HTTP {status})")
        return reply, fields

    def clock(self) -> datetime:
        """The machine's clock with the offset the machine itself states."""
        return _clock(self._read_time()[1])

    def set_clock(self, now: Callable[[], datetime], tolerance: float) -> bool:
        """Corrects the time and nothing else. True only if reading it back shows the right time and zone.

        Sends the machine's own reply back with a new time in it, so the zone and mode stay as they were.
        """
        original, before = self._read_time()
        if before.get("timeMode") != "manual" or _clock(before).utcoffset() != SRI_LANKA.utcoffset(None):
            return False
        # Twice: the first change can move the clock by hours on this machine.
        for _ in range(2):
            text = now().astimezone(SRI_LANKA).isoformat(timespec="seconds").encode()
            body, count = re.subn(rb"(<(?:\w+:)?localTime>)[^<]*(</)", rb"\g<1>" + text + rb"\g<2>", original)
            if count != 1:
                return False
            self.request("PUT", TIME, body)  # Whatever it answers, only reading back counts.
            _, after = self._read_time()
            zone_kept = after.get("timeZone") == before.get("timeZone") and _clock(after).utcoffset() == SRI_LANKA.utcoffset(None)
            if zone_kept and abs((_clock(after) - now()).total_seconds()) <= tolerance:
                return True
        return False

    def check_supported(self) -> dict:
        """Asks what the machine can do with users. Raises `not_supported` instead of guessing."""
        if self.limits is not None:
            return self.limits
        status, reply = self.request("GET", "/ISAPI/AccessControl/capabilities")
        if status >= 500:
            raise MachineError("machine_error", f"HTTP {status}")
        if status != 200 or _xml(reply).get("isSupportUserInfo") != "true":
            raise MachineError("not_supported", "The machine does not list user management")
        status, reply = self.request("GET", f"{USER_INFO}/capabilities?format=json")
        if status >= 500:
            raise MachineError("machine_error", f"HTTP {status}")
        try:
            info = json.loads(reply)["UserInfo"] if status == 200 else {}
            functions = set(re.split(r"[,\s]+", info["supportFunction"]["@opt"].lower()))
        except (ValueError, KeyError, TypeError, AttributeError):
            functions = set()
        # post = Record, put = Modify, get = Search, delete = Delete
        missing = {"post", "put", "get", "delete"} - functions
        if missing:
            raise MachineError("not_supported", f"Missing: {', '.join(sorted(missing))}")
        self.limits = {
            "name": _maximum(info.get("name")),
            "employeeNo": _maximum(info.get("employeeNo")),
            "results": _maximum((info.get("UserInfoSearchCond") or {}).get("maxResults")),
        }
        return self.limits

    def find_user(self, user_id: str) -> dict | None:
        search_id, position = secrets.token_hex(8), 0
        page_size = min(self.check_supported()["results"] or 30, 30)
        while True:
            data = self._json("POST", f"{USER_INFO}/Search", {
                "UserInfoSearchCond": {
                    "searchID": search_id,
                    "searchResultPosition": position,
                    "maxResults": page_size,
                    "EmployeeNoList": [{"employeeNo": user_id}],
                }
            }).get("UserInfoSearch")
            users, more = _page(data, "UserInfo")
            # Compare again here, in case the machine ignores the filter and lists everybody.
            for user in users:
                if str(user.get("employeeNo")) == user_id:
                    return user
            if not more:
                return None
            position += len(users)

    def count_users(self) -> int:
        data = self._json("POST", f"{USER_INFO}/Search", {
            "UserInfoSearchCond": {"searchID": secrets.token_hex(8), "searchResultPosition": 0, "maxResults": 1}
        }).get("UserInfoSearch")
        users, _ = _page(data, "UserInfo")
        total = data.get("totalMatches")
        if not isinstance(total, int):
            raise MachineError("machine_error", "The machine did not say how many users there are")
        return max(total, len(users))

    def punches(self, start: datetime, end: datetime, minors: frozenset[int]) -> list[Punch]:
        """Events of the given kinds that name a user. Times are exactly as the machine wrote them."""
        found, position, search_id = [], 0, secrets.token_hex(8)
        while True:
            data = self._json("POST", "/ISAPI/AccessControl/AcsEvent", {
                "AcsEventCond": {
                    "searchID": search_id,
                    "searchResultPosition": position,
                    "maxResults": 30,
                    "major": 5,
                    "minor": 0,
                    "startTime": start.isoformat(timespec="seconds"),
                    "endTime": end.isoformat(timespec="seconds"),
                }
            }).get("AcsEvent")
            events, more = _page(data, "InfoList")
            for event in events:
                user_id, serial = str(event.get("employeeNoString") or ""), event.get("serialNo")
                if event.get("major") != 5 or event.get("minor") not in minors or not USER_ID.fullmatch(user_id):
                    continue
                at = _time(str(event.get("time")))
                found.append(Punch(serial if isinstance(serial, int) else None, user_id, at, event["minor"]))
            if not more:
                return found
            position += len(events)

    # --- Changing one user --------------------------------------------------

    def add_user(self, user_id: str, name: str) -> None:
        self._change("POST", f"{USER_INFO}/Record", {"UserInfo": {"employeeNo": user_id, "name": name, **NEW_USER}})

    def rename_user(self, user: dict, name: str) -> None:
        """Sends the user's own settings back unchanged, so only the name differs."""
        settings = {key: user.get(key, default) for key, default in NEW_USER.items()}
        body = {"employeeNo": str(user["employeeNo"]), "name": name, **settings}
        self._change("PUT", f"{USER_INFO}/Modify", {"UserInfo": body})

    def delete_user(self, user_id: str) -> None:
        # An empty list can mean "everybody" to the machine, so never send one.
        if not USER_ID.fullmatch(user_id):
            raise ValueError("Refusing to delete without exactly one valid ID")
        self._change("PUT", f"{USER_INFO}/Delete", {"UserInfoDelCond": {"EmployeeNoList": [{"employeeNo": user_id}]}})


def same_name(a: str, b: str) -> bool:
    return unicodedata.normalize("NFC", a).strip() == unicodedata.normalize("NFC", b).strip()


def fingerprint_count(user: dict) -> int | None:
    """How many fingerprints the machine says there are. None when it does not say."""
    count = user.get("numOfFP")
    return count if isinstance(count, int) and not isinstance(count, bool) and 0 <= count <= 100 else None


def _lock_text(seconds: int) -> str:
    return f"The machine has locked out the Pi. It opens in about {seconds // 60 + 1} minutes"


def _is_digest(offer: str) -> bool:
    return offer.lower().startswith("digest ")


def _page(data: object, key: str) -> tuple[list[dict], bool]:
    if not isinstance(data, dict) or data.get("responseStatusStrg") not in ("OK", "MORE", "NO MATCH"):
        raise MachineError("machine_error", "Unexpected search reply")
    items = data.get(key) or []
    if not isinstance(items, list) or not all(isinstance(item, dict) for item in items):
        raise MachineError("machine_error", "Unexpected search reply")
    more = data["responseStatusStrg"] == "MORE"
    if more and not items:
        raise MachineError("machine_error", "The search did not finish")
    return items, more


def _status_text(data: object) -> str:
    """Only the machine's own status words: never echo a whole reply, it can hold personal data."""
    if not isinstance(data, dict):
        return ""
    words = [str(data[key])[:60] for key in ("statusString", "subStatusCode") if data.get(key)]
    return " ".join(words)


def _maximum(value: object) -> int | None:
    maximum = value.get("@max") if isinstance(value, dict) else None
    return maximum if isinstance(maximum, int) and maximum > 0 else None


def _xml(reply: bytes) -> dict[str, str]:
    if b"<!DOCTYPE" in reply or b"<!ENTITY" in reply:
        raise MachineError("machine_error", "Unexpected XML")
    try:
        root = ET.fromstring(reply)
    except ET.ParseError:
        raise MachineError("machine_error", "The reply was not XML") from None
    return {element.tag.rpartition("}")[2]: (element.text or "").strip() for element in root.iter()}


def _time(text: str) -> datetime:
    """Keeps the stated offset. Without one the result has none: never guess."""
    try:
        return datetime.fromisoformat(text.replace("Z", "+00:00"))
    except ValueError:
        raise MachineError("machine_error", "Unreadable time") from None


def _clock(fields: dict[str, str]) -> datetime:
    value = _time(fields["localTime"])
    if value.tzinfo:
        return value
    # Such as "CST-5:30:00". The sign is the other way round from +05:30.
    zone = re.fullmatch(r"[A-Za-z]*([+-]?)(\d{1,2}):(\d{2})(?::\d{2})?", fields.get("timeZone", ""))
    if not zone:
        raise MachineError("machine_error", "The machine does not state its time zone")
    offset = timedelta(hours=int(zone[2]), minutes=int(zone[3]))
    return value.replace(tzinfo=timezone(offset if zone[1] == "-" else -offset))
