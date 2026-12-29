import { beforeEach, describe, expect, it } from "vitest";
import { correctDay, ensureDays, recordPunches, removeCorrection } from "@/server/attendance";
import { db } from "@/server/db";
import { updateEmployee } from "@/server/employees";
import { getAttendanceDay, getDashboard } from "@/server/queries";
import { addDays, colomboDate, instantAt, parseLocalDateTime, toDbDate } from "@/services/time";
import { addWorkplace, wipe } from "./helpers";

const actor = { id: "u1", name: "Tester" };
const at = parseLocalDateTime;
const DATE = "2026-11-10";
const NEXT = "2026-11-11";
const later = at("2026-11-12T12:00");

const day = (employeeId: string, date = DATE) =>
  db.dailyAttendance.findUnique({ where: { employeeId_date: { employeeId, date: toDbDate(date) } } });
const punch = (eventId: string, time: string) => ({ eventId, deviceUserId: "1", punchedAt: at(time) });

describe("attendance storage", () => {
  let place: Awaited<ReturnType<typeof addWorkplace>>;
  beforeEach(async () => {
    await wipe();
    place = await addWorkplace();
  });

  it("stores each device event once and calculates the day", async () => {
    const events = [punch("a", `${DATE}T08:15`), punch("b", `${DATE}T18:00`)];
    expect(await recordPunches(place.device.id, events, later)).toEqual([
      { status: "accepted", flag: null },
      { status: "accepted", flag: null },
    ]);
    expect(await recordPunches(place.device.id, events, later)).toEqual([{ status: "duplicate" }, { status: "duplicate" }]);
    expect(await day(place.employee.id)).toMatchObject({ status: "PRESENT", lateMinutes: 15, otMinutes: 60, final: true });
  });

  it("fixes the day when the out punch arrives late from an offline device", async () => {
    await recordPunches(place.device.id, [punch("a", `${DATE}T08:00`)], later);
    expect((await day(place.employee.id))?.status).toBe("MISSING_OUT");
    await recordPunches(place.device.id, [punch("b", `${DATE}T17:00`)], later);
    expect((await day(place.employee.id))?.status).toBe("PRESENT");
  });

  it("never allows raw punches to be edited or deleted", async () => {
    await recordPunches(place.device.id, [punch("a", `${DATE}T08:00`)], later);
    await expect(db.punchEvent.updateMany({ data: { deviceUserId: "2" } })).rejects.toThrow(/append only/);
    await expect(db.punchEvent.deleteMany()).rejects.toThrow(/append only/);
  });

  it("fills in absences, but not before the system was in use", async () => {
    await recordPunches(place.device.id, [punch("a", `${DATE}T08:00`), punch("b", `${DATE}T17:00`)], later);
    await ensureDays({ from: "2026-11-01", to: NEXT, now: later });
    expect((await day(place.employee.id, NEXT))?.status).toBe("ABSENT");
    expect(await day(place.employee.id, "2026-11-09")).toBeNull();
  });

  it("applies corrections, keeps the punches and writes the audit log", async () => {
    const id = place.employee.id;
    await recordPunches(place.device.id, [punch("a", `${DATE}T08:00`)], later);
    await correctDay(actor, { employeeId: id, date: DATE, inAt: `${DATE}T08:00`, outAt: `${DATE}T17:00`, reason: "Forgot" }, later);
    expect(await day(id)).toMatchObject({ status: "PRESENT", corrected: true, workedMinutes: 480 });
    expect(await db.punchEvent.count()).toBe(1);

    // A new punch must not undo the correction.
    await recordPunches(place.device.id, [punch("b", `${DATE}T16:00`)], later);
    expect(await day(id)).toMatchObject({ corrected: true, workedMinutes: 480 });

    await removeCorrection(actor, { employeeId: id, date: DATE, reason: "Wrong day" }, later);
    expect(await day(id)).toMatchObject({ corrected: false, workedMinutes: 420 });

    const log = await db.auditLog.findMany({ orderBy: { at: "asc" } });
    expect(log.map((l) => [l.action, l.reason, l.actorName])).toEqual([
      ["correct", "Forgot", "Tester"],
      ["uncorrect", "Wrong day", "Tester"],
    ]);
    expect(log[0].before).toMatchObject({ status: "MISSING_OUT" });
    await expect(db.auditLog.deleteMany()).rejects.toThrow(/append only/);
  });

  it("handles simultaneous updates without losing any", async () => {
    await Promise.all([
      recordPunches(place.device.id, [punch("a", `${DATE}T08:00`)], later),
      recordPunches(place.device.id, [punch("b", `${DATE}T17:00`)], later),
      ensureDays({ from: DATE, to: NEXT, now: later }),
    ]);
    expect((await day(place.employee.id))?.status).toBe("PRESENT");
  });

  it("changes shift only from the chosen day", async () => {
    const today = colomboDate(new Date());
    const [old, recent] = [addDays(today, -5), addDays(today, -2)];
    await recordPunches(
      place.device.id,
      [old, recent].map((d) => ({ eventId: d, deviceUserId: "1", punchedAt: instantAt(d, 9 * 60) })),
    );
    const { workingDays } = place.shift;
    const lateShift = await db.shift.create({ data: { name: "Late", startMinute: 540, endMinute: 1080, workingDays } });
    const { employeeNo, deviceUserId, name } = place.employee;
    await updateEmployee(actor, place.employee.id, {
      employeeNo, deviceUserId, name, nic: null, phone: null, job: null,
      joinDate: "2020-01-01", active: true, shiftId: lateShift.id, shiftFrom: addDays(today, -3),
    });
    expect(await day(place.employee.id, old)).toMatchObject({ shiftId: place.shift.id, lateMinutes: 60 });
    expect(await day(place.employee.id, recent)).toMatchObject({ shiftId: lateShift.id, lateMinutes: 0 });
  });

  it("expects nothing after an employee becomes inactive", async () => {
    await db.employee.update({ where: { id: place.employee.id }, data: { active: false, inactiveSince: toDbDate(DATE) } });
    await recordPunches(place.device.id, [punch("a", `${DATE}T08:00`), punch("b", `${DATE}T17:00`)], later);
    await ensureDays({ from: DATE, to: NEXT, now: later });
    expect(await day(place.employee.id, NEXT)).toBeNull();
    expect(await getAttendanceDay(NEXT)).toEqual([]);
  });

  it("builds the dashboard from the database", async () => {
    const now = at(`${NEXT}T10:00`);
    const second = await db.employee.create({
      data: { employeeNo: "E2", deviceUserId: "2", name: "Two", joinDate: toDbDate("2020-01-01"), shiftId: place.shift.id, createdAt: at(`${DATE}T00:00`) },
    });
    await recordPunches(
      place.device.id,
      [punch("a", `${DATE}T08:00`), punch("b", `${DATE}T19:00`), punch("c", `${NEXT}T08:30`), { ...punch("d", `${DATE}T08:00`), deviceUserId: "2" }],
      now,
    );
    const product = await db.product.create({ data: { name: "Papadam", unit: "packets" } });
    await db.dailyTarget.create({
      data: { employeeId: second.id, productId: product.id, date: toDbDate(NEXT), targetQty: 200, completedQty: 50 },
    });
    expect(await getDashboard(now)).toMatchObject({
      inNow: 1,
      late: 1,
      absent: 1,
      missingOut: 1,
      lastMissingDate: DATE,
      otMinutes: 120,
      targets: { count: 1, completed: 0, percent: 25 },
      devices: [{ name: "Gate", online: true }],
    });
  });
});
