import { beforeEach, describe, expect, it } from "vitest";
import * as events from "@/app/api/device/events/route";
import * as jobs from "@/app/api/device/jobs/route";
import * as jobResult from "@/app/api/device/jobs/[id]/result/route";
import * as deviceSync from "@/app/api/devices/[id]/sync/route";
import * as employees from "@/app/api/employees/route";
import * as employee from "@/app/api/employees/[id]/route";
import * as status from "@/app/api/employees/[id]/status/route";
import * as sync from "@/app/api/employees/[id]/sync/route";
import { db } from "@/server/db";
import { hashDeviceKey, newDeviceKey } from "@/server/device-api";
import { getEmployeeSync, leaseJobs, recordJobResult } from "@/server/device-jobs";
import { addUser, addWorkplace, call, signIn, wipe } from "./helpers";

type Job = {
  id: string; attempt: number; type: string; device_user_id: string; name: string; created_by_us: boolean; linked: boolean;
};

let place: Awaited<ReturnType<typeof addWorkplace>>;
let key: string;
let cookie: string;

const later = (minutes: number) => new Date(Date.now() + minutes * 60_000);

const device = (method: string, body?: unknown, id?: string, bearer = key, query = "") =>
  (method === "GET" ? jobs.GET : jobResult.POST)(
    new Request(`http://localhost:3000/api/device/jobs${query}`, {
      method,
      headers: { Authorization: `Bearer ${bearer}` },
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
    { params: Promise.resolve(id ? { id } : undefined) },
  );
const take = async (bearer = key) => ((await (await device("GET", undefined, undefined, bearer)).json()) as { jobs: Job[] }).jobs;
const succeed = (job: Job, fingerprint_count: number | null = 0) =>
  device("POST", { status: "success", attempt: job.attempt, fingerprint_count }, job.id);
const fail = (job: Job, error_code = "machine_error") =>
  device("POST", { status: "failed", attempt: job.attempt, error_code, error_message: "Busy" }, job.id);

const form = (name: string, extra: object = {}) => ({
  employeeNo: "E9", name, nic: "199012345678", phone: "0771234567", job: "Packing",
  joinDate: "2026-01-01", shiftId: place.shift.id, ...extra,
});
async function create(name = "Nimal", extra: object = {}) {
  const response = await call(employees.POST, "POST", { cookie, body: form(name, extra) });
  expect(response.status).toBe(200);
  return db.employee.findUniqueOrThrow({ where: { employeeNo: "E9" } });
}
const edit = (id: string, name: string, extra: object = {}, as = cookie) =>
  call(employee.PUT, "PUT", { cookie: as, id, body: form(name, extra) });
const setActive = (id: string, active: boolean) => call(status.POST, "POST", { cookie, id, body: { active } });
const state = async (id: string) => {
  const e = await db.employee.findUniqueOrThrow({ where: { id } });
  return (await getEmployeeSync([e])).get(id)!;
};
async function addDevice(serial: string) {
  const newKey = newDeviceKey();
  await db.device.create({ data: { serial, name: serial, keyHash: hashDeviceKey(newKey) } });
  return newKey;
}

beforeEach(async () => {
  await wipe();
  place = await addWorkplace();
  key = newDeviceKey();
  await db.device.update({ where: { id: place.device.id }, data: { keyHash: hashDeviceKey(key) } });
  await addUser("OWNER");
  cookie = await signIn("OWNER");
});

describe("job queue", () => {
  it("sends a new employee with only the ID and the name", async () => {
    const e = await create("නිමල්");
    expect(e.deviceUserId).toMatch(/^\d{4,}$/);
    expect((await state(e.id))[0]).toMatchObject({ state: "WAITING" });

    const reply = await (await device("GET")).json();
    expect(reply).toEqual({
      lease_seconds: 120,
      jobs: [{
        id: expect.any(String), attempt: 1, type: "upsert_user", device_user_id: e.deviceUserId, name: "නිමල්",
        created_by_us: false, linked: false,
      }],
    });
    expect((await state(e.id))[0]).toMatchObject({ state: "SENDING" });
    expect(await take()).toEqual([]); // leased

    expect(await (await succeed(reply.jobs[0])).json()).toEqual({ recorded: true, job_status: "done" });
    expect((await state(e.id))[0]).toMatchObject({ state: "ON_DEVICE", fingerprint: false });
  });

  it("gives at most 20 jobs", async () => {
    await db.deviceJob.createMany({
      data: Array.from({ length: 25 }, (_, i) => ({
        deviceId: place.device.id, employeeId: place.employee.id, deviceUserId: `9${i}`, type: "UPSERT_USER" as const, name: "x",
      })),
    });
    expect([(await take()).length, (await take()).length]).toEqual([20, 5]);
  });

  it("gives an unfinished job out again after two minutes", async () => {
    await create();
    const [first] = await take();
    expect(await leaseJobs(place.device.id, "ONLINE", later(1.9))).toEqual([]);
    expect(await leaseJobs(place.device.id, "ONLINE", later(2.1))).toMatchObject([{ id: first.id, attempt: 1 }]);
  });

  it("keeps jobs waiting while the machine is offline", async () => {
    const e = await create();
    const reply = await device("GET", undefined, undefined, key, "?machine=offline");
    expect(await reply.json()).toMatchObject({ jobs: [] });
    expect((await state(e.id))[0].state).toBe("WAITING");
    expect((await db.device.findUniqueOrThrow({ where: { id: place.device.id } })).machineState).toBe("OFFLINE");
    expect((await device("GET", undefined, undefined, key, "?machine=x")).status).toBe(400);
  });

  it("takes nothing and changes nothing for the read-only check", async () => {
    const e = await create();
    const before = (await db.device.findUniqueOrThrow({ where: { id: place.device.id } })).machineState;
    expect(await (await device("GET", undefined, undefined, key, "?machine=check")).json()).toMatchObject({ jobs: [] });
    expect((await db.device.findUniqueOrThrow({ where: { id: place.device.id } })).machineState).toBe(before);
    expect((await state(e.id))[0].state).toBe("WAITING");
  });

  it("lets a device see and finish only its own jobs", async () => {
    const other = await addDevice("D2");
    await create();
    const [mine] = await take();
    const [theirs] = await take(other);
    expect(theirs.id).not.toBe(mine.id);
    const body = { status: "success", attempt: 1, fingerprint_count: 0 };
    expect((await device("POST", body, mine.id, other)).status).toBe(404);
    expect((await db.deviceJob.findUniqueOrThrow({ where: { id: mine.id } })).status).toBe("SENDING");
    expect((await device("GET", undefined, undefined, newDeviceKey())).status).toBe(401);
  });

  it("counts a repeated result once", async () => {
    await create();
    const [job] = await take();
    expect(await (await fail(job)).json()).toEqual({ recorded: true, job_status: "pending" });
    expect(await (await fail(job)).json()).toEqual({ recorded: false, job_status: "pending" });
    const [again] = (await leaseJobs(place.device.id, "ONLINE", later(1))) as Job[];
    expect(again.attempt).toBe(2);
    await succeed(again);
    expect(await (await succeed(again)).json()).toEqual({ recorded: false, job_status: "done" });
    expect(await (await fail(again)).json()).toEqual({ recorded: false, job_status: "done" });
  });

  it("refuses unknown fields and bad results", async () => {
    await create();
    const [job] = await take();
    const good = { status: "success", attempt: 1, fingerprint_count: 1 };
    for (const bad of [{ ...good, name: "x" }, { ...good, template: "x" }, { ...good, attempt: 0 }, { status: "failed", attempt: 1 }, {}]) {
      expect((await device("POST", bad, job.id)).status).toBe(400);
    }
  });

  it("waits longer each time, stops after 5 tries, then can be retried", async () => {
    const e = await create();
    let now = new Date();
    const waits: number[] = [];
    for (let attempt = 1; attempt <= 5; attempt++) {
      const [job] = await leaseJobs(place.device.id, "ONLINE", now);
      expect(job.attempt).toBe(attempt);
      await recordJobResult(
        place.device.id, job.id,
        { attempt, success: false, errorCode: "machine_offline", errorMessage: "", fingerprintCount: null }, now,
      );
      const { nextAttemptAt } = await db.deviceJob.findUniqueOrThrow({ where: { id: job.id } });
      waits.push((nextAttemptAt.getTime() - now.getTime()) / 60_000);
      now = nextAttemptAt;
    }
    expect(waits).toEqual([0.5, 2, 10, 30, 0]);
    expect(await leaseJobs(place.device.id, "ONLINE", later(9999))).toEqual([]);
    expect((await state(e.id))[0]).toMatchObject({ state: "FAILED", errorCode: "machine_offline" });

    expect((await call(sync.POST, "POST", { cookie, id: e.id })).status).toBe(200);
    expect(await take()).toMatchObject([{ attempt: 1, name: "Nimal" }]);
  });

  it("stops at once when only a person can fix it", async () => {
    const e = await create();
    await fail((await take())[0], "conflict");
    expect((await state(e.id))[0]).toMatchObject({ state: "FAILED", errorCode: "conflict", errorMessage: "Busy" });
  });
});

describe("editing", () => {
  it("replaces a waiting job", async () => {
    const e = await create("Old");
    await edit(e.id, "New");
    expect(await take()).toMatchObject([{ name: "New" }]);
    expect(await db.deviceJob.count({ where: { status: "REPLACED" } })).toBe(1);
  });

  it("does nothing when the name stays the same", async () => {
    const e = await create();
    await edit(e.id, "Nimal", { phone: null });
    expect(await db.deviceJob.count()).toBe(1);
  });

  it("holds the new name until the old one is finished", async () => {
    const e = await create("Old");
    const [old] = await take();
    await edit(e.id, "New");
    expect((await state(e.id))[0].state).toBe("WAITING");
    expect(await take()).toEqual([]);
    await succeed(old);
    expect((await state(e.id))[0].state).toBe("WAITING"); // the old name does not count
    expect(await take()).toMatchObject([{ name: "New", created_by_us: true }]);
  });

  it("never sends the old name again after its lease ends or it fails", async () => {
    const e = await create("Old");
    const [old] = await take();
    await edit(e.id, "New");
    const [next] = (await leaseJobs(place.device.id, "ONLINE", later(3))) as Job[];
    expect(next.name).toBe("New");
    await succeed(next);
    expect((await (await succeed(old)).json()).job_status).toBe("done"); // very late
    expect((await state(e.id))[0].state).toBe("ON_DEVICE");
    expect(await leaseJobs(place.device.id, "ONLINE", later(99))).toEqual([]);

    await edit(e.id, "Third");
    const [third] = await take();
    await edit(e.id, "Fourth");
    expect((await (await fail(third)).json()).job_status).toBe("replaced");
    expect(await take()).toMatchObject([{ name: "Fourth" }]);
  });
});

describe("turning off and on", () => {
  it("removes every ID of the person and keeps the attendance", async () => {
    const e = await create();
    await succeed((await take())[0], 1);
    await db.deviceUserLink.create({ data: { deviceUserId: "77", employeeId: e.id } });
    await db.dailyAttendance.create({ data: { employeeId: e.id, date: new Date("2026-02-02"), shiftId: place.shift.id, status: "PRESENT", dayType: "WORKING", calculatedAt: new Date() } });

    expect((await setActive(e.id, false)).status).toBe(200);
    const list = await take();
    expect(list.map((j) => [j.type, j.device_user_id])).toEqual([["delete_user", e.deviceUserId], ["delete_user", "77"]]);
    for (const job of list) await succeed(job, null);
    expect(await state(e.id)).toMatchObject([{ state: "REMOVED", fingerprint: null }]);
    expect(await db.dailyAttendance.count({ where: { employeeId: e.id, status: "PRESENT" } })).toBe(1);

    await setActive(e.id, true);
    expect(await take()).toMatchObject([{ type: "upsert_user", device_user_id: e.deviceUserId, created_by_us: false }]);
    expect((await db.employee.findUniqueOrThrow({ where: { id: e.id } })).inactiveSince).toBeNull();
  });
});

describe("device user ID", () => {
  it("is never used twice", async () => {
    const first = Number((await create()).deviceUserId);
    // Used by hand on the machine before
    await db.punchEvent.create({
      data: { deviceId: place.device.id, eventId: "a", deviceUserId: String(first + 1), punchedAt: new Date() },
    });
    await call(employees.POST, "POST", { cookie, body: form("Bimal", { employeeNo: "E10", nic: null }) });
    const second = await db.employee.findUniqueOrThrow({ where: { employeeNo: "E10" } });
    expect(Number(second.deviceUserId)).toBe(first + 2);
  });

  it("cannot be changed except by an owner linking one", async () => {
    const e = await create();
    await edit(e.id, "Nimal", { deviceUserId: "5" });
    expect((await db.employee.findUniqueOrThrow({ where: { id: e.id } })).deviceUserId).toBe(e.deviceUserId);

    await addUser("MANAGER");
    const manager = await signIn("MANAGER");
    expect((await edit(e.id, "Nimal", { linkDeviceUserId: "5" }, manager)).status).toBe(403);
    expect((await edit(e.id, "Nimal", { linkDeviceUserId: "1" })).status).toBe(409); // another employee's
    await succeed((await take())[0]);

    expect((await edit(e.id, "Nimal", { linkDeviceUserId: "5" })).status).toBe(200);
    const list = await take();
    expect(list.map((j) => [j.type, j.device_user_id, j.linked])).toEqual([
      ["delete_user", e.deviceUserId, false],
      ["upsert_user", "5", true],
    ]);
    expect(list[0].created_by_us).toBe(true);
    expect(await db.deviceUserLink.findMany()).toMatchObject([{ deviceUserId: e.deviceUserId, employeeId: e.id }]);
  });

  it("never deletes or counts someone else's machine user after a conflict", async () => {
    const e = await create();
    await fail((await take())[0], "conflict");
    await edit(e.id, "Nimal", { linkDeviceUserId: "5" });
    expect(await take()).toMatchObject([{ type: "upsert_user", device_user_id: "5", linked: true }]);
    expect(await db.deviceUserLink.count()).toBe(0);
    await setActive(e.id, false);
    expect((await leaseJobs(place.device.id, "ONLINE", later(3))).map((j) => j.device_user_id)).toEqual(["5"]);
  });

  it("does not vouch for an ID that never reached the machine", async () => {
    const e = await create();
    await edit(e.id, "Nimal", { linkDeviceUserId: "5" });
    expect((await take())[0]).toMatchObject({
      type: "delete_user", device_user_id: e.deviceUserId, linked: false, created_by_us: false,
    });
  });

  it("can link the same ID after a conflict", async () => {
    const e = await create();
    await fail((await take())[0], "conflict");
    await edit(e.id, "Nimal", { linkDeviceUserId: e.deviceUserId });
    expect(await take()).toMatchObject([{ linked: true, created_by_us: false }]);
  });
});

describe("fingerprint", () => {
  const punch = (id: string, method?: string, at = new Date()) =>
    events.POST(
      new Request("http://localhost:3000/", {
        method: "POST",
        headers: { Authorization: `Bearer ${key}` },
        body: JSON.stringify({ events: [{ event_id: `${id}${at.getTime()}${method}`, device_user_id: id, punched_at: at.toISOString(), method }] }),
      }),
    );

  it("is unknown until the machine says so or a finger is used", async () => {
    const e = await create();
    await succeed((await take())[0], null);
    expect((await state(e.id))[0].fingerprint).toBeNull();
    await punch(e.deviceUserId);
    await punch(e.deviceUserId, "other");
    expect((await state(e.id))[0].fingerprint).toBeNull();
    await punch(e.deviceUserId, "fingerprint");
    expect((await state(e.id))[0].fingerprint).toBe(true);
  });

  it("is not proved by a punch older than the last check", async () => {
    const e = await create();
    await succeed((await take())[0], 0);
    await punch(e.deviceUserId, "fingerprint", later(-60));
    expect((await state(e.id))[0].fingerprint).toBe(false);
    await punch(e.deviceUserId, "fingerprint", later(1));
    expect((await state(e.id))[0].fingerprint).toBe(true);
  });
});

it("sends everybody to a new machine once, for owners only", async () => {
  await create();
  const other = await addDevice("D2");
  const id = (await db.device.findUniqueOrThrow({ where: { serial: "D2" } })).id;
  await addUser("MANAGER");
  expect((await call(deviceSync.POST, "POST", { cookie: await signIn("MANAGER"), id })).status).toBe(403);
  for (let i = 0; i < 2; i++) expect((await call(deviceSync.POST, "POST", { cookie, id })).status).toBe(200);
  expect(await take(other)).toHaveLength(2);
});

it("does not let an accountant change or send employees", async () => {
  const e = await create();
  await addUser("ACCOUNTANT");
  const accountant = await signIn("ACCOUNTANT");
  expect((await call(sync.POST, "POST", { cookie: accountant, id: e.id })).status).toBe(403);
  expect((await call(status.POST, "POST", { cookie: accountant, id: e.id, body: { active: false } })).status).toBe(403);
});
