/**
 * Sri Lanka time helpers. Instants are stored in UTC; a "day" is always an
 * Asia/Colombo calendar date written as "YYYY-MM-DD".
 * Sri Lanka has a fixed UTC+05:30 offset with no daylight saving.
 */
export type DateString = string;

const OFFSET_MS = 330 * 60_000;
export const MINUTE_MS = 60_000;
export const DAY_MINUTES = 24 * 60;

/** The Colombo date of an instant. */
export function colomboDate(instant: Date): DateString {
  return new Date(instant.getTime() + OFFSET_MS).toISOString().slice(0, 10);
}

/** The Colombo clock time of an instant, "HH:mm". */
export function colomboTime(instant: Date): string {
  return new Date(instant.getTime() + OFFSET_MS).toISOString().slice(11, 16);
}

/** The instant `minute` minutes after Colombo midnight of `date`. May exceed 24h. */
export function instantAt(date: DateString, minute = 0): Date {
  return new Date(Date.parse(`${date}T00:00:00Z`) - OFFSET_MS + minute * MINUTE_MS);
}

/** Parses a browser "YYYY-MM-DDTHH:mm" value as Colombo time. */
export function parseLocalDateTime(value: string): Date {
  return new Date(Date.parse(`${value}:00Z`) - OFFSET_MS);
}

export function toLocalDateTime(instant: Date): string {
  return `${colomboDate(instant)}T${colomboTime(instant)}`;
}

export function addDays(date: DateString, days: number): DateString {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

/** 0 = Sunday … 6 = Saturday */
export function weekday(date: DateString): number {
  return new Date(`${date}T00:00:00Z`).getUTCDay();
}

export function datesBetween(from: DateString, to: DateString): DateString[] {
  const dates: DateString[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) dates.push(d);
  return dates;
}

/** First and last date of a "YYYY-MM" month. */
export function monthRange(month: string): { from: DateString; to: DateString } {
  const [year, monthNo] = month.split("-").map(Number);
  const last = new Date(Date.UTC(year, monthNo, 0)).getUTCDate();
  return { from: `${month}-01`, to: `${month}-${String(last).padStart(2, "0")}` };
}

export function addMonths(month: string, count: number): string {
  const [year, monthNo] = month.split("-").map(Number);
  return new Date(Date.UTC(year, monthNo - 1 + count, 1)).toISOString().slice(0, 7);
}

export function isDateString(value: unknown): value is DateString {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().startsWith(value);
}

export function isMonthString(value: unknown): value is string {
  return typeof value === "string" && isDateString(`${value}-01`);
}

/** Prisma maps DATE columns to UTC midnight. */
export const toDbDate = (date: DateString): Date => new Date(`${date}T00:00:00Z`);
export const fromDbDate = (value: Date): DateString => value.toISOString().slice(0, 10);

/** 510 → "08:30" */
export function minuteToClock(minute: number): string {
  return `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;
}

/** "08:30" → 510 */
export function clockToMinute(clock: string): number {
  const [hours, minutes] = clock.split(":").map(Number);
  return hours * 60 + minutes;
}

/** 510 → "8:30" (a duration, not a clock time) */
export function formatDuration(minutes: number): string {
  return `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, "0")}`;
}
