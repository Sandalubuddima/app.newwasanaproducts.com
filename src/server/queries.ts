import type { AttendanceStatus, DayType } from "@/generated/prisma/client";
import { isDeviceOnline } from "@/services/devices";
import { overallProgress, targetProgress } from "@/services/targets";
import { addDays, colomboDate, datesBetween, fromDbDate, monthRange, toDbDate, type DateString } from "@/services/time";
import { ensureDays } from "./attendance";
import { db } from "./db";

export type AttendanceRow = {
  employeeId: string;
  employeeNo: string;
  employeeName: string;
  date: DateString;
  shiftName: string;
  /** null = no attendance is recorded for this day yet */
  status: AttendanceStatus | null;
  dayType: DayType | null;
  firstIn: Date | null;
  lastOut: Date | null;
  workedMinutes: number;
  lateMinutes: number;
  earlyLeaveMinutes: number;
  otMinutes: number;
  corrected: boolean;
  correctionReason: string | null;
};

const EMPTY_DAY = {
  status: null,
  dayType: null,
  firstIn: null,
  lastOut: null,
  workedMinutes: 0,
  lateMinutes: 0,
  earlyLeaveMinutes: 0,
  otMinutes: 0,
  corrected: false,
};

const pickDay = (row: Omit<AttendanceRow, "employeeId" | "employeeNo" | "employeeName" | "date" | "shiftName" | "correctionReason">) => ({
  status: row.status,
  dayType: row.dayType,
  firstIn: row.firstIn,
  lastOut: row.lastOut,
  workedMinutes: row.workedMinutes,
  lateMinutes: row.lateMinutes,
  earlyLeaveMinutes: row.earlyLeaveMinutes,
  otMinutes: row.otMinutes,
  corrected: row.corrected,
});

/** Everyone employed on a date, with their attendance. */
export async function getAttendanceDay(date: DateString): Promise<AttendanceRow[]> {
  await ensureDays({ from: date, to: date });
  const day = toDbDate(date);
  const employees = await db.employee.findMany({
    where: { joinDate: { lte: day }, OR: [{ inactiveSince: null }, { inactiveSince: { gte: day } }] },
    include: {
      shift: true,
      days: { where: { date: day }, include: { shift: true } },
      corrections: { where: { date: day } },
    },
    orderBy: { employeeNo: "asc" },
  });
  return employees.map((e) => ({
    employeeId: e.id,
    employeeNo: e.employeeNo,
    employeeName: e.name,
    date,
    shiftName: (e.days[0]?.shift ?? e.shift).name,
    ...(e.days[0] ? pickDay(e.days[0]) : EMPTY_DAY),
    correctionReason: e.corrections[0]?.reason ?? null,
  }));
}

/** One employee's month, up to today. */
export async function getAttendanceMonth(employeeId: string, month: string): Promise<AttendanceRow[]> {
  const range = monthRange(month);
  const today = colomboDate(new Date());
  const to = range.to < today ? range.to : today;
  await ensureDays({ from: range.from, to, employeeIds: [employeeId] });
  const dates = { gte: toDbDate(range.from), lte: toDbDate(to) };
  const employee = await db.employee.findUnique({
    where: { id: employeeId },
    include: {
      shift: true,
      days: { where: { date: dates }, include: { shift: true } },
      corrections: { where: { date: dates } },
    },
  });
  if (!employee) return [];
  const days = new Map(employee.days.map((d) => [fromDbDate(d.date), d]));
  const reasons = new Map(employee.corrections.map((c) => [fromDbDate(c.date), c.reason]));
  const joined = fromDbDate(employee.joinDate);
  const left = employee.inactiveSince ? fromDbDate(employee.inactiveSince) : null;
  return datesBetween(range.from, to)
    .filter((date) => date >= joined && (!left || date <= left))
    .map((date) => {
      const day = days.get(date);
      return {
        employeeId,
        employeeNo: employee.employeeNo,
        employeeName: employee.name,
        date,
        shiftName: (day?.shift ?? employee.shift).name,
        ...(day ? pickDay(day) : EMPTY_DAY),
        correctionReason: reasons.get(date) ?? null,
      };
    });
}

export type Totals = ReturnType<typeof sumAttendance>;

export function sumAttendance(rows: AttendanceRow[]) {
  const count = (test: (row: AttendanceRow) => boolean) => rows.filter(test).length;
  const sum = (field: "workedMinutes" | "lateMinutes" | "otMinutes") => rows.reduce((n, r) => n + r[field], 0);
  return {
    present: count((r) => r.firstIn !== null),
    late: count((r) => r.lateMinutes > 0),
    absent: count((r) => r.status === "ABSENT"),
    missingOut: count((r) => r.status === "MISSING_OUT"),
    workedMinutes: sum("workedMinutes"),
    lateMinutes: sum("lateMinutes"),
    otMinutes: sum("otMinutes"),
  };
}

export async function getTargets(date: DateString) {
  const targets = await db.dailyTarget.findMany({
    where: { date: toDbDate(date) },
    include: { employee: true, product: true },
    orderBy: [{ employee: { employeeNo: "asc" } }, { product: { name: "asc" } }],
  });
  return targets.map((t) => {
    const target = t.targetQty.toNumber();
    const completed = t.completedQty.toNumber();
    return {
      id: t.id,
      employeeId: t.employeeId,
      employeeNo: t.employee.employeeNo,
      employeeName: t.employee.name,
      productId: t.productId,
      productName: t.product.name,
      unit: t.product.unit,
      target,
      completed,
      progress: targetProgress(target, completed),
    };
  });
}
export type TargetRow = Awaited<ReturnType<typeof getTargets>>[number];

export async function getDashboard(now = new Date()) {
  const today = colomboDate(now);
  const weekStart = addDays(today, -6);
  const monthStart = `${today.slice(0, 7)}-01`;
  await ensureDays({ from: weekStart < monthStart ? weekStart : monthStart, to: today, now });

  const [week, ot, inNow, punches, devices, targets, employeeCount] = await Promise.all([
    db.dailyAttendance.findMany({
      where: { date: { gte: toDbDate(weekStart), lte: toDbDate(today) } },
      select: { date: true, status: true, lateMinutes: true, firstIn: true },
    }),
    db.dailyAttendance.aggregate({
      where: { date: { gte: toDbDate(monthStart), lte: toDbDate(today) } },
      _sum: { otMinutes: true },
    }),
    // A night shift that started yesterday is still "in now".
    db.dailyAttendance.count({ where: { status: "IN", date: { gte: toDbDate(addDays(today, -1)) } } }),
    db.punchEvent.findMany({ orderBy: { punchedAt: "desc" }, take: 8, include: { device: true } }),
    db.device.findMany({ where: { active: true }, orderBy: { name: "asc" } }),
    getTargets(today),
    db.employee.count({ where: { active: true } }),
  ]);
  const names = new Map(
    (
      await db.employee.findMany({
        where: { deviceUserId: { in: punches.map((p) => p.deviceUserId) } },
        select: { deviceUserId: true, name: true },
      })
    ).map((e) => [e.deviceUserId, e.name]),
  );

  const days = datesBetween(weekStart, today).map((date) => {
    const rows = week.filter((r) => fromDbDate(r.date) === date);
    const came = rows.filter((r) => r.firstIn !== null);
    const late = came.filter((r) => r.lateMinutes > 0).length;
    return {
      date,
      onTime: came.length - late,
      late,
      absent: rows.filter((r) => r.status === "ABSENT").length,
      missingOut: rows.filter((r) => r.status === "MISSING_OUT").length,
    };
  });
  const lastMissing = days.findLast((d) => d.missingOut > 0);

  return {
    today,
    employeeCount,
    hasAttendance: week.length > 0 || punches.length > 0,
    inNow,
    late: days.at(-1)!.late,
    absent: days.at(-1)!.absent,
    /** Not yet fixed, over the last 7 days: a day only becomes "missing out" once it is over. */
    missingOut: days.reduce((n, d) => n + d.missingOut, 0),
    lastMissingDate: lastMissing?.date ?? null,
    otMinutes: ot._sum.otMinutes ?? 0,
    targets: {
      count: targets.length,
      completed: targets.filter((t) => t.progress.completed).length,
      percent: overallProgress(targets),
    },
    days,
    punches: punches.map((p) => ({
      id: p.id,
      name: names.get(p.deviceUserId) ?? null,
      deviceUserId: p.deviceUserId,
      deviceName: p.device.name,
      punchedAt: p.punchedAt,
    })),
    devices: devices.map((d) => ({
      id: d.id,
      name: d.name,
      lastSeenAt: d.lastSeenAt,
      online: isDeviceOnline(d.lastSeenAt, now),
    })),
  };
}
export type Dashboard = Awaited<ReturnType<typeof getDashboard>>;

export function getEmployeeOptions() {
  return db.employee.findMany({
    select: { id: true, employeeNo: true, name: true, active: true },
    orderBy: [{ active: "desc" }, { employeeNo: "asc" }],
  });
}
