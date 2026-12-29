# Pi agent

Runs on the Raspberry Pi, next to the Hikvision DS-K1A8503EF. The server cannot reach the Pi, so the Pi always asks:

- **every 10 seconds:** are there employees to add, rename or remove on the machine?
- **every minute:** send new punches and the machine's clock.

Once a day it also corrects the machine's clock. It uses one thread, so the machine never gets two requests at once.

**Runs on:** Raspberry Pi 3B (1 GB) with Raspberry Pi OS Lite 64-bit (Debian 13) and the Python 3 that comes with it. Nothing else to install. It writes nothing to the SD card: notes are kept in RAM (`/run/wasana-agent`) and the log goes to journald.

> **Tested so far:** the clock and access events were read from the real DS-K1A8503EF (firmware V1.4.1 build 240318). Adding, renaming and deleting users, and setting the clock, were tested only against a pretend machine (`fake_machine.py`). So start with `--check` and one test employee.

## Install

You need the machine's IP address (give it a fixed one in the router), its user name and password, and a key from the **Devices** page of the attendance system. The machine must be set to time zone **+05:30**.

### 1. Copy from the Mac

```bash
cd ~/Desktop/wasana-app/pi-agent
ssh sandalu@hikpiwasana.local 'mkdir -p ~/wasana-agent'
scp agent.py machine.py wasana-agent.service agent.env.example sandalu@hikpiwasana.local:wasana-agent/
```

### 2. Install on the Pi

```bash
ssh sandalu@hikpiwasana.local
```

Then, on the Pi:

```bash
cd ~/wasana-agent
sudo useradd --system --no-create-home --shell /usr/sbin/nologin wasana-agent
sudo install -d /opt/wasana-agent
sudo install -m 644 agent.py machine.py /opt/wasana-agent/
sudo install -m 644 wasana-agent.service /etc/systemd/system/
sudo install -m 600 agent.env.example /etc/wasana-agent.env
sudo systemctl daemon-reload
sudo nano /etc/wasana-agent.env
```

Fill in every setting. **`SYNC_START`** is the moment real attendance begins, such as `2027-01-01T00:00:00+05:30`. Nothing before it is ever sent, so set it later than the last test punch.

### 3. Check

```bash
sudo systemd-run --pipe --wait --collect --quiet \
  --property=User=wasana-agent --property=EnvironmentFile=/etc/wasana-agent.env \
  /usr/bin/python3 -B /opt/wasana-agent/agent.py --check
```

This only reads. It changes nothing on the machine and shows no names:

```text
Machine clock: 2027-01-01 08:00:03, offset +05:30, +1 seconds from the Pi
Pi clock set by NTP: yes
Add, change and delete users: supported (longest name: 128)
Users on the machine: 12
ID 1001: free
Server: connected
Punches are sent from: 2027-01-01T00:00:00+05:30
```

- **`not_supported`:** punches still work, but users must be added on the machine itself.
- **`ID 1001: already used`:** the attendance system gives out IDs from 1001. An employee who gets an ID that someone else has on the machine is shown as **Failed**, and nobody is overwritten.

### 4. Start

Now, and after every restart of the Pi:

```bash
sudo systemctl enable --now wasana-agent
systemctl status wasana-agent
```

Add **one** test employee, see it reach **On device**, add the fingerprint and punch. Only then use **Send all employees** on the Devices page.

## Logs

```bash
journalctl -u wasana-agent -f              # live
journalctl -u wasana-agent --since today
journalctl -u wasana-agent | grep ERROR
```

The log can be empty after a reboot, because Raspberry Pi OS may keep it only in RAM.

## Update

On the Mac:

```bash
cd ~/Desktop/wasana-app/pi-agent
scp agent.py machine.py wasana-agent.service sandalu@hikpiwasana.local:wasana-agent/
ssh -t sandalu@hikpiwasana.local 'cd ~/wasana-agent &&
  sudo install -m 644 agent.py machine.py /opt/wasana-agent/ &&
  sudo install -m 644 wasana-agent.service /etc/systemd/system/ &&
  sudo systemctl daemon-reload &&
  sudo systemctl restart wasana-agent'
```

The settings in `/etc/wasana-agent.env` stay. After changing them: `sudo systemctl restart wasana-agent`.

Before running `--check` again, stop the service (`sudo systemctl stop wasana-agent`), so the machine still gets one request at a time. Start it again afterwards.

If the disk has been made read-only, make it writable before an install, update or change of settings.

## Uninstall

On the Pi:

```bash
sudo systemctl disable --now wasana-agent
sudo rm -rf /opt/wasana-agent /run/wasana-agent ~/wasana-agent
sudo rm /etc/systemd/system/wasana-agent.service /etc/wasana-agent.env
sudo systemctl daemon-reload
sudo userdel wasana-agent
```

Then press **Revoke key** on the Devices page. Users and punches on the machine stay as they are.

## Punches

- Only **fingerprint accepted** counts: major 5, minor 38, with a user ID. Everything else is ignored, such as minor 49, which has no ID. `ACCEPT_MINORS` can add other kinds.
- Nothing before `SYNC_START` is sent.
- **A punch with an offset other than +05:30 is held.** It is not converted and not sent, because either its time or its zone is wrong. The Devices page shows a time zone problem. To clear it: set the zone on the machine, enter those days in the attendance system as corrections, then set `SYNC_START` later than the last held punch and restart the service. The log shows the number of each held event.
- The Pi keeps no copy. The server says which punch it has last, and the agent reads on from there. At every start it reads the last 45 days again, and every hour the last 2 days; repeats are recognised.

## Clock

At the start and once a day, a machine clock that is more than 30 seconds off is corrected. Only when:

- the Pi's own clock has been set by NTP (the Pi has no battery clock). Until then it keeps waiting.
- the machine is in manual time mode and its zone is +05:30. The zone is never changed.

The new time is read back. If it is wrong, it is set once more, because on this machine a change can move the clock by hours. If it is still wrong, the Devices page says so. Set it on the machine, or restart the service to try again.

## What it does to the machine

| | |
|---|---|
| Reads | clock, list of functions, one user by ID, number of users, access events |
| Changes | adds, renames or deletes **one** user, by ID; corrects the time |
| Never | reads, sends or stores fingerprints; deletes all users; clears logs; changes the time zone or any other setting |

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
| `login_failed` | Wrong user name or password, or the machine has locked out the Pi (the message says which) | **Locked:** wait. The machine locks one IP address after several refused logins, even if the password is right. The agent asks how long the lock lasts, sends nothing until then and goes on by itself. **Wrong:** correct the settings and restart the service. It waits 10 minutes between tries |
| `conflict` | The ID has another name on the machine | If it is the same person, the owner links that ID under **Advanced**. If not, link another ID or remove that user on the machine, then **Retry** |
| `not_supported` | The machine does not list user management | Add users on the machine |
| `name_too_long` | Longer than the machine allows | Shorten the name |
| `not_on_machine` | A linked ID was not found | Check the ID on the machine |
| `machine_error` | The machine refused; its words are in the message | See `journalctl -u wasana-agent` |
| `verify_failed` | The machine said OK but the change is not there | **Retry**; if it happens again, look at the user on the machine |
| `agent_error` | A fault in this program | See `journalctl -u wasana-agent` |

If the internet or the Pi is down, nothing is lost: changes wait on the server, punches wait on the machine.

`/run/wasana-agent/state.json` holds results the server has not confirmed and the names this program wrote, so that it recognises its own users. It is lost when the Pi reboots. That is safe: a job is done again, and at worst a rename that was cut off by the reboot is shown as a conflict. Passwords, keys and names are never written to the log.

The machine is used over plain HTTP with digest login, so the password itself is not sent, but keep the Pi and the machine on a network that visitors cannot join.

## Tests

```bash
python3 -m unittest            # in this folder, with the pretend machine
python3 fake_machine.py 8899   # the pretend machine alone, to try the agent against a local server
```
