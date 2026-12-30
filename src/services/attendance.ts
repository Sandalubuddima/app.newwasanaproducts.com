import { DAY_MINUTES, instantAt, MINUTE_MS, weekday, addDays, type DateString } from "./time";

/** Punches this close to the previous kept punch are the same press. */
export const REPEAT_WINDOW_MS = 2 * MINUTE_MS;
/** A punch up to this long before the shift starts belongs to that shift, not the previous day's. */
export const EARLY_ARRIVAL_MINUTES = 4 * 60;

export type ShiftRule = {
  startMinute: number;
  endMinute: number;
  breakMinutes: number;
  graceMinutes: number;
  workingDays: number[];
};

export type DayInput = {
  date: DateString;
  shift: ShiftRule;
  /** Shifts of the neighbouring days; default to the same shift. */
  previousShift?: ShiftRule;
  nextShift?: ShiftRule;
  isHoliday: boolean;
  /** Any punches of this employee; those outside the day's window are ignored. */
  punches: Date[];
  correction?: { inAt: Date; outAt: Date | null } | null;
  now: Date;
};

export type DayResult = {
  dayType: "WORKING" | "OFF" | "HOLIDAY";
  status: "PENDING" | "IN" | "PRESENT" | "ABSENT" | "MISSING_OUT" | "OFF";
  firstIn: Date | null;
  lastOut: Date | null;
  punchCount: number;
  workedMinutes: number;
  lateMinutes: number;
  earlyLeaveMinutes: number;
  otMinutes: number;
  corrected: boolean;
  final: boolean;
};

/** Shift start and end as instants. An end at or before the start is on the next day. */
export function shiftTimes(date: DateString, shift: Pick<ShiftRule, "startMinute" | "endMinute">): { start: Date; end: Date } {
  const crossesMidnight = shift.endMinute <= shift.startMinute;
  return {
    start: instantAt(date, shift.startMinute),
    end: instantAt(date, shift.endMinute + (crossesMidnight ? DAY_MINUTES : 0)),
  };
}

/**
 * The moment punches stop belonging to `date` and start belonging to the next day.
 * Normally 4 hours before the next shift, so late OT still counts for `date`. If the shift
 * changed and that would cut into this one, the gap between them is split in half.
 */
function boundaryAfter(date: DateString, shift: ShiftRule, nextShift: ShiftRule): Date {
  const { end } = shiftTimes(date, shift);
  const { start: nextStart } = shiftTimes(addDays(date, 1), nextShift);
  const usual = nextStart.getTime() - EARLY_ARRIVAL_MINUTES * MINUTE_MS;
  return new Date(usual >= end.getTime() ? usual : (end.getTime() + nextStart.getTime()) / 2);
}

/** Which punches belong to `date`: start inclusive, end exclusive. Days never overlap or leave gaps. */
export function punchWindow(
  date: DateString,
  shift: ShiftRule,
  previousShift: ShiftRule = shift,
  nextShift: ShiftRule = shift,
): { start: Date; end: Date } {
  return {
    start: boundaryAfter(addDays(date, -1), previousShift, shift),
    end: boundaryAfter(date, shift, nextShift),
  };
}

/** Sorts punches and drops repeats within 2 minutes of the last kept one. */
export function removeRepeats(punches: Date[]): Date[] {
  const kept: Date[] = [];
  for (const punch of [...punches].sort((a, b) => a.getTime() - b.getTime())) {
    const last = kept.at(-1);
    if (!last || punch.getTime() - last.getTime() > REPEAT_WINDOW_MS) kept.push(punch);
  }
  return kept;
}

const minutesBetween = (from: Date, to: Date) =>
  Math.max(0, Math.floor((to.getTime() - from.getTime()) / MINUTE_MS));

/** Calculates one employee's day from raw punches. Pure: same input, same result. */
export function calculateDay(input: DayInput): DayResult {
  const { date, shift, isHoliday, correction, now } = input;
  const { start, end } = shiftTimes(date, shift);
  const window = punchWindow(date, shift, input.previousShift, input.nextShift);
  const dayType = isHoliday ? "HOLIDAY" : shift.workingDays.includes(weekday(date)) ? "WORKING" : "OFF";
  const final = now >= window.end;

  const punches = removeRepeats(input.punches.filter((p) => p >= window.start && p < window.end));
  const base: DayResult = {
    dayType,
    status: "PENDING",
    firstIn: null,
    lastOut: null,
    punchCount: punches.length,
    workedMinutes: 0,
    lateMinutes: 0,
    earlyLeaveMinutes: 0,
    otMinutes: 0,
    corrected: Boolean(correction),
    final,
  };

  const firstIn = correction?.inAt ?? punches[0] ?? null;
  if (!firstIn) {
    if (dayType !== "WORKING") return { ...base, status: "OFF" };
    const graceOver = minutesBetween(start, now) > shift.graceMinutes;
    return { ...base, status: graceOver ? "ABSENT" : "PENDING" };
  }

  const minutesAfterStart = minutesBetween(start, firstIn);
  const lateMinutes =
    dayType === "WORKING" && minutesAfterStart > shift.graceMinutes ? minutesAfterStart : 0;

  // An odd number of punches means the last one was an arrival, so they are still inside.
  // After the shift ends, three or more punches are read as first in / last out.
  const lastPunch = punches.length >= 2 ? punches[punches.length - 1] : null;
  const stillIn =
    !correction?.outAt && !final && (punches.length <= 1 || (punches.length % 2 === 1 && now < end));
  const lastOut = correction?.outAt ?? (lastPunch && lastPunch > firstIn ? lastPunch : null);

  if (stillIn) return { ...base, status: "IN", firstIn, lateMinutes };
  if (!lastOut) return { ...base, status: "MISSING_OUT", firstIn, lateMinutes };

  const workedMinutes = Math.max(0, minutesBetween(firstIn, lastOut) - shift.breakMinutes);
  return {
    ...base,
    status: "PRESENT",
    firstIn,
    lastOut,
    lateMinutes,
    workedMinutes,
    earlyLeaveMinutes: dayType === "WORKING" ? minutesBetween(lastOut, end) : 0,
    // On an off day or holiday all worked time is OT.
    otMinutes: dayType === "WORKING" ? minutesBetween(firstIn > end ? firstIn : end, lastOut) : workedMinutes,
  };
}
