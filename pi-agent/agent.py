"""Connects the attendance system to the fingerprint machine.

Every 10 seconds: fetch user changes from the server and apply them to the machine.
Every minute: send new punches and the machine's clock to the server.
Once a day: correct the machine's clock.
Everything runs in one thread, so the machine never gets two requests at once.
Nothing is written to the disk: notes are kept in RAM (/run) and the log goes to journald.
"""

from __future__ import annotations

import fcntl
import json
import logging
import os
import signal
import subprocess
import sys
import tempfile
import threading
import time
import urllib.error
import urllib.request
from collections.abc import Callable
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import urlsplit

from machine import FINGERPRINT_ACCEPTED, SRI_LANKA, USER_ID, Machine, MachineError, Punch, fingerprint_count, same_name

JOBS_EVERY = 10
PUNCHES_EVERY = 60
FULL_READ_EVERY = 3600
FULL_READ = timedelta(days=2)
OVERLAP = timedelta(minutes=10)
# At the start, read this far back again, to find punches that were held or missed before.
START_READ = timedelta(days=45)
CLOCK_EVERY = 24 * 3600
CLOCK_TOLERANCE = 30  # seconds
FIRST_ID = "1001"  # The first ID the attendance system gives out
BATCH = 200
# Stop starting jobs this long before the server gives them to someone else.
LEASE_MARGIN = 60

log = logging.getLogger("wasana-agent")


class CloudError(Exception):
    def __init__(self, status: int, code: str, retry_after: float = 0):
        super().__init__(f"server: {status or 'no connection'} {code}")
        self.status = status
        self.retry_after = retry_after


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None  # A redirect would carry the key to another address.


class Cloud:
    def __init__(self, url: str, key: str, timeout: float = 20):
        parts = urlsplit(url)
        if parts.scheme != "https" and parts.hostname not in ("localhost", "127.0.0.1"):
            raise ValueError("SERVER_URL must start with https://")
        self.url, self.key, self.timeout = url.rstrip("/"), key, timeout
        self.opener = urllib.request.build_opener(_NoRedirect)

    def _call(self, method: str, path: str, body: dict | None = None) -> dict:
        request = urllib.request.Request(
            f"{self.url}/api/device/{path}",
            method=method,
            data=None if body is None else json.dumps(body).encode(),
            headers={
                "Authorization": f"Bearer {self.key}",
                "Content-Type": "application/json",
                "User-Agent": "wasana-pi-agent/1",
            },
        )
        try:
            with self.opener.open(request, timeout=self.timeout) as response:
                return json.loads(response.read())
        except urllib.error.HTTPError as error:
            try:
                code = str(json.loads(error.read(2000)).get("error", ""))[:40]
            except (ValueError, AttributeError, OSError):
                code = ""
            wait = error.headers.get("Retry-After", "") if error.headers else ""
            raise CloudError(error.code, code, float(wait) if wait.isdigit() else 0) from None
        except (OSError, ValueError, urllib.error.URLError) as error:
            raise CloudError(0, type(error).__name__) from None
        except Exception as error:  # http.client errors such as a reply cut in half
            raise CloudError(0, type(error).__name__) from None

    def jobs(self, machine: str) -> dict:
        return self._call("GET", f"jobs?machine={machine}")

    def result(self, job_id: str, body: dict) -> dict:
        return self._call("POST", f"jobs/{job_id}/result", body)

    def events(self, events: list[dict]) -> dict:
        return self._call("POST", "events", {"events": events})

    def heartbeat(self, device_time: datetime, problems: list[str]) -> dict:
        body = {"device_time": device_time.isoformat(timespec="seconds"), "problems": problems}
        return self._call("POST", "heartbeat", body)

    def check(self) -> None:
        """Proves that the address and the key work. Takes no jobs and changes no machine status."""
        self._call("GET", "jobs?machine=check")


class State:
    """Survives a restart of the service: results the server has not confirmed, and names we wrote.

    The folder is in RAM. After a reboot the server's own record is enough to stay safe: at worst
    a job is done again, or an unfinished rename is reported as a conflict.
    """

    def __init__(self, folder: Path):
        self.path = folder / "state.json"
        try:
            data = json.loads(self.path.read_text("utf-8"))
        except (FileNotFoundError, ValueError):
            data = {}
        self.results: dict[str, dict] = data.get("results", {})
        self.written: dict[str, list[str]] = data.get("written", {})

    def save(self) -> None:
        # mkstemp makes the file readable only by this user.
        handle, name = tempfile.mkstemp(dir=self.path.parent)
        with os.fdopen(handle, "w", encoding="utf-8") as file:
            json.dump({"results": self.results, "written": self.written}, file, ensure_ascii=False)
            file.flush()
            os.fsync(file.fileno())
        os.replace(name, self.path)


def pi_clock_is_right() -> bool:
    """The Pi has no battery clock, so its time means nothing until NTP has set it."""
    try:
        reply = subprocess.run(
            ["timedatectl", "show", "--property=NTPSynchronized", "--value"],
            capture_output=True, text=True, timeout=15,
        )
    except (OSError, subprocess.SubprocessError):
        return False
    return reply.returncode == 0 and reply.stdout.strip() == "yes"


def utc_now() -> datetime:
    return datetime.now(timezone.utc)


class Agent:
    def __init__(
        self,
        machine: Machine,
        cloud: Cloud,
        folder: Path,
        sync_start: datetime,
        minors: frozenset[int] = frozenset({FINGERPRINT_ACCEPTED}),
        clock_is_right=pi_clock_is_right,
    ):
        self.machine, self.cloud = machine, cloud
        self.sync_start, self.minors, self.clock_is_right = sync_start, minors, clock_is_right
        self.next_clock_check = 0.0
        self.clock_failed = False
        self.wrong_zone = False
        self.held: set[object] = set()
        self.started = False
        self.state = State(folder)
        self.machine_state = "offline"  # until it answers
        self.next_punches = 0.0
        self.next_full_read = 0.0
        self.pause_until = 0.0
        self.sent: set[str] = set()

    # --- Jobs ---------------------------------------------------------------

    def send_results(self) -> None:
        for job_id, body in list(self.state.results.items()):
            try:
                self.cloud.result(job_id, body)
            except CloudError as error:
                if error.status not in (400, 404):
                    raise  # Keep it and try again; repeating a result is safe.
                log.error("Job %s: the server refused the result (%s)", job_id, error)
            del self.state.results[job_id]
            self.state.save()

    def _is_ours(self, job: dict, name: str) -> bool:
        written = self.state.written.get(job["device_user_id"], [])
        return job["created_by_us"] or any(same_name(name, old) for old in written)

    def _remember(self, user_id: str, name: str) -> None:
        names = self.state.written.setdefault(user_id, [])
        if name not in names:
            names.append(name)
            self.state.save()

    def upsert(self, job: dict) -> int | None:
        user_id, name = job["device_user_id"], job["name"]
        limits = self.machine.check_supported()
        user = self.machine.find_user(user_id)
        if job["linked"]:
            # The owner says this machine user is the employee. Only look, never rename.
            if user is None:
                raise MachineError("not_on_machine")
            return fingerprint_count(user)

        if user is None or not same_name(str(user.get("name", "")), name):
            if user is not None and not self._is_ours(job, str(user.get("name", ""))):
                raise MachineError("conflict")
            if limits["name"] and len(name) > limits["name"]:
                raise MachineError("name_too_long", f"The limit is {limits['name']} characters")
            # Before writing, so that after a crash or a lost reply we still know the user is ours.
            self._remember(user_id, name)
            if user is None:
                self.machine.add_user(user_id, name)
            else:
                self.machine.rename_user(user, name)

            user = self.machine.find_user(user_id)
            if user is None:
                raise MachineError("verify_failed", "The user is not on the machine")
            stored = str(user.get("name", ""))
            if not same_name(stored, name):
                if limits["name"] and len(name.encode()) > limits["name"]:
                    if stored:
                        self._remember(user_id, stored)  # Our own name, cut short by the machine.
                    raise MachineError("name_too_long", f"The limit is {limits['name']} bytes")
                raise MachineError("verify_failed", "The name on the machine is different")
        return fingerprint_count(user)

    def delete(self, job: dict) -> None:
        user_id = job["device_user_id"]
        self.machine.check_supported()
        user = self.machine.find_user(user_id)
        if user is not None:
            stored = str(user.get("name", ""))
            if not (job["linked"] or same_name(stored, job["name"]) or self._is_ours(job, stored)):
                raise MachineError("conflict")
            self.machine.delete_user(user_id)
            if self.machine.find_user(user_id) is not None:
                raise MachineError("verify_failed", "The user is still on the machine")
        if self.state.written.pop(user_id, None):
            self.state.save()

    def run_job(self, job: dict) -> dict:
        try:
            if not USER_ID.fullmatch(job["device_user_id"]):
                raise MachineError("agent_error", "Invalid ID")
            count = None
            if job["type"] == "upsert_user":
                count = self.upsert(job)
            elif job["type"] == "delete_user":
                self.delete(job)
            else:
                raise MachineError("agent_error", "Unknown job type. Update the Pi program")
            return {"status": "success", "attempt": job["attempt"], "fingerprint_count": count}
        except MachineError as error:
            self._note(error)
            code, message = error.code, error.message
        except Exception as error:
            log.error("Job %s: %s", job["id"], type(error).__name__)
            code, message = "agent_error", type(error).__name__
        return {"status": "failed", "attempt": job["attempt"], "error_code": code, "error_message": message[:200]}

    def do_jobs(self) -> None:
        self.send_results()
        if self.machine_state != "online":
            self._probe()
        started = time.monotonic()
        reply = self.cloud.jobs(self.machine_state)
        for job in reply["jobs"]:
            if time.monotonic() - started > reply["lease_seconds"] - LEASE_MARGIN:
                break  # The server hands the rest out again.
            result = self.run_job(job)
            log.info("Job %s %s: %s", job["id"], job["type"], result.get("error_code", "success"))
            self.state.results[job["id"]] = result
            self.state.save()
            self.send_results()
            if self.machine_state != "online":
                break

    # --- Machine state ------------------------------------------------------

    def _note(self, error: MachineError) -> None:
        if error.code == "machine_offline":
            self.machine_state = "offline"
            self.machine.limits = None  # It may come back with other software.
        elif error.code == "login_failed":
            self.machine_state = "login_failed"

    def _probe(self) -> None:
        try:
            self.machine.clock()
            self.machine_state = "online"
        except MachineError as error:
            self._note(error)

    # --- Punches ------------------------------------------------------------

    def problems(self) -> list[str]:
        """What a person has to fix. Shown on the Devices page."""
        found = {"time_zone": self.wrong_zone or bool(self.held), "clock_not_set": self.clock_failed}
        return [name for name, yes in found.items() if yes]

    def correct_clock(self) -> None:
        """Once a day and at the start. Waits, without using up the day, until the Pi knows the time."""
        if time.monotonic() < self.next_clock_check or not self.clock_is_right():
            return
        before = self.machine.clock()
        if before.utcoffset() != SRI_LANKA.utcoffset(None):
            return  # Reported as time_zone. The zone is not ours to change.
        off = round((before - utc_now()).total_seconds())
        if abs(off) > CLOCK_TOLERANCE:
            try:
                self.clock_failed = not self.machine.set_clock(utc_now, CLOCK_TOLERANCE)
            except MachineError as error:
                if error.code != "machine_error":
                    raise  # No answer: check again as soon as it is back.
                self.clock_failed = True
            if self.clock_failed:
                log.error("The machine's clock was %s seconds off and could not be corrected", off)
            else:
                log.info("The machine's clock was %s seconds off and is corrected", off)
        else:
            self.clock_failed = False
        self.next_clock_check = time.monotonic() + CLOCK_EVERY

    def _heartbeat(self) -> tuple[dict, list[str]]:
        clock = self.machine.clock()
        self.machine_state = "online"
        self.wrong_zone = clock.utcoffset() != SRI_LANKA.utcoffset(None)
        problems = self.problems()
        return self.cloud.heartbeat(clock, problems), problems

    def do_punches(self) -> None:
        """The server knows the newest punch it has, so nothing is lost when the Pi or the network was down."""
        try:
            self.correct_clock()
            reply, reported = self._heartbeat()
            now = datetime.fromisoformat(reply["server_time"].replace("Z", "+00:00")).astimezone(SRI_LANKA)
            last = reply["last_punched_at"]
            if last is None:
                start = self.sync_start
            else:
                start = datetime.fromisoformat(last.replace("Z", "+00:00")) - OVERLAP
            full_read = time.monotonic() >= self.next_full_read
            if full_read:
                # Also finds punches made while the machine's clock or zone was wrong.
                start = min(start, now - (FULL_READ if self.started else START_READ))
                self.sent.clear()
            # A day early, because an event with a wrong offset can seem older than it is. See _sort.
            start = max(start, self.sync_start - timedelta(days=1)).astimezone(SRI_LANKA)
            end = now + timedelta(minutes=5)
            while start < end:
                stop = min(start + timedelta(days=1), end)
                self._send_punches(self._sort(self.machine.punches(start, stop, self.minors)))
                start = stop
            if full_read:
                self.started = True
                self.next_full_read = time.monotonic() + FULL_READ_EVERY
            if self.problems() != reported:
                self._heartbeat()
        except MachineError as error:
            self._note(error)
            log.warning("Reading the machine failed: %s", error)

    def _sort(self, punches: list[Punch]) -> list[dict]:
        """Leaves out tests from before SYNC_START and holds back events with another time zone."""
        ready = []
        for punch in punches:
            wall_time = punch.at.replace(tzinfo=SRI_LANKA)
            key = punch.serial if punch.serial is not None else (punch.user_id, wall_time)
            if punch.at.utcoffset() != SRI_LANKA.utcoffset(None):
                # Either the clock or the offset is wrong, and we cannot know which. Hold it if
                # it could be a real punch under either reading.
                stated = punch.at if punch.at.tzinfo else wall_time
                if max(stated, wall_time) >= self.sync_start and key not in self.held:
                    self.held.add(key)
                    log.error("Event %s is held: its offset is not +05:30", punch.serial)
                continue
            self.held.discard(key)
            if punch.at < self.sync_start:
                continue
            number = f"u{punch.user_id}" if punch.serial is None else punch.serial
            ready.append({
                "event_id": f"{number}-{int(punch.at.timestamp())}",
                "device_user_id": punch.user_id,
                "punched_at": punch.at.isoformat(timespec="seconds"),
                "method": "fingerprint" if punch.minor == FINGERPRINT_ACCEPTED else "other",
            })
        return ready

    def _send_punches(self, punches: list[dict]) -> None:
        new = [p for p in punches if p["event_id"] not in self.sent]
        for index in range(0, len(new), BATCH):
            batch = new[index : index + BATCH]
            reply = self.cloud.events(batch)
            self.sent.update(p["event_id"] for p in batch)
            log.info("Punches: %s new, %s known, %s refused", reply["accepted"], reply["duplicate"], reply["rejected"])
            for result in reply["results"]:
                if result["status"] == "rejected":
                    log.error("Punch %s refused: %s", result["event_id"], result["reason"])

    # --- Loop ---------------------------------------------------------------

    def tick(self) -> None:
        self._try(self.do_jobs)
        if time.monotonic() >= self.next_punches:
            self.next_punches = time.monotonic() + PUNCHES_EVERY
            self._try(self.do_punches)

    def _try(self, step) -> None:
        """A problem with jobs must not stop punches, and the other way round."""
        if time.monotonic() < self.pause_until:
            return
        try:
            step()
        except CloudError as error:
            log.warning("%s", error)
            wait = 60 if error.status == 401 else error.retry_after
            self.pause_until = time.monotonic() + min(wait, 300)

    def run(self, stop: threading.Event) -> None:
        while not stop.is_set():
            started = time.monotonic()
            self.tick()
            stop.wait(max(1.0, JOBS_EVERY - (time.monotonic() - started)))


def check(machine: Machine, cloud: Cloud, sync_start: datetime) -> int:
    """Reads only. Shows whether the machine and the server can be used, without any names."""
    ok = True

    def show(label: str, read: Callable[[], str]) -> None:
        nonlocal ok
        try:
            print(f"{label}: {read()}")
        except (MachineError, CloudError) as error:
            ok = False
            print(f"{label}: PROBLEM, {error}")

    def clock() -> str:
        value = machine.clock()
        text = value.strftime("%Y-%m-%d %H:%M:%S, offset %:z")
        zone = "" if value.utcoffset() == SRI_LANKA.utcoffset(None) else " (WRONG, must be +05:30)"
        return f"{text}{zone}, {(value - utc_now()).total_seconds():+.0f} seconds from the Pi"

    def users() -> str:
        limit = machine.check_supported()["name"]
        return f"supported (longest name: {limit or 'not stated'})"

    show("Machine clock", clock)
    print(f"Pi clock set by NTP: {'yes' if pi_clock_is_right() else 'NO, the machine clock will not be corrected'}")
    show("Add, change and delete users", users)
    show("Users on the machine", lambda: str(machine.count_users()))
    show(f"ID {FIRST_ID}", lambda: "already used" if machine.find_user(FIRST_ID) else "free")
    show("Server", lambda: cloud.check() or "connected")
    print(f"Punches are sent from: {sync_start.isoformat()}")
    return 0 if ok else 1


def read_sync_start(text: str) -> datetime:
    try:
        value = datetime.fromisoformat(text.replace("Z", "+00:00"))
    except ValueError:
        value = None
    if value is None or value.tzinfo is None:
        raise ValueError("SYNC_START must be a date and time with an offset, such as 2027-01-01T00:00:00+05:30")
    return value


def read_minors(text: str) -> frozenset[int]:
    try:
        return frozenset(int(part) for part in text.split(","))
    except ValueError:
        raise ValueError("ACCEPT_MINORS must be numbers with commas, such as 38") from None


def main() -> int:
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(message)s")
    try:
        names = ("SERVER_URL", "DEVICE_KEY", "MACHINE_URL", "MACHINE_USER", "MACHINE_PASSWORD", "SYNC_START")
        env = {name: os.environ[name] for name in names}
        sync_start = read_sync_start(env["SYNC_START"])
        minors = read_minors(os.environ.get("ACCEPT_MINORS", str(FINGERPRINT_ACCEPTED)))
        machine = Machine(env["MACHINE_URL"], env["MACHINE_USER"], env["MACHINE_PASSWORD"])
        cloud = Cloud(env["SERVER_URL"], env["DEVICE_KEY"])
    except KeyError as error:
        log.error("Missing setting: %s", error.args[0])
        return 2
    except ValueError as error:
        log.error("%s", error)
        return 2
    if "--check" in sys.argv[1:]:
        return check(machine, cloud, sync_start)

    # systemd makes this folder in RAM and names it here.
    if not os.environ.get("RUNTIME_DIRECTORY"):
        log.error("Missing setting: RUNTIME_DIRECTORY. Start the agent with systemctl")
        return 2
    folder = Path(os.environ["RUNTIME_DIRECTORY"])
    lock = open(folder / "lock", "w")
    try:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except OSError:
        log.error("The agent is already running")
        return 2

    stop = threading.Event()
    for name in (signal.SIGTERM, signal.SIGINT):
        signal.signal(name, lambda *_: stop.set())
    log.info("Started")
    Agent(machine, cloud, folder, sync_start, minors).run(stop)
    log.info("Stopped")
    return 0


if __name__ == "__main__":
    sys.exit(main())
