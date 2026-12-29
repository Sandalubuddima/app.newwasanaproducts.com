"use client";

import Link from "next/link";
import { useI18n } from "@/i18n/client";
import { shortDate, weekdayName } from "@/i18n/format";
import type { Dashboard } from "@/server/queries";
import { weekday } from "@/services/time";

const HEIGHT = 168;
const SERIES = [
  { key: "absent", color: "var(--chart-3)", ink: "#fff" },
  { key: "late", color: "var(--chart-2)", ink: "#141a2e" },
  { key: "onTime", color: "var(--chart-1)", ink: "#fff" },
] as const;

/** Stacked columns of people per day. Each column opens that day. */
export function WeekChart({ days }: { days: Dashboard["days"] }) {
  const { t, lang } = useI18n();
  const max = Math.max(1, ...days.map((d) => d.onTime + d.late + d.absent));
  return (
    <figure>
      <figcaption className="mb-4 flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground">
        {[...SERIES].reverse().map(({ key, color }) => (
          <span key={key} className="inline-flex items-center gap-1.5">
            <span aria-hidden className="size-3 rounded-sm" style={{ background: color }} />
            {t[key]}
          </span>
        ))}
      </figcaption>
      <ul className="grid grid-cols-7 border-b">
        {days.map((day, index) => {
          const segments = SERIES.filter(({ key }) => day[key] > 0);
          const title = shortDate(day.date, lang);
          return (
            <li key={day.date} className="group relative">
              <Link
                href={`/attendance?date=${day.date}`}
                aria-label={`${title}: ${t.onTime} ${day.onTime}, ${t.late} ${day.late}, ${t.absent} ${day.absent}`}
                className="flex flex-col items-center justify-end gap-0.5 rounded-t-lg outline-none hover:bg-muted focus-visible:bg-muted"
                style={{ height: HEIGHT + 8 }}
              >
                {segments.map(({ key, color, ink }, i) => {
                  const height = (day[key] / max) * HEIGHT;
                  return (
                    <span
                      key={key}
                      className={`grid w-6 place-items-center text-xs leading-none font-semibold tabular-nums ${i === 0 ? "rounded-t" : ""}`}
                      style={{ height, background: color, color: ink }}
                    >
                      {height >= 14 ? day[key] : null}
                    </span>
                  );
                })}
              </Link>
              <div
                aria-hidden
                className={`pointer-events-none absolute bottom-full z-10 mb-1 hidden w-max rounded-lg border bg-popover px-3 py-2 text-sm shadow-md group-focus-within:block group-hover:block ${
                  index < 2 ? "left-0" : index > 4 ? "right-0" : "left-1/2 -translate-x-1/2"
                }`}
              >
                <p className="font-medium">{title}</p>
                {[...SERIES].reverse().map(({ key, color }) => (
                  <p key={key} className="flex items-center gap-1.5">
                    <span className="size-2.5 rounded-sm" style={{ background: color }} />
                    <span className="grow text-muted-foreground">{t[key]}</span>
                    <span className="pl-3 font-medium tabular-nums">{day[key]}</span>
                  </p>
                ))}
              </div>
            </li>
          );
        })}
      </ul>
      <div aria-hidden className="grid grid-cols-7 pt-2 text-center text-xs text-muted-foreground">
        {days.map((day) => (
          <span key={day.date} className="min-w-0 truncate">
            {weekdayName(weekday(day.date), lang)}
            <br />
            {Number(day.date.slice(8))}
          </span>
        ))}
      </div>
    </figure>
  );
}
