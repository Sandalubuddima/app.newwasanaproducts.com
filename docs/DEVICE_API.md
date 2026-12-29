# Device API

For the Raspberry Pi that connects the Hikvision DS-K1A8503EF to the attendance system. The program that uses this API is in [pi-agent/](../pi-agent/README.md).

- Production: `https://app.newwasanaproducts.com`
- The server cannot reach the Pi, so the Pi always asks. Bodies and replies are JSON.
- An owner adds the machine on the **Devices** page and presses **Create key**. The key is shown once. Creating a new key stops the old one; **Revoke key** stops it without a replacement.

```bash
export URL="https://app.newwasanaproducts.com"
export DEVICE_KEY="nwp_..."      # keep it in a file only the Pi's service can read
```

## Send punches: `/api/device/events`

```bash
curl -sS "$URL/api/device/events" \
  -H "Authorization: Bearer $DEVICE_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "events": [
      { "event_id": "1042-1798511580", "device_user_id": "101", "punched_at": "2026-12-29T08:03:00+05:30" },
      { "event_id": "1043-1798511640", "device_user_id": "102", "punched_at": "2026-12-29T08:04:00+05:30" }
    ]
  }'
```

| Field | Rule |
|---|---|
| `events` | 1 to 500 events |
| `event_id` | 1–100 characters: letters, digits, `.` `_` `:` `-`. Unique per device, and the same every time this punch is sent |
| `device_user_id` | String of 1–32 letters, digits, `-` or `_`: the employee's number on the machine |
| `punched_at` | ISO 8601 **with an offset**, such as `+05:30` or `Z` |
| `method` | Optional: `fingerprint` or `other`. `fingerprint` shows that this person has a fingerprint on the machine |

**Choosing `event_id`:** join the machine's serial number for the event and the punch time in Unix seconds (`1042-1798511580`). The serial number alone is not safe, because it can start again after the machine is reset.

**Never send anything else.** An event with any other field (name, card number, picture, fingerprint data) is rejected and nothing from it is stored.

Reply, always `200` when the batch was read:

```json
{
  "accepted": 1,
  "duplicate": 0,
  "rejected": 1,
  "results": [
    { "index": 0, "event_id": "1042-1798511580", "status": "accepted" },
    { "index": 1, "event_id": "1043-1798511640", "status": "rejected", "reason": "invalid_punched_at" }
  ]
}
```

`index` is the position in the batch. `event_id` is `null` if it was not valid.

| Status | Meaning | What the Pi does |
|---|---|---|
| `accepted` | Stored | Done |
| `duplicate` | Already stored earlier | Done |
| `rejected` | Not stored, see `reason` | Log it. Sending it again unchanged will not help |

| Reason | Meaning |
|---|---|
| `invalid_event_id`, `invalid_device_user_id`, `invalid_punched_at` | The field is missing or has the wrong form |
| `unexpected_field` | The event has a field that is not allowed |
| `invalid_event` | Not a JSON object |
| `event_id_conflict` | This `event_id` was already used for a different punch |

Two kinds of punch are accepted but wait for a manager on the **Check punches** page:

- **Unknown `device_user_id`:** stored. When it is linked to an employee, past days are recalculated.
- **Doubtful time:** the result has `"review": "future_time"` (more than 5 minutes ahead) or `"review": "old_time"` (more than 45 days ago). It does not count until someone accepts it.

## Heartbeat: `/api/device/heartbeat`

Send it every minute or two. A device that has been silent for 10 minutes shows as offline.

```bash
curl -sS "$URL/api/device/heartbeat" \
  -H "Authorization: Bearer $DEVICE_KEY" \
  -H "Content-Type: application/json" \
  -d '{ "device_time": "2026-12-29T08:05:00+05:30", "problems": [] }'
```

`device_time` is the **fingerprint machine's** clock, not the Pi's. The Devices page warns when it is more than 2 minutes off.

`problems` is optional and replaces the list of the last heartbeat. The Devices page shows each one:

| Problem | Meaning |
|---|---|
| `time_zone` | The machine, or a punch on it, has an offset other than +05:30. Such punches stay on the machine and are not sent |
| `clock_not_set` | The Pi tried to correct the machine's clock, but it is still wrong |

```json
{ "server_time": "2026-12-29T02:35:01.120Z", "last_punched_at": "2026-12-29T02:34:00.000Z" }
```

`last_punched_at` is the newest punch stored for this device, or `null` if there are none. Punches flagged as future are left out. After a restart, read the machine's events from a little before this time; repeats come back as `duplicate`.

## User changes: `GET /api/device/jobs`

Saving an employee makes a job for every active machine. Ask for them every 10 seconds. A Pi that has been silent for a minute shows as offline on the Employees page.

```bash
curl -sS "$URL/api/device/jobs?machine=online" -H "Authorization: Bearer $DEVICE_KEY"
```

`machine` says whether the Pi can use the fingerprint machine: `online` (default), `offline` or `login_failed`. Only `online` returns jobs; otherwise they keep waiting and no try is used up. `check` is for testing the key: it returns no jobs and leaves the machine's status as it was.

```json
{
  "lease_seconds": 120,
  "jobs": [
    {
      "id": "cmb1x2y3z0001",
      "attempt": 1,
      "type": "upsert_user",
      "device_user_id": "1001",
      "name": "නිමල් පෙරේරා",
      "created_by_us": false,
      "linked": false
    }
  ]
}
```

| Field | Meaning |
|---|---|
| `type` | `upsert_user` (add or rename) or `delete_user` |
| `attempt` | Send it back with the result |
| `created_by_us` | An earlier job put this user on the machine, so another name there is our own old one |
| `linked` | The owner chose a user who was already on the machine. For `upsert_user`: check that the ID exists, do not change it |

- Up to 20 jobs, only for this device. The ID and the name are the only personal data; NIC, phone, job and salary are never sent.
- The jobs belong to the Pi for `lease_seconds`. Those without a result by then are handed out again.
- An edit replaces a waiting job. If the old one is already with the Pi, the new one is held back until that one has finished or its lease has ended, so an old name never overwrites a newer one.

## Result of a job: `POST /api/device/jobs/{id}/result`

```bash
curl -sS "$URL/api/device/jobs/cmb1x2y3z0001/result" \
  -H "Authorization: Bearer $DEVICE_KEY" \
  -H "Content-Type: application/json" \
  -d '{ "status": "success", "attempt": 1, "fingerprint_count": 0 }'
```

| `status` | Other fields, all required |
|---|---|
| `success` | `attempt`; `fingerprint_count`: 0–100, or `null` when the machine does not say |
| `failed` | `attempt`; `error_code`: lowercase letters and `_`, up to 40; `error_message`: up to 200 characters, may be empty |

Report `success` only after a new search on the machine shows the change. Never send fingerprint data; any other field is refused.

```json
{ "recorded": true, "job_status": "done" }
```

Sending the same result again is safe: it is counted once and answers `"recorded": false`. `job_status` is `pending` (will be tried again), `done`, `failed` or `replaced` (a newer change exists).

After a failure the server waits 30 seconds, then 2, 10 and 30 minutes. It stops after the 5th try and shows a **Retry** button. `conflict`, `not_supported`, `name_too_long` and `not_on_machine` stop at once, because trying again cannot help. All codes are explained in [pi-agent/README.md](../pi-agent/README.md#when-something-fails).

## Errors

The body is `{ "error": "<code>" }` and nothing from the request was stored.

| HTTP | Code | What the Pi does |
|---|---|---|
| 400 | `invalid_json`, `invalid_body`, `too_many_events` | Fix the request; do not repeat it |
| 400 | `invalid_machine` | `machine` is not one of the four values |
| 404 | `job_not_found` | Not a job of this device. Forget it |
| 401 | `invalid_key` | Key is wrong, replaced or revoked, or the device is turned off. Keep the punches and retry slowly |
| 413 | `body_too_large` | Over 256 KB. Send fewer events |
| 429 | `rate_limited` | Wait `Retry-After` seconds. The limit is 120 requests a minute per device |
| 500 | `server_error` | Keep the punches and retry, waiting longer each time |

Keep each punch on the Pi until it comes back as `accepted` or `duplicate`. Repeating a batch after a timeout is always safe.

## Try it locally

```bash
DEVICE_KEY=nwp_... npm run device:simulate                       # today, up to now
DEVICE_KEY=nwp_... npm run device:simulate -- --date 2026-12-28  # a full day
```

It sends one working day for users 101–108 (on time, late, OT, absent, forgot to punch out and so on) plus an unknown user 999. It only sends to localhost, because raw punches can never be deleted.
