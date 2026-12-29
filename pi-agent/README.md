# Pi agent

Runs on the Raspberry Pi, next to the Hikvision DS-K1A8503EF. The server cannot reach the Pi, so the Pi always asks:

- **every 10 seconds:** are there employees to add, rename or remove on the machine?
- **every minute:** send new punches and the machine's clock.

It uses one thread, so the machine never gets two requests at once. Python 3.9 or newer; nothing else to install.

> Tested only against a pretend machine (`fake_machine.py`), not yet a real DS-K1A8503EF. Run the check in step 3 first: it only reads.

## Install

You need: the machine's IP address (give it a fixed one in the router), a user name and password for the machine, and a key from the **Devices** page of the attendance system.

1. Copy this folder to the Pi and install it:

   ```bash
   sudo mkdir -p /opt/wasana-agent
   sudo cp agent.py machine.py /opt/wasana-agent/
   sudo cp wasana-agent.service /etc/systemd/system/
   sudo install -m 600 agent.env.example /etc/wasana-agent.env
   ```

2. Fill in the settings: `sudo nano /etc/wasana-agent.env`

3. Check. This changes nothing on the machine:

   ```bash
   sudo bash -c 'set -a; . /etc/wasana-agent.env; exec python3 -B /opt/wasana-agent/agent.py --check'
   ```

   It should say that users are `supported` and the server is `connected`. If it says `not_supported`, punches still work, but users must be added on the machine itself.

4. Start it, now and after every restart of the Pi:

   ```bash
   sudo systemctl daemon-reload
   sudo systemctl enable --now wasana-agent
   journalctl -u wasana-agent -f
   ```

5. Add **one** test employee, see it reach **On device**, add the fingerprint and punch. Only then use **Send all employees** on the Devices page.

**Update:** repeat the `cp` lines of step 1, then `sudo systemctl daemon-reload && sudo systemctl restart wasana-agent`. Stop the service before running `--check` again, so the machine still gets one request at a time.

## What it does to the machine

| | |
|---|---|
| Reads | clock, list of functions, one user by ID, access events |
| Changes | adds, renames or deletes **one** user, by ID |
| Never | reads, sends or stores fingerprints; deletes all users; clears logs; changes any setting |

**Add or rename**

1. Ask the machine which functions it has. If user add, change, search and delete are not all listed: `not_supported`, nothing is tried.
2. Search for the ID. If it has another name and we did not write that name: `conflict`, nothing is changed.
3. Add (`Record`) or rename (`Modify`, with the user's other settings sent back as they were).
4. It counts as done only if the reply is HTTP 200, its body says OK, **and** a new search finds the ID with the right name.

An ID that the owner linked is only looked for. The name on the machine stays.

**Delete:** sends exactly one ID, then searches again to see that it is gone. A user with someone else's name is not deleted.

**Fingerprint:** the number of fingerprints is reported only when the machine's search reply has it. Otherwise it is unknown until the person punches with a finger.

## When something fails

| Code | Meaning | What to do |
|---|---|---|
| `machine_offline` | No answer from the machine | Check power, cable and `MACHINE_URL` |
| `login_failed` | Wrong user name or password | Correct the settings and restart the service. It waits 10 minutes between tries, because the machine locks out an address after several wrong logins |
| `conflict` | The ID has another name on the machine | If it is the same person, the owner links that ID under **Advanced**. If not, link another ID or remove that user on the machine, then **Retry** |
| `not_supported` | The machine does not list user management | Add users on the machine |
| `name_too_long` | Longer than the machine allows | Shorten the name |
| `not_on_machine` | A linked ID was not found | Check the ID on the machine |
| `machine_error` | The machine refused; its words are in the message | See `journalctl -u wasana-agent` |
| `verify_failed` | The machine said OK but the change is not there | **Retry**; if it happens again, look at the user on the machine |
| `agent_error` | A fault in this program | See `journalctl -u wasana-agent` |

If the internet or the Pi is down, nothing is lost: changes wait on the server, punches wait on the machine. On its first run it reads the last 45 days.

`/var/lib/wasana-agent/state.json` holds results the server has not confirmed and the names this program wrote, so that it recognises its own users. Passwords, keys and names are never written to the log.

The machine is used over plain HTTP with digest login, so the password itself is not sent, but keep the Pi and the machine on a network that visitors cannot join.

## Tests

```bash
python3 -m unittest            # in this folder, with the pretend machine
python3 fake_machine.py 8899   # the pretend machine alone, to try the agent against a local server
```
