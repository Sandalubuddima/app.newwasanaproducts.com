import { CalendarHeart, Clock } from "lucide-react";
import { DeleteButton } from "@/components/delete-button";
import { Message } from "@/components/message";
import { PageHeader, Panel } from "@/components/page";
import { shortDate, weekdayName } from "@/i18n/format";
import { getI18n } from "@/i18n/server";
import { db } from "@/server/db";
import { requirePage } from "@/server/session";
import { can } from "@/services/permissions";
import { colomboDate, fromDbDate, minuteToClock } from "@/services/time";
import { HolidayDialog, ShiftDialog } from "./dialogs";

export default async function ShiftsPage() {
  const user = await requirePage();
  const [{ t, lang }, shifts, holidays] = await Promise.all([
    getI18n(),
    db.shift.findMany({
      orderBy: { startMinute: "asc" },
      select: {
        id: true, name: true, startMinute: true, endMinute: true, breakMinutes: true, graceMinutes: true, workingDays: true,
        _count: { select: { employees: { where: { active: true } } } },
      },
    }),
    db.holiday.findMany({ orderBy: { date: "desc" }, take: 100 }),
  ]);
  const canEdit = can(user.role, "shifts:write");
  const today = colomboDate(new Date());

  return (
    <>
      <PageHeader title={t.shiftsHolidays}>{canEdit && <ShiftDialog />}</PageHeader>
      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title={t.shifts}>
          {shifts.length === 0 ? (
            <Message icon={Clock} title={t.noShifts} />
          ) : (
            <ul className="divide-y">
              {shifts.map(({ _count, ...shift }) => (
                <li key={shift.id} className="flex flex-col items-start justify-between gap-3 py-4 first:pt-0 last:pb-0 sm:flex-row">
                  <div className="min-w-0">
                    <h3 className="font-medium break-words">{shift.name}</h3>
                    <p className="text-xl font-semibold tabular-nums">
                      {minuteToClock(shift.startMinute)} – {minuteToClock(shift.endMinute)}
                      {shift.endMinute < shift.startMinute && (
                        <span className="ml-1.5 text-sm font-normal text-muted-foreground">{t.nextDay}</span>
                      )}
                    </p>
                    <p className="text-sm text-muted-foreground">
                      {t.breakMinutes}: {shift.breakMinutes} · {t.graceMinutes}: {shift.graceMinutes}
                    </p>
                    <p className="text-sm text-muted-foreground">
                      {[1, 2, 3, 4, 5, 6, 0].filter((d) => shift.workingDays.includes(d)).map((d) => weekdayName(d, lang)).join(", ")}
                    </p>
                    <p className="text-sm text-muted-foreground">
                      {t.people}: {_count.employees}
                    </p>
                  </div>
                  {canEdit && <ShiftDialog shift={shift} />}
                </li>
              ))}
            </ul>
          )}
        </Panel>
        <Panel title={t.holidays} action={canEdit && <HolidayDialog today={today} />}>
          {holidays.length === 0 ? (
            <Message icon={CalendarHeart} title={t.noHolidays} />
          ) : (
            <ul className="divide-y">
              {holidays.map((holiday) => {
                const date = fromDbDate(holiday.date);
                return (
                  <li key={holiday.id} className="flex items-center justify-between gap-3 py-2">
                    <span className="min-w-0">
                      <span className="block font-medium break-words">{holiday.name}</span>
                      <span className="block text-sm text-muted-foreground">
                        {shortDate(date, lang)} {date.slice(0, 4)}
                      </span>
                    </span>
                    {canEdit && <DeleteButton url={`/api/holidays/${holiday.id}`} label={`${date} ${holiday.name}`} />}
                  </li>
                );
              })}
            </ul>
          )}
        </Panel>
      </div>
    </>
  );
}
