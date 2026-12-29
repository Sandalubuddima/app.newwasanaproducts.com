"""python3 -m unittest   (from this folder; everything runs on this computer)"""

from __future__ import annotations

import json
import logging
import tempfile
import time
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path

from agent import Agent, Cloud, CloudError
from fake_machine import ERROR, FakeMachine
from machine import Machine, MachineError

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

    def heartbeat(self, device_time):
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
        self.agent = self.new_agent()

    def new_agent(self, password="secret-pass"):
        return Agent(Machine(self.fake.url, "admin", password, timeout=2), self.cloud, self.folder)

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

    def test_expired_login_challenge(self):
        self.run_jobs(job())
        self.fake.nonce = "n2"
        self.assertEqual(self.run_jobs(job("Other", id="j2", ours=True))["status"], "success")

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
        self.fake.add_punch("1001", now, minor=0x27)  # refused finger
        self.fake.add_punch("", now)
        self.fake.add_punch("1002", now, minor=0x01)
        for _ in range(35):
            self.fake.add_punch("1003", now)
        self.agent.do_punches()
        self.assertEqual(len(self.cloud.sent), 37)
        self.assertEqual(set(self.cloud.sent[0]), {"event_id", "device_user_id", "punched_at", "method"})
        self.assertEqual([p["method"] for p in self.cloud.sent[:3]], ["fingerprint", "other", "fingerprint"])
        self.cloud.last_punched_at = now.isoformat()
        self.agent.do_punches()
        self.assertEqual(len(self.cloud.sent), 37)  # nothing twice

    # Safety

    def test_one_request_at_a_time_and_only_allowed_addresses(self):
        self.run_jobs(job(), job(id="j2", user_id="1002"), job(type="delete_user", id="j3"))
        self.agent.do_punches()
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
