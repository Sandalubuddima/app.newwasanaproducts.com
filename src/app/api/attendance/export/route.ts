import { dictionaryFor } from "@/i18n";
import { route } from "@/server/api";
import { ApiError } from "@/server/api-error";
import { db } from "@/server/db";
import { getAttendanceDay, getAttendanceMonth, type AttendanceRow } from "@/server/queries";
import { toCsv } from "@/services/csv";
import { colomboDate, isDateString, isMonthString, toLocalDateTime } from "@/services/time";

export const GET = route("export", null, async ({ request }) => {
  const query = new URL(request.url).searchParams;
  const date = query.get("date");
  const employeeId = query.get("employeeId");
  const month = query.get("month");

  let rows: AttendanceRow[];
  let name: string;
  if (isDateString(date) && date <= colomboDate(new Date())) {
    rows = await getAttendanceDay(date);
    name = date;
  } else if (employeeId && isMonthString(month)) {
    const employee = await db.employee.findUnique({ where: { id: employeeId }, select: { employeeNo: true } });
    if (!employee) throw new ApiError("notFound");
    rows = await getAttendanceMonth(employeeId, month);
    name = `${employee.employeeNo.replace(/[^\w-]/g, "_")}-${month}`;
  } else {
    throw new ApiError("invalid", ["date"]);
  }

  const { t } = dictionaryFor(/(?:^|; )lang=(\w+)/.exec(request.headers.get("cookie") ?? "")?.[1]);
  const time = (value: Date | null) => (value ? toLocalDateTime(value).replace("T", " ") : "");
  const hours = (minutes: number) => Number((minutes / 60).toFixed(2));
  const csv = toCsv([
    [
      t.date, t.employeeNo, t.name, t.shift, t.status, t.in, t.out, t.workedHours,
      t.lateMinutes, t.earlyLeaveMinutes, t.otHours, t.corrected, t.reason,
    ],
    ...rows.map((r) => [
      r.date, r.employeeNo, r.employeeName, r.shiftName,
      r.status ? t[`status_${r.status}`] : "",
      time(r.firstIn), time(r.lastOut), hours(r.workedMinutes),
      r.lateMinutes, r.earlyLeaveMinutes, hours(r.otMinutes),
      r.corrected ? t.yes : "", r.correctionReason,
    ]),
  ]);
  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="attendance-${name}.csv"`,
      "Cache-Control": "no-store",
    },
  });
});
