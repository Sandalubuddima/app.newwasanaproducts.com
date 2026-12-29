/**
 * Pretends to be the Raspberry Pi and sends one realistic working day to a local server.
 *
 *   DEVICE_KEY=nwp_... npm run device:simulate -- [--date 2026-12-28] [--users 101,102] [--url http://localhost:3000]
 *
 * Punches later than now are not sent, so running it again later in the day adds only the new ones.
 */
import { parseArgs } from "node:util";
import { colomboDate, instantAt, isDateString } from "../src/services/time";

const { values } = parseArgs({
  options: {
    url: { type: "string", default: "http://localhost:3000" },
    date: { type: "string", default: colomboDate(new Date()) },
    users: { type: "string", default: "101,102,103,104,105,106,107,108" },
  },
});
const key = process.env.DEVICE_KEY;
const { url, date } = values;
const BATCH = 500;

/** Minutes after midnight for each kind of day. Users take these in turn. */
const DAYS: { what: string; punches: number[] }[] = [
  { what: "on time", punches: [474, 1021] },
  { what: "pressed twice in the morning", punches: [476, 477, 1023] },
  { what: "late", punches: [507, 1022] },
  { what: "OT", punches: [470, 1145] },
  { what: "absent", punches: [] },
  { what: "went out for lunch", punches: [478, 725, 768, 1024] },
  { what: "forgot to punch out", punches: [479] },
  { what: "left early", punches: [472, 930] },
];

const iso = (instant: Date) => new Date(instant.getTime() + 330 * 60_000).toISOString().slice(0, 19) + "+05:30";

async function post(path: string, body: unknown) {
  const response = await fetch(new URL(path, url), {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
    body: JSON.stringify(body),
  });
  const reply = await response.json().catch(() => null);
  if (!response.ok) throw new Error(`${path} answered ${response.status} ${JSON.stringify(reply)}`);
  return reply;
}

async function main() {
  if (!key) throw new Error("Set DEVICE_KEY. Create one on the Devices page.");
  if (!isDateString(date)) throw new Error("--date must look like 2026-12-28.");
  // Raw punches can never be deleted, so fake ones must not reach the real system.
  if (!["localhost", "127.0.0.1", "[::1]"].includes(new URL(url).hostname)) {
    throw new Error("The simulator only sends to localhost.");
  }

  const people = values.users.split(",").map((user, i) => ({ user: user.trim(), ...DAYS[i % DAYS.length] }));
  people.push({ user: "999", what: "not matched to an employee", punches: [480, 1020] });
  const now = new Date();
  const events = people
    .flatMap(({ user, punches }) => punches.map((minute) => ({ user, minute, at: instantAt(date, minute) })))
    .filter((p) => p.at <= now)
    .sort((a, b) => a.at.getTime() - b.at.getTime())
    .map((p) => ({ event_id: `sim-${date}-${p.user}-${p.minute}`, device_user_id: p.user, punched_at: iso(p.at) }));

  for (const { user, what } of people) console.log(`${user.padStart(5)}  ${what}`);
  console.log("heartbeat", await post("/api/device/heartbeat", { device_time: iso(now) }));
  for (let i = 0; i < events.length; i += BATCH) {
    const { results, ...totals } = await post("/api/device/events", { events: events.slice(i, i + BATCH) });
    console.log("events   ", totals);
    for (const r of results) if (r.status === "rejected") console.log("rejected ", r);
  }
  console.log("heartbeat", await post("/api/device/heartbeat", { device_time: iso(new Date()) }));
}

main().catch((error: Error) => {
  console.error(error.message);
  process.exitCode = 1;
});
