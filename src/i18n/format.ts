import type { Lang } from ".";
import { weekday, type DateString } from "@/services/time";

// Written out so the server and every browser produce identical text.
const WEEKDAYS: Record<Lang, string[]> = {
  en: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"],
  si: ["ඉරිදා", "සඳුදා", "අඟහ.", "බදාදා", "බ්‍රහස්.", "සිකු.", "සෙන."],
};
const MONTHS: Record<Lang, string[]> = {
  en: ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"],
  si: ["ජන.", "පෙබ.", "මාර්තු", "අප්‍රේල්", "මැයි", "ජූනි", "ජූලි", "අගෝ.", "සැප්.", "ඔක්.", "නොවැ.", "දෙසැ."],
};

export const weekdayName = (day: number, lang: Lang) => WEEKDAYS[lang][day];

/** "Mon 28 Dec" */
export function shortDate(date: DateString, lang: Lang): string {
  return `${weekdayName(weekday(date), lang)} ${dayAndMonth(date, lang)}`;
}

/** "28 Dec" */
export function dayAndMonth(date: DateString, lang: Lang): string {
  const [, month, day] = date.split("-").map(Number);
  const name = MONTHS[lang][month - 1];
  return lang === "si" ? `${name} ${day}` : `${day} ${name}`;
}

export function number(value: number): string {
  return value.toLocaleString("en-US", { maximumFractionDigits: 2 });
}
