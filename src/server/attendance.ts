import type { AttendanceCorrection, DailyAttendance, Shift } from "@/generated/prisma/client";
import { calculateDay } from "@/services/attendance";
import {
  addDays,
  colomboDate,
  datesBetween,
  fromDbDate,
  instantAt,
  parseLocalDateTime,
  toDbDate,
  type DateString,
} from "@/services/time";
import { ApiError } from "./api-error";
import { audit, type Actor } from "./audit";
import { db, type Tx } from "./db";

/** An open day is recalculated on view at most this often; new punches always recalculate at once. */
const OPEN_DAY_MAX_AGE_MS = 60_000;
/** How far back to fill in missing days before a shift change. */
const SHIFT_CHANGE_BACKFILL_DAYS = 62;

const key = (employeeId: string, date: DateString) => `${employeeId}|${date}`;

/** Runs one attendance calculation at a time, so an older result can never overwrite a newer one. */
export function attendanceTransaction<T>(run: (tx: Tx) => Promise<T>): Promise<T> {
  return db.$transaction(
    async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(74201)`;
      return run(tx);
    },
    { maxWait: 15_000, timeout: 60_000 },
  );
}

type Person = { id: string; deviceUserId: string; joinDate: Date; inactiveSince: Date | null; createdAt: Date };

/**
 * The first day each employee is expected. Without this, the days before the system was
 * in use would all be recorded as absent.
 */
async function trackingStarts(tx: Tx, people: Person[]): Promise<Map<string, DateString>> {
  const [firstPunch, firstCorrection, punches, corrections] = await Promise.all([
    tx.punchEvent.aggregate({ _min: { punchedAt: true } }),
    tx.attendanceCorrection.aggregate({ _min: { date: true } }),
    tx.punchEvent.groupBy({
      by: ["deviceUserId"],
      where: { deviceUserId: { in: people.map((p) => p.deviceUserId) } },
      _min: { punchedAt: true },
    }),
    tx.attendanceCorrection.groupBy({
      by: ["employeeId"],
      where: { employeeId: { in: people.map((p) => p.id) } },
      _min: { date: true },
    }),
  ]);
  const earliest = (...dates: (DateString | undefined)[]) => dates.filter((d) => d !== undefined).sort()[0];
  const punchDate = new Map(punches.map((p) => [p.deviceUserId, colomboDate(p._min.punchedAt!)]));
  const correctionDate = new Map(corrections.map((c) => [c.employeeId, fromDbDate(c._min.date!)]));
  const systemStart = earliest(
    firstPunch._min.punchedAt ? colomboDate(firstPunch._min.punchedAt) : undefined,
    firstCorrection._min.date ? fromDbDate(firstCorrection._min.date) : undefined,
  );

  const starts = new Map<string, DateString>();
  if (!systemStart) return starts;
  for (const p of people) {
    const known = earliest(colomboDate(p.createdAt), punchDate.get(p.deviceUserId), correctionDate.get(p.id))!;
    starts.set(p.id, [fromDbDate(p.joinDate), systemStart, known].sort().at(-1)!);
  }
  return starts;
}

const isEmployedOn = (p: Person, start: DateString | undefined, date: DateString) =>
  start !== undefined && date >= start && (!p.inactiveSince || date <= fromDbDate(p.inactiveSince));

type RecalculateOptions = {
  from: DateString;
  to: DateString;
  employeeIds?: string[];
  now?: Date;
  /** Use the employee's current shift instead of the one already stored for each day. */
  useCurrentShift?: boolean;
};

/** Rebuilds DailyAttendance from raw punches and corrections. Must run in `attendanceTransaction`. */
export async function recalculate(tx: Tx, options: RecalculateOptions): Promise<void> {
  const { from, employeeIds, now = new Date(), useCurrentShift = false } = options;
  const today = colomboDate(now);
  const to = options.to < today ? options.to : today;
  if (from > to) return;

  const dates = datesBetween(from, to);
  const employees = await tx.employee.findMany({ where: employeeIds ? { id: { in: employeeIds } } : {} });
  const ids = employees.map((e) => e.id);
  const range = { gte: toDbDate(from), lte: toDbDate(to) };
  const [shifts, holidays, stored, corrections, punches, starts] = await Promise.all([
    tx.shift.findMany(),
    tx.holiday.findMany({ where: { date: range } }),
    tx.dailyAttendance.findMany({
      where: { employeeId: { in: ids }, date: { gte: toDbDate(addDays(from, -1)), lte: toDbDate(addDays(to, 1)) } },
    }),
    tx.attendanceCorrection.findMany({ where: { employeeId: { in: ids }, date: range } }),
    tx.punchEvent.findMany({
      where: {
        deviceUserId: { in: employees.map((e) => e.deviceUserId) },
        punchedAt: { gte: instantAt(addDays(from, -1)), lt: instantAt(addDays(to, 3)) },
      },
      select: { deviceUserId: true, punchedAt: true },
    }),
    trackingStarts(tx, employees),
  ]);

  const shiftById = new Map<string, Shift>(shifts.map((s) => [s.id, s]));
  const holidayDates = new Set(holidays.map((h) => fromDbDate(h.date)));
  const storedByDay = new Map<string, DailyAttendance>(stored.map((r) => [key(r.employeeId, fromDbDate(r.date)), r]));
  const correctionByDay = new Map<string, AttendanceCorrection>(
    corrections.map((c) => [key(c.employeeId, fromDbDate(c.date)), c]),
  );
  const punchesByUser = new Map<string, Date[]>();
  for (const { deviceUserId, punchedAt } of punches) {
    const list = punchesByUser.get(deviceUserId);
    if (list) list.push(punchedAt);
    else punchesByUser.set(deviceUserId, [punchedAt]);
  }

  const toCreate: Omit<DailyAttendance, "id">[] = [];
  const toDelete: string[] = [];
  for (const employee of employees) {
    const punchTimes = punchesByUser.get(employee.deviceUserId) ?? [];
    const shiftOn = (date: DateString) => {
      const fixed = useCurrentShift && date >= from ? undefined : storedByDay.get(key(employee.id, date))?.shiftId;
      return shiftById.get(fixed ?? employee.shiftId)!;
    };
    for (const date of dates) {
      const row = storedByDay.get(key(employee.id, date));
      if (!isEmployedOn(employee, starts.get(employee.id), date)) {
        if (row) toDelete.push(row.id);
        continue;
      }
      const shift = shiftOn(date);
      const dayStart = instantAt(date, -24 * 60);
      const dayEnd = instantAt(date, 3 * 24 * 60);
      const result = calculateDay({
        date,
        shift,
        previousShift: shiftOn(addDays(date, -1)),
        nextShift: shiftOn(addDays(date, 1)),
        isHoliday: holidayDates.has(date),
        punches: punchTimes.filter((p) => p >= dayStart && p < dayEnd),
        correction: correctionByDay.get(key(employee.id, date)),
        now,
      });
      const data = { ...result, shiftId: shift.id, calculatedAt: now };
      if (row) await tx.dailyAttendance.update({ where: { id: row.id }, data });
      else toCreate.push({ ...data, employeeId: employee.id, date: toDbDate(date) });
    }
  }
  if (toDelete.length) await tx.dailyAttendance.deleteMany({ where: { id: { in: toDelete } } });
  if (toCreate.length) await tx.dailyAttendance.createMany({ data: toCreate });
}

/**
 * Makes sure every day in the range is calculated. Called before reading, so absences and
 * "missing out" appear as time passes without needing a scheduled job.
 */
export async function ensureDays(options: {
  from: DateString;
  to: DateString;
  employeeIds?: string[];
  now?: Date;
}): Promise<void> {
  const now = options.now ?? new Date();
  const today = colomboDate(now);
  const to = options.to < today ? options.to : today;
  if (options.from > to) return;

  const employees = await db.employee.findMany({
    where: options.employeeIds ? { id: { in: options.employeeIds } } : {},
  });
  const [starts, rows] = await Promise.all([
    trackingStarts(db, employees),
    db.dailyAttendance.findMany({
      where: {
        employeeId: { in: employees.map((e) => e.id) },
        date: { gte: toDbDate(options.from), lte: toDbDate(to) },
      },
      select: { employeeId: true, date: true, final: true, calculatedAt: true },
    }),
  ]);
  const fresh = new Set(
    rows
      .filter((r) => r.final || now.getTime() - r.calculatedAt.getTime() < OPEN_DAY_MAX_AGE_MS)
      .map((r) => key(r.employeeId, fromDbDate(r.date))),
  );

  const staleDates: DateString[] = [];
  const staleEmployees = new Set<string>();
  for (const date of datesBetween(options.from, to)) {
    for (const employee of employees) {
      if (!isEmployedOn(employee, starts.get(employee.id), date) || fresh.has(key(employee.id, date))) continue;
      staleDates.push(date);
      staleEmployees.add(employee.id);
    }
  }
  if (staleDates.length === 0) return;
  await attendanceTransaction((tx) =>
    recalculate(tx, { from: staleDates[0], to: staleDates.at(-1)!, employeeIds: [...staleEmployees], now }),
  );
}

/** Before changing an employee's shift: store past days with the old one. */
export async function backfillBeforeShiftChange(employeeId: string): Promise<void> {
  const today = colomboDate(new Date());
  await ensureDays({ from: addDays(today, -SHIFT_CHANGE_BACKFILL_DAYS), to: today, employeeIds: [employeeId] });
}

/**
 * Stores raw punches from a device and updates the affected days.
 * Safe to call again with the same events: event_id is unique per device.
 */
export async function recordPunches(
  deviceId: string,
  events: { eventId: string; deviceUserId: string; punchedAt: Date }[],
  now = new Date(),
): Promise<{ stored: number }> {
  return attendanceTransaction(async (tx) => {
    await tx.device.update({ where: { id: deviceId }, data: { lastSeenAt: now } });
    if (events.length === 0) return { stored: 0 };
    const { count } = await tx.punchEvent.createMany({
      data: events.map((e) => ({ ...e, deviceId, receivedAt: now })),
      skipDuplicates: true,
    });
    const employees = await tx.employee.findMany({
      where: { deviceUserId: { in: [...new Set(events.map((e) => e.deviceUserId))] } },
      select: { id: true },
    });
    const dates = events.map((e) => colomboDate(e.punchedAt)).sort();
    await recalculate(tx, {
      from: addDays(dates[0], -1),
      to: addDays(dates.at(-1)!, 1),
      employeeIds: employees.map((e) => e.id),
      now,
    });
    return { stored: count };
  });
}

type CorrectionInput = { employeeId: string; date: DateString; inAt: string; outAt: string | null; reason: string };

export async function correctDay(actor: Actor, input: CorrectionInput, now = new Date()): Promise<void> {
  const inAt = parseLocalDateTime(input.inAt);
  const outAt = input.outAt ? parseLocalDateTime(input.outAt) : null;
  if (inAt > now) throw new ApiError("invalid", ["inAt"]);
  if (outAt && outAt > now) throw new ApiError("invalid", ["outAt"]);

  await changeDay(actor, input, "correct", now, async (tx, where) => {
    const values = { inAt, outAt, reason: input.reason, byUserId: actor.id };
    await tx.attendanceCorrection.upsert({
      where: { employeeId_date: where },
      create: { ...where, ...values },
      update: values,
    });
  });
}

export async function removeCorrection(
  actor: Actor,
  input: { employeeId: string; date: DateString; reason: string },
  now = new Date(),
): Promise<void> {
  await changeDay(actor, input, "uncorrect", now, async (tx, where) => {
    await tx.attendanceCorrection.delete({ where: { employeeId_date: where } });
  });
}

async function changeDay(
  actor: Actor,
  input: { employeeId: string; date: DateString; reason: string },
  action: "correct" | "uncorrect",
  now: Date,
  change: (tx: Tx, where: { employeeId: string; date: Date }) => Promise<void>,
): Promise<void> {
  await attendanceTransaction(async (tx) => {
    const employee = await tx.employee.findUnique({ where: { id: input.employeeId } });
    if (!employee) throw new ApiError("notFound");
    if (
      input.date > colomboDate(now) ||
      input.date < fromDbDate(employee.joinDate) ||
      (employee.inactiveSince && input.date > fromDbDate(employee.inactiveSince))
    ) {
      throw new ApiError("outOfRange", ["date"]);
    }
    const where = { employeeId: input.employeeId, date: toDbDate(input.date) };
    const summary = () =>
      tx.dailyAttendance.findUnique({
        where: { employeeId_date: where },
        select: { status: true, firstIn: true, lastOut: true, workedMinutes: true, lateMinutes: true, otMinutes: true },
      });
    const before = await summary();
    await change(tx, where);
    await recalculate(tx, { from: input.date, to: input.date, employeeIds: [input.employeeId], now });
    await audit(tx, actor, {
      action,
      entity: "attendance",
      entityId: input.employeeId,
      label: `${employee.employeeNo} ${employee.name} · ${input.date}`,
      reason: input.reason,
      before,
      after: await summary(),
    });
  });
}
