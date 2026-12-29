import { CalendarX, Download, SearchX } from "lucide-react";
import Link from "next/link";
import { AttendanceList, TotalsBar } from "@/components/attendance-list";
import { DateNav } from "@/components/date-nav";
import { Message } from "@/components/message";
import { PageHeader } from "@/components/page";
import { RecalculateButton } from "@/components/recalculate-button";
import { buttonVariants } from "@/components/ui/button";
import { shortDate } from "@/i18n/format";
import { getI18n } from "@/i18n/server";
import { cn } from "@/lib/utils";
import { getAttendanceDay, sumAttendance, type AttendanceRow } from "@/server/queries";
import { requirePage } from "@/server/session";
import { can } from "@/services/permissions";
import { colomboDate, isDateString } from "@/services/time";
import { AttendanceTabs } from "./tabs";

const FILTERS: Record<string, (row: AttendanceRow) => boolean> = {
  all: () => true,
  in: (r) => r.status === "IN",
  late: (r) => r.lateMinutes > 0,
  absent: (r) => r.status === "ABSENT",
  missing: (r) => r.status === "MISSING_OUT",
};

export default async function AttendanceDayPage({ searchParams }: PageProps<"/attendance">) {
  const user = await requirePage();
  const query = await searchParams;
  const { t, lang } = await getI18n();
  const today = colomboDate(new Date());
  const date = isDateString(query.date) && query.date <= today ? query.date : today;
  const filter = typeof query.status === "string" && Object.hasOwn(FILTERS, query.status) ? query.status : "all";
  const rows = await getAttendanceDay(date);
  const shown = rows.filter(FILTERS[filter]);
  const labels: Record<string, string> = { all: t.all, in: t.inNow, late: t.late, absent: t.absent, missing: t.missingOut };
  const canCorrect = can(user.role, "attendance:write");

  return (
    <>
      <PageHeader title={t.attendance}>
        {canCorrect && <RecalculateButton from={date} to={date} />}
        <a href={`/api/attendance/export?date=${date}`} download className={buttonVariants()}>
          <Download aria-hidden />
          {t.exportCsv}
        </a>
      </PageHeader>
      <AttendanceTabs active="day" t={t} />
      <div className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-2">
        <DateNav kind="date" value={date} max={today} />
        <p className="font-medium">{shortDate(date, lang)}</p>
      </div>
      {rows.length === 0 ? (
        <Message icon={CalendarX} title={t.noEmployees} />
      ) : (
        <>
          <TotalsBar totals={sumAttendance(rows)} t={t} />
          <nav className="mb-4 flex flex-wrap gap-2 print:hidden">
            {Object.entries(FILTERS).map(([key, test]) => (
              <Link
                key={key}
                href={`/attendance?date=${date}&status=${key}`}
                aria-current={key === filter ? "true" : undefined}
                className={cn(
                  "flex min-h-11 items-center gap-2 rounded-full border bg-card px-4 text-sm font-medium",
                  key === filter && "border-primary bg-primary text-primary-foreground",
                )}
              >
                {labels[key]}
                <span className="tabular-nums opacity-80">{rows.filter(test).length}</span>
              </Link>
            ))}
          </nav>
          {shown.length === 0 ? (
            <Message icon={SearchX} title={t.noResults} />
          ) : (
            <AttendanceList rows={shown} by="employee" canCorrect={canCorrect} t={t} lang={lang} />
          )}
        </>
      )}
    </>
  );
}
