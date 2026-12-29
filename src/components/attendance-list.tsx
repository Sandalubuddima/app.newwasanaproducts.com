import Link from "next/link";
import type { ReactNode } from "react";
import { CorrectionDialog } from "@/components/correction-dialog";
import { StatusBadge } from "@/components/status-badge";
import type { Dictionary, Lang } from "@/i18n";
import { dayAndMonth, shortDate } from "@/i18n/format";
import type { AttendanceRow, Totals } from "@/server/queries";
import { colomboDate, colomboTime, formatDuration } from "@/services/time";

type Props = {
  rows: AttendanceRow[];
  /** What each row is about: a person (one day) or a date (one person's month). */
  by: "employee" | "date";
  canCorrect: boolean;
  t: Dictionary;
  lang: Lang;
};

const dash = <span className="text-muted-foreground">–</span>;

export function AttendanceList({ rows, by, canCorrect, t, lang }: Props) {
  const clock = (value: Date | null, date: string): ReactNode => {
    if (!value) return dash;
    const day = colomboDate(value);
    return (
      <>
        {colomboTime(value)}
        {day !== date && <span className="ml-1 text-xs text-muted-foreground">{dayAndMonth(day, lang)}</span>}
      </>
    );
  };
  const minutes = (value: number) => (value ? `${value} ${t.minutesShort}` : dash);
  const duration = (value: number) => (value ? formatDuration(value) : dash);
  const subject = (row: AttendanceRow) =>
    by === "date" ? (
      <span className="font-medium">{shortDate(row.date, lang)}</span>
    ) : (
      <Link href={`/attendance/employee/${row.employeeId}?month=${row.date.slice(0, 7)}`} className="block py-1 hover:underline">
        <span className="block font-medium">{row.employeeName}</span>
        <span className="block text-sm text-muted-foreground">
          {row.employeeNo} · {row.shiftName}
        </span>
      </Link>
    );
  const status = (row: AttendanceRow) => (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <StatusBadge status={row.status} t={t} />
      {row.dayType === "HOLIDAY" && <span className="text-sm text-muted-foreground">{t.holiday}</span>}
      {row.dayType === "OFF" && row.status !== "OFF" && <span className="text-sm text-muted-foreground">{t.dayOff}</span>}
    </span>
  );
  const note = (row: AttendanceRow) =>
    row.corrected && (
      <span className="block text-sm text-muted-foreground">
        {t.corrected}: {row.correctionReason}
      </span>
    );

  return (
    <>
      <div className="hidden overflow-x-auto rounded-xl border bg-card xl:block">
        <table className="w-full text-left">
          <thead className="border-b bg-muted text-sm">
            <tr className="*:px-3 *:py-3 *:font-medium">
              <th scope="col">{by === "date" ? t.date : t.name}</th>
              <th scope="col">{t.status}</th>
              <th scope="col">{t.in}</th>
              <th scope="col">{t.out}</th>
              <th scope="col">{t.worked}</th>
              <th scope="col">{t.late}</th>
              <th scope="col">{t.earlyLeave}</th>
              <th scope="col">{t.ot}</th>
              {canCorrect && <th scope="col" className="w-0" />}
            </tr>
          </thead>
          <tbody className="divide-y">
            {rows.map((row) => (
              <tr key={row.employeeId + row.date} className="tabular-nums *:px-3 *:py-1.5">
                <td>{subject(row)}</td>
                <td>
                  {status(row)}
                  {note(row)}
                </td>
                <td>{clock(row.firstIn, row.date)}</td>
                <td>{clock(row.lastOut, row.date)}</td>
                <td>{duration(row.workedMinutes)}</td>
                <td>{minutes(row.lateMinutes)}</td>
                <td>{minutes(row.earlyLeaveMinutes)}</td>
                <td>{duration(row.otMinutes)}</td>
                {canCorrect && (
                  <td>
                    <CorrectionDialog row={row} />
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <ul className="grid gap-3 md:grid-cols-2 xl:hidden">
        {rows.map((row) => (
          <li key={row.employeeId + row.date} className="grid content-start gap-3 rounded-xl border bg-card p-4">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">{subject(row)}</div>
              {status(row)}
            </div>
            {row.firstIn && (
              <dl className="grid grid-cols-3 gap-x-2 gap-y-2 tabular-nums">
                <Fact label={t.in}>{clock(row.firstIn, row.date)}</Fact>
                <Fact label={t.out}>{clock(row.lastOut, row.date)}</Fact>
                <Fact label={t.worked}>{duration(row.workedMinutes)}</Fact>
                {row.lateMinutes > 0 && <Fact label={t.late}>{minutes(row.lateMinutes)}</Fact>}
                {row.earlyLeaveMinutes > 0 && <Fact label={t.earlyLeave}>{minutes(row.earlyLeaveMinutes)}</Fact>}
                {row.otMinutes > 0 && <Fact label={t.ot}>{duration(row.otMinutes)}</Fact>}
              </dl>
            )}
            {note(row)}
            {canCorrect && (
              <div className="justify-self-start">
                <CorrectionDialog row={row} />
              </div>
            )}
          </li>
        ))}
      </ul>
    </>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="font-medium">{children}</dd>
    </div>
  );
}

export function TotalsBar({ totals, t }: { totals: Totals; t: Dictionary }) {
  const items: [string, ReactNode][] = [
    [t.present, totals.present],
    [t.late, totals.late],
    [t.absent, totals.absent],
    [t.missingOut, totals.missingOut],
    [t.workedHours, formatDuration(totals.workedMinutes)],
    [t.otHours, formatDuration(totals.otMinutes)],
  ];
  return (
    <dl className="mb-4 grid grid-cols-3 gap-x-3 gap-y-4 rounded-xl border bg-card p-4 md:grid-cols-6">
      {items.map(([label, value]) => (
        <div key={label} className="flex min-w-0 flex-col-reverse justify-end">
          <dt className="text-sm text-muted-foreground">{label}</dt>
          <dd className="text-2xl font-semibold">{value}</dd>
        </div>
      ))}
    </dl>
  );
}
