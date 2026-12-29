"""Connects the attendance system to the fingerprint machine.

Every 10 seconds: fetch user changes from the server and apply them to the machine.
Every minute: send new punches and the machine's clock to the server.
Everything runs in one thread, so the machine never gets two requests at once.
"""

from __future__ import annotations

import fcntl
import json
import logging
import os
import signal
import sys
import tempfile
import threading
import time
import urllib.error
import urllib.request
from datetime import datetime, timedelta
from pathlib import Path
from urllib.parse import urlsplit

from machine import USER_ID, Machine, MachineError, fingerprint_count, same_name

JOBS_EVERY = 10
PUNCHES_EVERY = 60
FULL_READ_EVERY = 3600
FULL_READ = timedelta(days=2)
OVERLAP = timedelta(minutes=10)
FIRST_READ = timedelta(days=45)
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

    def heartbeat(self, device_time: datetime) -> dict:
        return self._call("POST", "heartbeat", {"device_time": device_time.isoformat(timespec="seconds")})


class State:
    """Survives a restart: results the server has not confirmed, and names we wrote to the machine."""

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


class Agent:
    def __init__(self, machine: Machine, cloud: Cloud, folder: Path):
        self.machine, self.cloud = machine, cloud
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

    def do_punches(self) -> None:
        """The server knows the newest punch it has, so nothing is lost when the Pi or the network was down."""
        try:
            clock = self.machine.clock()
            self.machine_state = "online"
            reply = self.cloud.heartbeat(clock)
            now = datetime.fromisoformat(reply["server_time"].replace("Z", "+00:00")).astimezone(clock.tzinfo)
            last = reply["last_punched_at"]
            if last is None:
                start = now - FIRST_READ
            else:
                start = datetime.fromisoformat(last.replace("Z", "+00:00")).astimezone(clock.tzinfo) - OVERLAP
            full_read = time.monotonic() >= self.next_full_read
            if full_read:
                # Also finds punches made while the machine's clock was wrong.
                start = min(start, now - FULL_READ)
                self.sent.clear()
            end = max(now, clock) + timedelta(minutes=5)
            while start < end:
                stop = min(start + timedelta(days=1), end)
                self._send_punches(self.machine.punches(start, stop))
                start = stop
            if full_read:
                self.next_full_read = time.monotonic() + FULL_READ_EVERY
        except MachineError as error:
            self._note(error)
            log.warning("Reading the machine failed: %s", error)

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


def check(machine: Machine, cloud: Cloud) -> int:
    """Reads only. Shows whether the machine and the server can be used."""
    ok = True
    try:
        print(f"Machine clock: {machine.clock().isoformat()}")
        limits = machine.check_supported()
        print(f"Adding, changing and deleting users: supported (longest name: {limits['name'] or 'not stated'})")
    except MachineError as error:
        ok = False
        print(f"Machine: {error}")
    try:
        # "offline" asks for no jobs, so nothing is taken from the running service.
        cloud.jobs("offline")
        print("Server: connected")
    except CloudError as error:
        ok = False
        print(f"Server: {error}")
    return 0 if ok else 1


def main() -> int:
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(message)s")
    try:
        env = {name: os.environ[name] for name in ("SERVER_URL", "DEVICE_KEY", "MACHINE_URL", "MACHINE_USER", "MACHINE_PASSWORD")}
        machine = Machine(env["MACHINE_URL"], env["MACHINE_USER"], env["MACHINE_PASSWORD"])
        cloud = Cloud(env["SERVER_URL"], env["DEVICE_KEY"])
    except KeyError as error:
        log.error("Missing setting: %s", error.args[0])
        return 2
    except ValueError as error:
        log.error("%s", error)
        return 2
    if "--check" in sys.argv[1:]:
        return check(machine, cloud)

    folder = Path(os.environ.get("STATE_DIRECTORY", "."))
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
    Agent(machine, cloud, folder).run(stop)
    log.info("Stopped")
    return 0


if __name__ == "__main__":
    sys.exit(main())
