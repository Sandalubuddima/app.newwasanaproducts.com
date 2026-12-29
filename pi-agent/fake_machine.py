"""A pretend Hikvision machine for tests. Listens on this computer only."""

from __future__ import annotations

import hashlib
import json
import re
import sys
import threading
import time
from datetime import datetime, timedelta, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.request import parse_http_list, parse_keqv_list

ZONE = timezone(timedelta(hours=5, minutes=30))
OK = {"statusCode": 1, "statusString": "OK", "subStatusCode": "ok"}
ERROR = {"statusCode": 6, "statusString": "Invalid Content", "subStatusCode": "badParameters"}


# The fields are exactly what the real machine answered to a locked Pi.
LOCKED = (
    '<userCheck version="2.0" xmlns="http://www.isapi.org/ver20/XMLSchema">'
    "<statusValue>401</statusValue><statusString>Unauthorized</statusString><isActivated>true</isActivated>"
    "<lockStatus>lock</lockStatus><unlockTime>949</unlockTime><retryLoginTime>0</retryLoginTime></userCheck>"
)


class FakeMachine:
    def __init__(self, port: int = 0, password: str = "secret-pass"):
        self.password = password
        self.users: dict[str, dict] = {}
        self.events: list[dict] = []
        self.requests: list[tuple[str, str]] = []
        self.bodies: list[dict] = []
        self.wrong_logins = 0
        self.logins: list[bool] = []  # every request: did it carry a login?
        self.active = self.most_active = 0
        # Switches for the ways a real machine can misbehave
        self.functions = "post,delete,put,get,setUp"
        self.write_reply: dict = OK
        self.ignore_writes = False
        self.ignore_filter = False
        self.show_fingerprints = True
        self.cut_names_at: int | None = None
        self.name_limit = 128
        self.nonce = "n1"
        self.silent_expiry = True  # like the real one: an expired login gets a 401 without a new challenge
        self.offer_login = True
        self.locked = False  # refuses every login, also with the right password
        self.lock_reply = LOCKED
        self.lock_after: int | None = None  # wrong logins
        self.lock_checks = 0
        self.clock_off = timedelta(0)
        self.zone = ZONE
        self.time_mode = "manual"
        self.clock_jumps = 0  # how many clock changes go wrong by 2.5 hours
        self.time_bodies: list[str] = []
        fake = self

        class Handler(BaseHTTPRequestHandler):
            def handle_any(self):
                fake.active += 1
                fake.most_active = max(fake.most_active, fake.active)
                try:
                    body = self.rfile.read(int(self.headers.get("Content-Length") or 0))
                    login = self.headers.get("Authorization")
                    fake.logins.append(login is not None)
                    if self.path == "/ISAPI/Security/userCheck":
                        fake.lock_checks += 1
                        content = fake.lock_reply.encode() if fake.locked else b""
                        self.send_response(401)
                        self.send_header("Content-Length", str(len(content)))
                        self.end_headers()
                        self.wfile.write(content)
                        return
                    if not fake.login_ok(self.command, self.path, login) or fake.locked:
                        self.send_response(401)
                        expired = login is not None and f'nonce="{fake.nonce}"' not in login
                        if fake.offer_login and not (expired and fake.silent_expiry):
                            self.send_header("WWW-Authenticate", f'Digest qop="auth", realm="DS-TEST", nonce="{fake.nonce}", stale="FALSE"')
                        self.send_header("Content-Length", "0")
                        self.end_headers()
                        return
                    fake.requests.append((self.command, self.path))
                    data = body.decode() if body.startswith(b"<") else json.loads(body) if body else None
                    if isinstance(data, dict):
                        fake.bodies.append(data)
                    status, reply = fake.answer(self.command, self.path, data)
                    content = reply.encode() if isinstance(reply, str) else json.dumps(reply, ensure_ascii=False).encode()
                    self.send_response(status)
                    self.send_header("Content-Length", str(len(content)))
                    self.end_headers()
                    self.wfile.write(content)
                finally:
                    fake.active -= 1

            do_GET = do_POST = do_PUT = do_DELETE = handle_any

            def log_message(self, *args):
                pass

        self.server = ThreadingHTTPServer(("127.0.0.1", port), Handler)
        self.url = f"http://127.0.0.1:{self.server.server_address[1]}"
        threading.Thread(target=self.server.serve_forever, kwargs={"poll_interval": 0.02}, daemon=True).start()

    def stop(self):
        self.server.shutdown()
        self.server.server_close()

    def login_ok(self, method: str, path: str, header: str | None) -> bool:
        if not header:
            return False
        got = parse_keqv_list(parse_http_list(header.removeprefix("Digest ")))
        if got["nonce"] != self.nonce:
            return False
        md5 = lambda text: hashlib.md5(text.encode()).hexdigest()
        first, second = md5(f"admin:DS-TEST:{self.password}"), md5(f"{method}:{path}")
        expected = md5(f"{first}:{self.nonce}:{got['nc']}:{got['cnonce']}:auth:{second}")
        if got["response"] == expected and got["uri"] == path:
            return True
        self.wrong_logins += 1
        self.locked = self.locked or self.wrong_logins == self.lock_after
        return False

    def add_punch(self, user_id: str, at: datetime, minor: int = 38, zone: timezone = ZONE):
        self.events.append({
            "major": 5, "minor": minor, "time": at.astimezone(zone).isoformat(timespec="seconds"),
            "employeeNoString": user_id, "serialNo": len(self.events) + 1, "name": "Must not be sent",
        })

    def answer(self, method: str, path: str, body):
        path = path.replace("?format=json", "")
        route = (method, path.removeprefix("/ISAPI/"))
        if route == ("GET", "System/time"):
            now = (datetime.now(self.zone) + self.clock_off).isoformat(timespec="seconds")
            east = int(self.zone.utcoffset(None).total_seconds()) // 60
            zone = f"CST-{east // 60}:{east % 60:02}:00"
            return 200, f'<?xml version="1.0"?><Time xmlns="http://www.isapi.org/ver20/XMLSchema"><timeMode>{self.time_mode}</timeMode><localTime>{now}</localTime><timeZone>{zone}</timeZone></Time>'
        if route == ("PUT", "System/time"):
            self.time_bodies.append(body)
            if not self.ignore_writes:
                sent = datetime.fromisoformat(re.search("<localTime>(.*)</localTime>", body)[1])
                self.clock_off = sent - datetime.now(timezone.utc)
            if self.clock_jumps:
                self.clock_jumps -= 1
                self.clock_off += timedelta(hours=2, minutes=30)
            return 200, '<ResponseStatus xmlns="http://www.isapi.org/ver20/XMLSchema"><statusCode>1</statusCode><statusString>OK</statusString></ResponseStatus>'
        if route == ("GET", "AccessControl/capabilities"):
            return 200, '<AccessControl xmlns="http://www.isapi.org/ver20/XMLSchema"><isSupportUserInfo>true</isSupportUserInfo></AccessControl>'
        if route == ("GET", "AccessControl/UserInfo/capabilities"):
            return 200, {"UserInfo": {
                "supportFunction": {"@opt": self.functions},
                "UserInfoSearchCond": {"maxResults": {"@min": 1, "@max": 30}},
                "employeeNo": {"@min": 1, "@max": 32}, "name": {"@min": 0, "@max": self.name_limit},
            }}
        if route == ("POST", "AccessControl/UserInfo/Search"):
            cond = body["UserInfoSearchCond"]
            wanted = {e["employeeNo"] for e in cond.get("EmployeeNoList", [])}
            found = [u for u in self.users.values() if self.ignore_filter or not wanted or u["employeeNo"] in wanted]
            users = [u if self.show_fingerprints else {k: v for k, v in u.items() if k != "numOfFP"} for u in found]
            return 200, {"UserInfoSearch": page(users, cond, "UserInfo")}
        if route == ("POST", "AccessControl/AcsEvent"):
            cond = body["AcsEventCond"]
            start, end = (datetime.fromisoformat(cond[k]) for k in ("startTime", "endTime"))
            found = [e for e in self.events if start <= datetime.fromisoformat(e["time"]) <= end]
            return 200, {"AcsEvent": page(found, cond, "InfoList")}
        if route in (("POST", "AccessControl/UserInfo/Record"), ("PUT", "AccessControl/UserInfo/Modify")):
            if self.write_reply == OK and not self.ignore_writes:
                user = body["UserInfo"]
                old = self.users.get(user["employeeNo"], {"numOfFP": 0})
                self.users[user["employeeNo"]] = {**old, **user, "name": user["name"][: self.cut_names_at]}
            return 200, self.write_reply
        if route == ("PUT", "AccessControl/UserInfo/Delete"):
            ids = [e["employeeNo"] for e in body["UserInfoDelCond"].get("EmployeeNoList", [])]
            if self.write_reply == OK and not self.ignore_writes:
                for user_id in ids or list(self.users):  # empty = everybody, like the real one
                    self.users.pop(user_id, None)
            return 200, self.write_reply
        return 404, ERROR


def page(items: list, cond: dict, key: str) -> dict:
    start = cond["searchResultPosition"]
    part = items[start : start + cond["maxResults"]]
    status = "NO MATCH" if not items else "MORE" if start + len(part) < len(items) else "OK"
    return {"responseStatusStrg": status, "numOfMatches": len(part), "totalMatches": len(items), key: part}


if __name__ == "__main__":  # python3 fake_machine.py 8899: for trying the agent by hand
    fake = FakeMachine(int(sys.argv[1]) if len(sys.argv) > 1 else 8899)
    print(f"{fake.url}  user: admin  password: {fake.password}", flush=True)
    while True:
        time.sleep(1)
