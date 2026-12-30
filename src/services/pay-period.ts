import { addDays, monthRange, weekday, type DateString } from "./time";

export type PeriodKind = "day" | "week" | "month";

/** The day, the Monday–Sunday week or the calendar month that contains a date. */
export function periodRange(kind: PeriodKind, date: DateString): { from: DateString; to: DateString } {
  if (kind === "day") return { from: date, to: date };
  if (kind === "month") return monthRange(date.slice(0, 7));
  const from = addDays(date, -((weekday(date) + 6) % 7));
  return { from, to: addDays(from, 6) };
}

export function isPeriodEnd(settlement: string, date: DateString): boolean {
  return periodRange(settlement === "MONTHLY" ? "month" : "week", date).to === date;
}

/** The last period that is completely over by the end of `today`. */
export function lastPeriodEnd(settlement: string, today: DateString): DateString {
  if (isPeriodEnd(settlement, today)) return today;
  return addDays(periodRange(settlement === "MONTHLY" ? "month" : "week", today).from, -1);
}
