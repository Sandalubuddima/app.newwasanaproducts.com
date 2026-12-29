"""python3 -m unittest   (from this folder; everything runs on this computer)"""

from __future__ import annotations

import contextlib
import io
import json
import logging
import tempfile
import time
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path

from unittest import mock

import agent as agent_module
from agent import Agent, Cloud, CloudError, check, read_minors, read_sync_start
from fake_machine import ERROR, LOCKED, FakeMachine
import machine as machine_module
from machine import SRI_LANKA, Machine, MachineError

CHINA = timezone(timedelta(hours=8))
SINHALA = "නිමල් පෙරේරා"


class FakeCloud:
    """Same rules as src/server/device-jobs.ts, as far as the agent can notice."""

    def __init__(self):
        self.queue: list[dict] = []
        self.results: list[tuple[str, dict]] = []
        self.lose_results = 0
        self.asked: list[str] = []
        self.sent: list[dict] = []
        self.last_punched_at = None
        self.problems: list[list[str]] = []

    def jobs(self, machine):
        self.asked.append(machine)
        jobs = self.queue if machine == "online" else []
        self.queue = [] if machine == "online" else self.queue
        return {"lease_seconds": 120, "jobs": jobs}

    def result(self, job_id, body):
        self.results.append((job_id, body))
        if self.lose_results:
            self.lose_results -= 1
            raise CloudError(0, "TimeoutError")
        return {"recorded": True}

    def events(self, events):
        self.sent += events
        return {"accepted": len(events), "duplicate": 0, "rejected": 0, "results": []}

    def check(self):
        pass

    def heartbeat(self, device_time, problems):
        self.problems.append(problems)
        return {"server_time": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"), "last_punched_at": self.last_punched_at}


def job(name="Nimal Perera", type="upsert_user", id="j1", user_id="1001", attempt=1, ours=False, linked=False):
    return {"id": id, "attempt": attempt, "type": type, "device_user_id": user_id, "name": name, "created_by_us": ours, "linked": linked}


class AgentTest(unittest.TestCase):
    def setUp(self):
        logging.disable(logging.CRITICAL)
        self.fake = FakeMachine()
        self.addCleanup(lambda: self.fake and self.fake.stop())
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.folder = Path(folder.name)
        self.cloud = FakeCloud()
        self.sync_start = datetime.now(timezone.utc) - timedelta(days=30)
        self.ntp = True
        self.agent = self.new_agent()

    def new_agent(self, password="secret-pass"):
        machine = Machine(self.fake.url, "admin", password, timeout=2)
        return Agent(machine, self.cloud, self.folder, self.sync_start, clock_is_right=lambda: self.ntp)

    def run_jobs(self, *jobs):
        self.cloud.queue += jobs
        self.agent.do_jobs()
        return self.cloud.results[-1][1] if self.cloud.results else None

    def writes(self):
        return [path.split("/")[-1].split("?")[0] for method, path in self.fake.requests if method == "PUT" or "Record" in path]

    def user(self, name, user_id="1001", **more):
        self.fake.users[user_id] = {"employeeNo": user_id, "name": name, "numOfFP": 1, **more}

    # Adding and changing

    def test_adds_a_user(self):
        self.assertEqual(self.run_jobs(job()), {"status": "success", "attempt": 1, "fingerprint_count": 0})
        self.assertEqual(self.fake.users["1001"]["name"], "Nimal Perera")

    def test_sinhala_name(self):
        self.assertEqual(self.run_jobs(job(SINHALA))["status"], "success")
        self.assertEqual(self.fake.users["1001"]["name"], SINHALA)

    def test_renames_our_user_and_keeps_its_settings(self):
        self.user("Old", doorRight="1", Valid={"enable": True, "endTime": "2030-01-01T00:00:00"})
        self.assertEqual(self.run_jobs(job("New", ours=True))["fingerprint_count"], 1)
        self.assertEqual(self.fake.users["1001"]["name"], "New")
        self.assertEqual(self.fake.users["1001"]["Valid"]["endTime"], "2030-01-01T00:00:00")
        self.assertEqual(self.writes(), ["Modify"])

    def test_error_in_a_200_reply_is_a_failure(self):
        self.fake.write_reply = ERROR
        result = self.run_jobs(job())
        self.assertEqual((result["status"], result["error_code"]), ("failed", "machine_error"))
        self.assertIn("badParameters", result["error_message"])

    def test_user_missing_after_200_is_a_failure(self):
        self.fake.ignore_writes = True
        self.assertEqual(self.run_jobs(job())["error_code"], "verify_failed")

    def test_conflict_changes_nothing(self):
        self.user("Somebody Else")
        self.assertEqual(self.run_jobs(job())["error_code"], "conflict")
        self.assertEqual(self.run_jobs(job(type="delete_user"))["error_code"], "conflict")
        self.assertEqual(self.fake.users["1001"]["name"], "Somebody Else")
        self.assertEqual(self.writes(), [])

    def test_linked_user_is_only_looked_at(self):
        self.assertEqual(self.run_jobs(job(linked=True))["error_code"], "not_on_machine")
        self.user("Name typed on the machine")
        self.assertEqual(self.run_jobs(job(linked=True))["status"], "success")
        self.assertEqual(self.writes(), [])

    def test_name_the_machine_cuts_short(self):
        self.fake.name_limit = self.fake.cut_names_at = 20
        self.assertEqual(self.run_jobs(job("N" * 21))["error_code"], "name_too_long")
        self.assertEqual(self.writes(), [])
        self.fake.cut_names_at = 6  # 20 bytes of Sinhala
        self.assertEqual(self.run_jobs(job(SINHALA))["error_code"], "name_too_long")
        # A shorter name must not be a conflict with our own cut one.
        self.assertEqual(self.run_jobs(job("Nimal", id="j2"))["status"], "success")

    def test_fingerprint_is_unknown_when_the_machine_does_not_say(self):
        self.fake.show_fingerprints = False
        self.assertIsNone(self.run_jobs(job())["fingerprint_count"])

    def test_not_supported_does_not_guess(self):
        self.fake.functions = "get"
        self.assertEqual(self.run_jobs(job())["error_code"], "not_supported")
        self.assertFalse([p for _, p in self.fake.requests if "capabilities" not in p and "time" not in p])

    def test_filter_ignored_by_the_machine(self):
        for number in range(70):
            self.user(f"P{number}", str(number))
        self.fake.ignore_filter = True
        self.assertEqual(self.run_jobs(job(user_id="1001"))["status"], "success")
        self.assertEqual(len(self.fake.users), 71)

    # Deleting

    def test_deletes_only_that_user(self):
        self.user("Nimal Perera")
        self.user("Kamala", "1002")
        self.assertEqual(self.run_jobs(job(type="delete_user"))["status"], "success")
        self.assertEqual(list(self.fake.users), ["1002"])
        self.assertEqual(self.run_jobs(job(type="delete_user", id="j2"))["status"], "success")  # already gone

    def test_never_deletes_without_an_id(self):
        self.user("Kamala", "1002")
        for bad in ("", "1,2", "*"):
            self.assertEqual(self.run_jobs(job(type="delete_user", user_id=bad))["status"], "failed")
            with self.assertRaises(ValueError):
                self.agent.machine.delete_user(bad)
        self.assertEqual(self.writes(), [])

    # Things going wrong

    def test_machine_offline(self):
        self.run_jobs()
        self.fake.stop()
        self.assertEqual(self.run_jobs(job(), job(id="j2"))["error_code"], "machine_offline")
        self.assertEqual(len(self.cloud.results), 1)  # the rest waits for its lease to end
        self.agent.do_jobs()
        self.assertEqual(self.cloud.asked[-1], "offline")
        self.fake = None

    def test_result_lost_then_sent_again_after_a_restart(self):
        self.cloud.lose_results = 1
        with self.assertRaises(CloudError):
            self.run_jobs(job())
        self.agent = self.new_agent()
        self.agent.do_jobs()
        self.assertEqual(self.cloud.results[0], self.cloud.results[1])
        self.assertEqual(self.agent.state.results, {})
        self.assertEqual(self.writes(), ["Record"])

    def test_job_repeated(self):
        self.run_jobs(job())
        self.assertEqual(self.run_jobs(job())["status"], "success")
        self.assertEqual(self.writes(), ["Record"])

    def test_edit_after_a_lost_result(self):
        # The server never heard that we made this user, so only our own note says it is ours.
        self.run_jobs(job("Old name"))
        self.agent = self.new_agent()
        self.assertEqual(self.run_jobs(job("New name", id="j2", ours=False))["status"], "success")
        self.assertEqual(self.fake.users["1001"]["name"], "New name")

    def test_our_note_does_not_cover_a_user_someone_else_made(self):
        self.fake.ignore_writes = True
        self.run_jobs(job("Nimal"))
        self.user("Somebody Else")
        self.fake.ignore_writes = False
        self.assertEqual(self.run_jobs(job("Nimal", id="j2"))["error_code"], "conflict")

    def test_wrong_password_is_tried_once(self):
        self.agent = self.new_agent("wrong")
        self.cloud.queue.append(job())
        for _ in range(5):
            self.agent.tick()
        self.assertEqual(self.fake.wrong_logins, 1)
        self.assertEqual(self.cloud.asked[-1], "login_failed")

    def test_expired_login(self):
        """For reading, adding and deleting, with and without a new challenge in the 401."""
        machine = self.agent.machine
        machine.check_supported()
        for silent, sent in ((True, [True, False, True]), (False, [True, True])):
            steps = {
                "read": machine.clock,
                "add": lambda: machine.add_user("1001", "Nimal"),
                "delete": lambda: machine.delete_user("1001"),
            }
            for name, step in steps.items():
                with self.subTest(name, silent=silent):
                    self.fake.silent_expiry = silent
                    self.fake.nonce += "x"
                    self.fake.logins, self.fake.requests = [], []
                    step()
                    self.assertEqual(self.fake.logins, sent)
                    self.assertEqual(len(self.fake.requests), 1)  # carried out once
                    self.assertEqual("1001" in self.fake.users, name == "add")
                    self.fake.logins = []
                    machine.clock()
                    self.assertEqual(self.fake.logins, [True])  # the new login is used again
        self.assertEqual(self.fake.wrong_logins, 0)

    def test_login_recovers_without_a_restart(self):
        machine = self.agent.machine
        machine.clock()
        self.fake.nonce, self.fake.offer_login = "n2", False
        for _ in range(2):
            with self.assertRaises(MachineError) as caught:
                machine.clock()
            self.assertEqual(caught.exception.code, "machine_error")
        self.fake.offer_login = True
        machine.clock()
        # An unknown login method is not remembered either.
        machine.challenge = {"algorithm": "OTHER", "nonce": "x"}
        with self.assertRaises(MachineError):
            machine.clock()
        machine.clock()

    def later(self, seconds):
        """Moves the machine module's clock forward."""
        clock = time.monotonic
        return mock.patch.object(machine_module.time, "monotonic", lambda: clock() + seconds)

    def test_locked_machine_is_left_alone_until_it_opens(self):
        for offers in (False, True):  # it is not known whether a locked machine still offers a login
            with self.subTest(offers=offers):
                self.fake.locked, self.fake.offer_login, self.fake.logins = True, offers, []
                machine = self.new_agent().machine
                with self.assertRaises(MachineError) as caught:
                    machine.clock()
                self.assertEqual(caught.exception.code, "login_failed")
                self.assertIn("locked out the Pi. It opens in about 16 minutes", caught.exception.message)
                sent = len(self.fake.logins)
                self.assertNotIn(True, self.fake.logins)  # no password sent to a locked machine
                with self.later(940), self.assertRaises(MachineError) as caught:
                    machine.clock()
                self.assertIn("locked out", caught.exception.message)
                self.assertEqual(len(self.fake.logins), sent)  # not even asked
                self.fake.locked, self.fake.offer_login = False, True
                with self.later(949 + 31):
                    machine.clock()  # by itself, without a restart

    def test_still_locked_when_the_time_is_over(self):
        self.fake.locked = True
        machine = self.agent.machine
        for seconds in (0, 1000):
            with self.later(seconds), self.assertRaises(MachineError):
                machine.clock()
        self.assertEqual(self.fake.lock_checks, 2)
        self.assertNotIn(True, self.fake.logins)

    def test_lock_while_running(self):
        self.agent.do_punches()
        self.fake.locked, self.fake.offer_login = True, False
        self.agent.do_punches()
        self.cloud.queue.append(job())
        self.agent.do_jobs()
        self.assertEqual(self.cloud.asked[-1], "login_failed")
        self.assertEqual(self.cloud.results, [])  # the job waits and uses no try
        self.fake.locked, self.fake.offer_login = False, True
        with self.later(1000):
            self.agent.do_jobs()
        self.assertEqual(self.cloud.results[0][1]["status"], "success")

    def test_wrong_password_that_locks(self):
        self.fake.lock_after = 1
        machine = self.new_agent("wrong").machine
        with self.assertRaises(MachineError) as caught:
            machine.clock()
        self.assertIn("locked out", caught.exception.message)
        self.assertEqual(self.fake.wrong_logins, 1)

    def test_strange_unlock_times(self):
        for text, pause in (("", 600), ("soon", 600), ("0", 0), ("99999999", 3600)):
            self.fake.locked = True
            self.fake.lock_reply = LOCKED.replace("949", text)
            self.assertEqual(self.agent.machine._lock_seconds(), pause)

    def test_old_login_is_not_used_again(self):
        self.agent.machine.clock()
        self.fake.logins = []
        with self.later(21):
            self.agent.machine.clock()
        self.assertEqual(self.fake.logins, [False, True])

    def test_password_changed_while_running(self):
        self.agent.machine.clock()
        self.fake.password, self.fake.nonce = "new", "n2"
        for _ in range(3):
            with self.assertRaises(MachineError) as caught:
                self.agent.machine.clock()
            self.assertEqual(caught.exception.code, "login_failed")
        self.assertEqual(self.fake.wrong_logins, 1)

    def test_stops_before_the_lease_ends(self):
        original = self.cloud.jobs
        self.cloud.jobs = lambda machine: {**original(machine), "lease_seconds": 60}
        clock = time.monotonic
        self.addCleanup(setattr, time, "monotonic", clock)
        ticks = iter(range(100000))
        time.monotonic = lambda: clock() + next(ticks)
        self.run_jobs(job(), job(id="j2"))
        self.assertEqual(self.cloud.results, [])

    # Punches

    def test_sends_only_real_punches_without_names(self):
        now = datetime.now(timezone.utc)
        self.fake.add_punch("1001", now - timedelta(days=3))
        self.fake.add_punch("1001", now, minor=39)  # refused finger
        self.fake.add_punch("", now, minor=49)
        self.fake.add_punch("1002", now, minor=1)  # card
        self.fake.add_punch("", now)
        for _ in range(35):
            self.fake.add_punch("1003", now)
        self.agent.do_punches()
        self.assertEqual(len(self.cloud.sent), 36)
        self.assertEqual(set(self.cloud.sent[0]), {"event_id", "device_user_id", "punched_at", "method"})
        self.assertEqual({p["method"] for p in self.cloud.sent}, {"fingerprint"})
        self.cloud.last_punched_at = now.isoformat()
        self.agent.do_punches()
        self.assertEqual(len(self.cloud.sent), 36)  # nothing twice

    def test_other_kinds_only_when_asked(self):
        self.fake.add_punch("1002", datetime.now(timezone.utc), minor=1)
        self.agent.minors = read_minors("38, 1")
        self.agent.do_punches()
        self.assertEqual([p["method"] for p in self.cloud.sent], ["other"])

    def test_nothing_before_sync_start(self):
        for days in (-2, -1, 1, 2):
            self.fake.add_punch("1001", self.sync_start + timedelta(days=days, minutes=1))
        self.fake.add_punch("1001", self.sync_start - timedelta(days=3), zone=CHINA)
        for last in (None, (self.sync_start - timedelta(days=9)).isoformat()):
            self.cloud.last_punched_at, self.cloud.sent = last, []
            self.agent = self.new_agent()
            self.agent.do_punches()
            self.assertEqual(len(self.cloud.sent), 2)
        self.assertTrue(all(datetime.fromisoformat(p["punched_at"]) >= self.sync_start for p in self.cloud.sent))
        self.assertEqual(self.cloud.problems[-1], [])  # old tests are no problem

    def test_other_time_zone_is_held_and_reported(self):
        now = datetime.now(timezone.utc)
        self.fake.add_punch("1001", now - timedelta(hours=5), zone=CHINA)
        self.fake.add_punch("1002", now - timedelta(hours=4))
        self.agent.do_punches()
        self.assertEqual([p["device_user_id"] for p in self.cloud.sent], ["1002"])
        self.assertEqual(self.cloud.problems, [[], ["time_zone"]])  # reported at once
        # Still known after a restart, although newer punches have reached the server.
        self.fake.events[0]["time"] = (now - timedelta(days=9)).astimezone(CHINA).isoformat()
        self.cloud.last_punched_at = now.isoformat()
        self.agent = self.new_agent()
        self.agent.do_punches()
        self.assertEqual(self.cloud.problems[-1], ["time_zone"])

    def test_held_when_only_one_reading_is_after_sync_start(self):
        self.fake.add_punch("1001", self.sync_start - timedelta(hours=1), zone=CHINA)
        self.agent.do_punches()
        self.assertEqual((self.cloud.sent, self.cloud.problems[-1]), ([], ["time_zone"]))

    def test_event_without_a_serial_number(self):
        self.fake.add_punch("1001", datetime.now(timezone.utc))
        del self.fake.events[0]["serialNo"]
        self.agent.do_punches()
        self.assertRegex(self.cloud.sent[0]["event_id"], r"^u1001-\d+$")

    # Clock

    def test_small_clock_error_is_left_alone(self):
        self.fake.clock_off = timedelta(seconds=20)
        self.agent.do_punches()
        self.assertEqual(self.fake.time_bodies, [])

    def test_corrects_the_clock_once_a_day_and_keeps_the_zone(self):
        self.fake.clock_off = timedelta(minutes=-4)
        self.agent.do_punches()
        self.assertLess(abs(self.fake.clock_off), timedelta(seconds=3))
        self.assertIn("<timeMode>manual</timeMode>", self.fake.time_bodies[0])
        self.assertIn("+05:30</localTime><timeZone>CST-5:30:00</timeZone>", self.fake.time_bodies[0])
        self.fake.clock_off = timedelta(minutes=-4)
        self.agent.do_punches()
        self.assertEqual(len(self.fake.time_bodies), 1)
        self.agent.next_clock_check = 0
        self.agent.do_punches()
        self.assertEqual(len(self.fake.time_bodies), 2)
        self.assertEqual(self.cloud.problems[-1], [])

    def test_waits_until_the_pi_knows_the_time(self):
        self.ntp = False
        self.fake.clock_off = timedelta(hours=1)
        self.agent.do_punches()
        self.assertEqual(self.fake.time_bodies, [])
        self.ntp = True
        self.agent.do_punches()
        self.assertEqual(len(self.fake.time_bodies), 1)

    def test_clock_that_jumps_is_verified(self):
        self.fake.clock_off, self.fake.clock_jumps = timedelta(minutes=5), 1
        self.agent.do_punches()
        self.assertLess(abs(self.fake.clock_off), timedelta(seconds=3))
        self.assertEqual(self.cloud.problems[-1], [])

    def test_clock_still_wrong_is_reported(self):
        for setting, value in (("clock_jumps", 9), ("ignore_writes", True), ("time_mode", "NTP")):
            with self.subTest(setting):
                self.fake.clock_jumps, self.fake.ignore_writes, self.fake.time_mode = 0, False, "manual"
                self.fake.clock_off = timedelta(minutes=5)
                setattr(self.fake, setting, value)
                self.agent = self.new_agent()
                self.agent.do_punches()
                self.assertEqual(self.cloud.problems[-1], ["clock_not_set"])

    def test_wrong_zone_is_reported_and_never_changed(self):
        self.fake.zone, self.fake.clock_off = CHINA, timedelta(hours=-2.5)
        self.agent.do_punches()
        self.assertEqual(self.fake.time_bodies, [])
        self.assertEqual(self.cloud.problems[-1], ["time_zone"])

    # Check and settings

    def test_check_reads_only_and_shows_no_names(self):
        self.user("Secret Name")
        self.user("Other Name", "7")
        self.fake.clock_off = timedelta(hours=1)
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            self.assertEqual(check(self.agent.machine, self.cloud, self.sync_start), 0)
        text = out.getvalue()
        for part in ("offset +05:30", "Users on the machine: 2", "ID 1001: already used", "Server: connected"):
            self.assertIn(part, text)
        self.assertRegex(text, r"\+(3599|3600) seconds")  # the machine shows whole seconds
        self.assertNotIn("Name", text)
        self.assertLessEqual({(m, p.split("?")[0].split("/")[-1]) for m, p in self.fake.requests},
                             {("GET", "time"), ("GET", "capabilities"), ("POST", "Search")})
        self.assertEqual(list(self.folder.iterdir()), [])

    def test_settings(self):
        for bad in ("", "2027-01-01", "2027-01-01T00:00:00", "tomorrow"):
            with self.assertRaises(ValueError):
                read_sync_start(bad)
        self.assertEqual(read_sync_start("2027-01-01T00:00:00+05:30"), datetime(2027, 1, 1, tzinfo=SRI_LANKA))
        with self.assertRaises(ValueError):
            read_minors("38,x")

    def test_pi_clock_needs_a_clear_yes(self):
        for answer, code, expected in (("yes\n", 0, True), ("no\n", 0, False), ("", 1, False)):
            with mock.patch.object(agent_module.subprocess, "run", return_value=mock.Mock(stdout=answer, returncode=code)):
                self.assertEqual(agent_module.pi_clock_is_right(), expected)
        with mock.patch.object(agent_module.subprocess, "run", side_effect=FileNotFoundError):
            self.assertFalse(agent_module.pi_clock_is_right())

    # Safety

    def test_one_request_at_a_time_and_only_allowed_addresses(self):
        self.fake.clock_off = timedelta(minutes=5)
        self.run_jobs(job(), job(id="j2", user_id="1002"), job(type="delete_user", id="j3"))
        self.agent.do_punches()
        changed = {p.split("/ISAPI/")[1].split("?")[0] for m, p in self.fake.requests if m == "PUT"}
        self.assertEqual(changed, {"System/time", "AccessControl/UserInfo/Delete"})
        self.assertEqual(self.fake.most_active, 1)
        allowed = {"time", "capabilities", "Search", "Record", "Modify", "Delete", "AcsEvent"}
        self.assertLessEqual({p.split("/")[-1].split("?")[0] for _, p in self.fake.requests}, allowed)
        text = json.dumps(self.fake.bodies)
        for word in ("FingerPrint", "password", "faceURL"):
            self.assertNotIn(word, text)

    def test_addresses_are_checked(self):
        with self.assertRaises(ValueError):
            Cloud("http://example.com", "key")
        with self.assertRaises(ValueError):
            Machine("ftp://127.0.0.1", "admin", "x")
        with self.assertRaises(MachineError):
            Machine("http://127.0.0.1:1", "admin", "x", timeout=1).clock()


if __name__ == "__main__":
    unittest.main()
