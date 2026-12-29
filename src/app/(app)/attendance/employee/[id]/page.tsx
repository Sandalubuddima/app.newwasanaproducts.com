import { CalendarX, Download } from "lucide-react";
import { notFound } from "next/navigation";
import { AttendanceList, TotalsBar } from "@/components/attendance-list";
import { DateNav } from "@/components/date-nav";
import { Message } from "@/components/message";
import { PageHeader } from "@/components/page";
import { RecalculateButton } from "@/components/recalculate-button";
import { buttonVariants } from "@/components/ui/button";
import { getI18n } from "@/i18n/server";
import { getAttendanceMonth, getEmployeeOptions, sumAttendance } from "@/server/queries";
import { requirePage } from "@/server/session";
import { can } from "@/services/permissions";
import { colomboDate, isMonthString, monthRange } from "@/services/time";
import { AttendanceTabs } from "../../tabs";
import { EmployeePicker } from "../employee-picker";

export default async function EmployeeMonthPage({ params, searchParams }: PageProps<"/attendance/employee/[id]">) {
  const user = await requirePage();
  const [{ id }, query, { t, lang }, employees] = await Promise.all([params, searchParams, getI18n(), getEmployeeOptions()]);
  if (!employees.some((e) => e.id === id)) notFound();
  const thisMonth = colomboDate(new Date()).slice(0, 7);
  const month = isMonthString(query.month) && query.month <= thisMonth ? query.month : thisMonth;
  const rows = await getAttendanceMonth(id, month);
  const canCorrect = can(user.role, "attendance:write");

  return (
    <>
      <PageHeader title={t.attendance}>
        {canCorrect && <RecalculateButton {...monthRange(month)} employeeId={id} />}
        <a href={`/api/attendance/export?employeeId=${id}&month=${month}`} download className={buttonVariants()}>
          <Download aria-hidden />
          {t.exportCsv}
        </a>
      </PageHeader>
      <AttendanceTabs active="employee" t={t} />
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <EmployeePicker employees={employees} value={id} month={month} />
        <DateNav kind="month" value={month} max={thisMonth} />
      </div>
      {rows.length === 0 ? (
        <Message icon={CalendarX} title={t.noDaysInMonth} />
      ) : (
        <>
          <TotalsBar totals={sumAttendance(rows)} t={t} />
          <AttendanceList rows={rows} by="date" canCorrect={canCorrect} t={t} lang={lang} />
        </>
      )}
    </>
  );
}
