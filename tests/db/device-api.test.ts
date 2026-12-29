import { beforeEach, describe, expect, it } from "vitest";
import * as events from "@/app/api/device/events/route";
import * as heartbeat from "@/app/api/device/heartbeat/route";
import * as deviceKey from "@/app/api/devices/[id]/key/route";
import { db } from "@/server/db";
import { hashDeviceKey, MAX_BODY_BYTES, newDeviceKey, REQUESTS_PER_MINUTE } from "@/server/device-api";
import { linkDeviceUser, reviewPunches, unlinkDeviceUser } from "@/server/punches";
import { getDashboard, getFlagged, getUnmatched } from "@/server/queries";
import { addDays, colomboDate, instantAt, toDbDate } from "@/services/time";
import { addUser, addWorkplace, call, signIn, wipe } from "./helpers";

const actor = { id: "u1", name: "Tester" };
const today = colomboDate(new Date());
const yesterday = addDays(today, -1);

let place: Awaited<ReturnType<typeof addWorkplace>>;
let key: string;

/** "YYYY-MM-DD", "HH:mm" → ISO with the Sri Lanka offset */
const iso = (date: string, clock: string) => `${date}T${clock}:00+05:30`;
const event = (event_id: string, punched_at: string, device_user_id = "1") => ({ event_id, device_user_id, punched_at });

function post(handler: (r: Request) => Promise<Response>, body: unknown, bearer: string | null = key) {
  const headers = new Headers({ "Content-Type": "application/json" });
  if (bearer !== null) headers.set("Authorization", `Bearer ${bearer}`);
  return handler(
    new Request("http://localhost:3000/api/device/x", {
      method: "POST",
      headers,
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
  );
}
const send = async (...list: unknown[]) => (await post(events.POST, { events: list })).json();
const day = (date: string, employeeId = place.employee.id) =>
  db.dailyAttendance.findUnique({ where: { employeeId_date: { employeeId, date: toDbDate(date) } } });

beforeEach(async () => {
  await wipe();
  place = await addWorkplace();
  key = newDeviceKey();
  await db.device.update({ where: { id: place.device.id }, data: { keyHash: hashDeviceKey(key), keyCreatedAt: new Date() } });
});

describe("device key", () => {
  it.each([null, "", "wrong", newDeviceKey()])("refuses a missing or wrong key (%s)", async (bad) => {
    for (const handler of [events.POST, heartbeat.POST]) {
      const response = await post(handler, { events: [event("a", iso(yesterday, "08:00"))] }, bad);
      expect(response.status).toBe(401);
      expect(await response.json()).toEqual({ error: "invalid_key" });
    }
    expect(await db.punchEvent.count()).toBe(0);
  });

  it("is shown once, stored as a hash, replaced and revoked", async () => {
    await addUser("OWNER");
    const options = { cookie: await signIn("OWNER"), id: place.device.id };
    const first = ((await (await call(deviceKey.POST, "POST", options)).json()) as { key: string }).key;
    const body = { device_time: new Date().toISOString() };
    expect((await post(heartbeat.POST, body, first)).status).toBe(200);
    expect((await post(heartbeat.POST, body, key)).status).toBe(401); // replaced

    const device = await db.device.findUniqueOrThrow({ where: { id: place.device.id } });
    expect(device.keyHash).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify([device, await db.auditLog.findMany()])).not.toContain(first);

    expect((await call(deviceKey.DELETE, "DELETE", options)).status).toBe(200);
    expect((await post(heartbeat.POST, body, first)).status).toBe(401);
    expect((await post(events.POST, { events: [event("a", iso(yesterday, "08:00"))] }, first)).status).toBe(401);
  });

  it("stops working when the device is turned off", async () => {
    await db.device.update({ where: { id: place.device.id }, data: { active: false } });
    expect((await post(heartbeat.POST, { device_time: new Date().toISOString() })).status).toBe(401);
  });
});

describe("POST /api/device/events", () => {
  it("stores punches and recalculates the day", async () => {
    const reply = await send(event("a", iso(yesterday, "08:20")), event("b", iso(yesterday, "18:00")));
    expect(reply).toEqual({
      accepted: 2,
      duplicate: 0,
      rejected: 0,
      results: [
        { index: 0, event_id: "a", status: "accepted" },
        { index: 1, event_id: "b", status: "accepted" },
      ],
    });
    expect(await day(yesterday)).toMatchObject({ status: "PRESENT", lateMinutes: 20, otMinutes: 60 });
    expect((await db.device.findFirstOrThrow()).lastSeenAt).not.toBeNull();
  });

  it("is idempotent, within one batch and between batches", async () => {
    const a = event("a", iso(yesterday, "08:00"));
    expect(await send(a, a)).toMatchObject({ accepted: 1, duplicate: 1 });
    // The same moment written with another offset is still the same punch.
    const utc = { ...a, punched_at: new Date(a.punched_at).toISOString() };
    expect(await send(a, utc)).toMatchObject({ accepted: 0, duplicate: 2 });
    expect(await db.punchEvent.count()).toBe(1);
  });

  it("does not hide a different punch that reuses an event ID", async () => {
    await send(event("a", iso(yesterday, "08:00")));
    expect(await send(event("a", iso(yesterday, "17:00")))).toMatchObject({
      rejected: 1,
      results: [{ status: "rejected", reason: "event_id_conflict" }],
    });
  });

  it("stores each event once when the same batch arrives twice at the same time", async () => {
    const batch = [event("a", iso(yesterday, "08:00")), event("b", iso(yesterday, "17:00"))];
    const replies = await Promise.all([send(...batch), send(...batch)]);
    expect(replies.map((r) => r.accepted).sort()).toEqual([0, 2]);
    expect(await db.punchEvent.count()).toBe(2);
  });

  it("rejects bad events one by one and keeps the good ones", async () => {
    const time = iso(yesterday, "08:00");
    const reply = await send(
      event("good", time),
      event("t1", "yesterday"),
      event("t2", `${yesterday}T08:00:00`), // no offset
      event("t3", `${yesterday}T25:00:00+05:30`),
      event("bad id!", time),
      event("u1", time, "Nimal Perera"),
      "text",
      { ...event("n1", time), name: "Nimal Perera" },
      { ...event("n2", time), card_no: "12345", picture: "AAAA" },
    );
    expect(reply).toMatchObject({ accepted: 1, rejected: 8 });
    expect(reply.results.slice(1).map((r: { reason: string }) => r.reason)).toEqual([
      "invalid_punched_at",
      "invalid_punched_at",
      "invalid_punched_at",
      "invalid_event_id",
      "invalid_device_user_id",
      "invalid_event",
      "unexpected_field",
      "unexpected_field",
    ]);
    expect(JSON.stringify(reply)).not.toMatch(/Nimal|12345|AAAA|bad id/);
    expect(await db.punchEvent.count()).toBe(1);
  });

  it("accepts 500 events and refuses 501", async () => {
    const many = Array.from({ length: 501 }, (_, i) => event(`e${i}`, iso(yesterday, "08:00")));
    const refused = await post(events.POST, { events: many });
    expect(refused.status).toBe(400);
    expect(await refused.json()).toEqual({ error: "too_many_events" });
    expect(await db.punchEvent.count()).toBe(0);
    expect(await send(...many.slice(0, 500))).toMatchObject({ accepted: 500 });
  });

  it("refuses empty, extra, broken and oversized bodies", async () => {
    const status = async (body: unknown) => (await post(events.POST, body)).status;
    expect(await status({ events: [] })).toBe(400);
    expect(await status({ events: [event("a", iso(yesterday, "08:00"))], operator: "x" })).toBe(400);
    expect(await status("{not json")).toBe(400);
    expect(await status("null")).toBe(400);
    expect(await status(" ".repeat(MAX_BODY_BYTES + 1))).toBe(413);
  });

  it("limits requests per device", async () => {
    let last = 200;
    for (let i = 0; i <= REQUESTS_PER_MINUTE; i++) last = (await post(heartbeat.POST, {})).status;
    expect(last).toBe(429);
  });
});

describe("unmatched users", () => {
  it("keeps the punches, lists them, and recalculates past days when linked", async () => {
    // A second person keeps the system in use, so the first one is absent before linking.
    await db.employee.create({
      data: { employeeNo: "E2", deviceUserId: "2", name: "Two", joinDate: toDbDate("2020-01-01"), shiftId: place.shift.id, createdAt: instantAt(addDays(today, -5)) },
    });
    await db.employee.update({ where: { id: place.employee.id }, data: { createdAt: instantAt(addDays(today, -5)) } });
    const old = addDays(today, -3);
    await send(event("x", iso(old, "08:00"), "2"));
    await getDashboard();
    expect((await day(old))?.status).toBe("ABSENT");

    expect(await send(event("a", iso(old, "08:00"), "77"), event("b", iso(old, "17:00"), "77"))).toMatchObject({ accepted: 2 });
    expect(await getUnmatched()).toMatchObject([{ deviceUserId: "77", count: 2, devices: "Gate" }]);

    await linkDeviceUser(actor, { deviceUserId: "77", employeeId: place.employee.id });
    expect(await getUnmatched()).toEqual([]);
    expect(await day(old)).toMatchObject({ status: "PRESENT", workedMinutes: 480 });
    // The first ID still works, and new punches with the linked one count too.
    await send(event("c", iso(yesterday, "08:00"), "1"), event("d", iso(yesterday, "17:00"), "77"));
    expect(await day(yesterday)).toMatchObject({ status: "PRESENT", workedMinutes: 480 });

    await unlinkDeviceUser(actor, "77");
    expect((await day(old))?.status).toBe("ABSENT");
    expect((await getUnmatched())[0].count).toBe(3);
  });

  it("does not link an ID that already belongs to someone", async () => {
    await expect(linkDeviceUser(actor, { deviceUserId: "1", employeeId: place.employee.id })).rejects.toThrow("duplicate");
  });
});

describe("doubtful times", () => {
  it("flags future and very old punches and does not count them", async () => {
    await send(event("ok", iso(yesterday, "08:00")));
    const reply = await send(event("f", iso(addDays(today, 3), "08:00")), event("o", "1970-01-01T08:00:00+05:30"));
    expect(reply.results).toMatchObject([
      { status: "accepted", review: "future_time" },
      { status: "accepted", review: "old_time" },
    ]);
    expect((await getFlagged()).map((g) => g.flag).sort()).toEqual(["FUTURE", "OLD"]);
    const dashboard = await getDashboard();
    expect(dashboard.punches).toHaveLength(1);
    expect(await db.dailyAttendance.count({ where: { date: { lt: toDbDate(yesterday) } } })).toBe(0);
  });

  it("counts a flagged punch only after it is accepted", async () => {
    const old = addDays(today, -60);
    await send(event("a", iso(old, "08:00")), event("b", iso(old, "17:00")));
    expect(await day(old)).toBeNull();
    const [group] = await getFlagged();
    await reviewPunches(actor, { punchIds: group.punches.map((p) => p.id), accepted: true });
    expect(await day(old)).toMatchObject({ status: "PRESENT", workedMinutes: 480 });
    expect(await getFlagged()).toEqual([]);
    await expect(reviewPunches(actor, { punchIds: [group.punches[0].id], accepted: false })).rejects.toThrow();
  });
});

describe("POST /api/device/heartbeat", () => {
  it("returns the server time and the last punch, ignoring future ones", async () => {
    const beat = async () => (await post(heartbeat.POST, { device_time: new Date().toISOString() })).json();
    const first = await beat();
    expect(first.last_punched_at).toBeNull();
    expect(Math.abs(Date.parse(first.server_time) - Date.now())).toBeLessThan(5000);

    await send(event("a", iso(yesterday, "17:00")), event("f", iso(addDays(today, 3), "08:00")));
    expect((await beat()).last_punched_at).toBe(new Date(iso(yesterday, "17:00")).toISOString());
  });

  it("measures how far off the machine clock is", async () => {
    await post(heartbeat.POST, { device_time: new Date(Date.now() + 300_000).toISOString() });
    const { clockOffsetSeconds } = await db.device.findFirstOrThrow();
    expect(Math.abs(clockOffsetSeconds! - 300)).toBeLessThanOrEqual(2);
    expect((await post(heartbeat.POST, { device_time: "1970-01-01T00:00:00Z" })).status).toBe(200);
    expect((await post(heartbeat.POST, { device_time: "now" })).status).toBe(400);
  });

  it("keeps the problems of the last heartbeat only", async () => {
    const device_time = new Date().toISOString();
    const problems = async () => (await db.device.findFirstOrThrow()).problems;
    expect((await post(heartbeat.POST, { device_time, problems: ["time_zone", "clock_not_set"] })).status).toBe(200);
    expect(await problems()).toEqual(["time_zone", "clock_not_set"]);
    expect((await post(heartbeat.POST, { device_time, problems: ["other"] })).status).toBe(400);
    expect((await post(heartbeat.POST, { device_time })).status).toBe(200); // an older Pi program
    expect(await problems()).toEqual([]);
  });
});
