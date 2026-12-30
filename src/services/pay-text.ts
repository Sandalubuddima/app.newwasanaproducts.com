import type { Dictionary, Lang } from "@/i18n";
import { definition, type ValueKey } from "./pay-values";
import { formatDuration, minuteToClock } from "./time";

/** 123450 → "1,234.50". Always two decimals, so columns line up. */
export function money(cents: number): string {
  const [whole, part] = [Math.floor(Math.abs(cents) / 100), Math.abs(cents) % 100];
  return `${cents < 0 ? "-" : ""}${whole.toLocaleString("en-US")}.${String(part).padStart(2, "0")}`;
}

/** For differences: always with + or -. */
export const signed = (cents: number) => (cents > 0 ? `+${money(cents)}` : money(cents));

/** For spreadsheets: a plain number. */
export const amount = (cents: number | null) => (cents === null ? "" : cents / 100);

export const nameIn = (lang: Lang, of: { name: string; nameSi: string | null }) => (lang === "si" && of.nameSi) || of.name;

/** What to put in the input box when changing a value. */
export function toInput(key: ValueKey, value: string | null): string {
  if (value === null) return "";
  const { kind } = definition(key);
  if (kind === "money") return money(Number(value)).replaceAll(",", "");
  if (kind === "clock" || kind === "duration") return minuteToClock(Number(value));
  return value;
}

/** A stored value as people read it. */
export function showValue(t: Dictionary, key: ValueKey, value: string | null, sectionName: (id: string) => string = (id) => id): string {
  if (value === null) return t.notSet;
  const { kind } = definition(key);
  switch (kind) {
    case "money":
      return `${t.rs} ${money(Number(value))}`;
    case "clock":
      return minuteToClock(Number(value));
    case "duration":
      return `${formatDuration(Number(value))} ${t.hoursShort}`;
    case "percent":
      return `${value}%`;
    case "minutes":
      return `${value} ${t.minutesShort}`;
    case "partHour":
      return partHourText(t, Number(value));
    case "choice":
      return t[`option_${value}` as keyof Dictionary] ?? value;
    case "active":
      return value === "0" ? t.stopped : t.running;
    case "section":
      return sectionName(value);
    case "text":
      return value;
  }
}

export const partHourText = (t: Dictionary, minutes: number) =>
  minutes === 1 ? t.partHour_exact : minutes === 60 ? t.partHour_hour : t.partHour_steps.replace("{n}", String(minutes));
