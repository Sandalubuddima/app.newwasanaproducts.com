# New Wasana Products – staff attendance

Internal attendance system: employees, shifts, holidays, attendance, daily targets and a dashboard, in Sinhala and English.
Next.js (App Router), PostgreSQL + Prisma, Better Auth, Tailwind + shadcn/ui. Node 20.20 (`nvm use`).

## Run locally

```bash
nvm use
npm install
cp .env.example .env            # then fill in the values
createdb wasana_dev && createdb wasana_test
npm run db:deploy               # create the tables
npm run db:seed-owner           # first login, from OWNER_* in .env
npm run dev                     # http://localhost:3000
```

`npm run db:seed-demo` adds fake employees and punches. It only runs on localhost, and never in a database with real employees.

## Checks

```bash
npm run lint
npm run typecheck
npm test                        # or test:unit / test:db
npm run build
```

The database tests wipe `TEST_DATABASE_URL`; its database name must end in `_test`.

## Production

1. Set `DATABASE_URL`, `BETTER_AUTH_SECRET` and `BETTER_AUTH_URL=https://app.newwasanaproducts.com`.
2. `npm ci --include=dev && npm run db:deploy && npm run build`
3. `npm run db:seed-owner` once, then remove `OWNER_PASSWORD`.
4. `npm start` (uses `PORT`, default 3000) behind a proxy that provides HTTPS and sets `X-Forwarded-For`.

`GET /api/health` returns 200 when the database answers and 503 when it does not.
The build downloads Noto Sans Sinhala once, so it needs internet access; the running app does not.

## Attendance rules

Calculated by `src/services/attendance.ts` (pure functions, tested in `tests/unit`).

- Times are stored in UTC. A day is an Asia/Colombo date, and belongs to the date the shift **starts**.
- A day accepts punches from 4 hours before its shift until 4 hours before the next one, so late OT stays on the right day.
- First punch is in, last is out. A repeat within 2 minutes of the last counted punch is ignored.
- One punch only: "in now" while the day is open, then **missing out**. The out time is never guessed.
- Late counts from the shift start once the grace time has passed.
- Worked time is out minus in, minus the shift break.
- OT is time after the shift ends. On a weekly off day or holiday, all worked time is OT. Minutes are not rounded.
- Absences start from the first punch or correction in the system, so earlier days are not marked absent.

`PunchEvent` and `AuditLog` are append only, enforced by database triggers. `DailyAttendance` can be rebuilt at any time.
Days are calculated when punches arrive and when a page is opened; no scheduled job is needed.

An employee can have more than one device user ID: use **Check punches → Link** when someone is enrolled again, so punches with the old number still count.

## Roles

| | Owner | Manager | Accountant |
|---|---|---|---|
| View attendance, employees, shifts, targets and the change log, export CSV | ✓ | ✓ | ✓ |
| Edit employees, shifts, holidays, targets; correct attendance | ✓ | ✓ | |
| Link unmatched IDs, review doubtful punch times | ✓ | ✓ | |
| Manage users and devices | ✓ | | |

Rules are in `src/services/permissions.ts` and checked on the server for every page and API route.

## Next steps

- **Raspberry Pi program:** [pi-agent/](pi-agent/README.md) sends punches here and adds, renames or removes employees on the Hikvision machine, using the API in [docs/DEVICE_API.md](docs/DEVICE_API.md). Its tests: `cd pi-agent && python3 -m unittest`.
- **Payroll:** read `DailyAttendance` (whole minutes per employee and day) and add salary tables keyed on `employeeId`.
