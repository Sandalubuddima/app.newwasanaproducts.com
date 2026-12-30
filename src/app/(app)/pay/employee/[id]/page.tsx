import { CalendarX } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { DateNav } from "@/components/date-nav";
import { Message } from "@/components/message";
import { PageHeader, Panel } from "@/components/page";
import { HowCalculated } from "@/components/pay/how-calculated";
import { PrintButton } from "@/components/pay/print-button";
import { SettingRow } from "@/components/pay/setting-row";
import { DayBadge, Figures, Money } from "@/components/pay/ui";
import { shortDate } from "@/i18n/format";
import { getI18n } from "@/i18n/server";
import { getEmployeePay, getEmployeeSettings, totalPay } from "@/server/pay-queries";
import { requirePage } from "@/server/session";
import { nameIn } from "@/services/pay-text";
import { can } from "@/services/permissions";
import { colomboDate, isMonthString } from "@/services/time";
import { EntryDialog, UndoButton } from "../../dialogs";

export default async function EmployeePayPage({ params, searchParams }: PageProps<"/pay/employee/[id]">) {
  const user = await requirePage("pay:view");
  const [{ id }, query, { t, lang }] = await Promise.all([params, searchParams, getI18n()]);
  const today = colomboDate(new Date());
  const thisMonth = today.slice(0, 7);
  const month = isMonthString(query.month) && query.month <= thisMonth ? query.month : thisMonth;
  const [pay, settings] = await Promise.all([getEmployeePay(id, month), getEmployeeSettings(id)]);
  if (!pay) notFound();
  const { employee, days, totals, running, entries } = pay;
  const isOwner = can(user.role, "pay:manage");
  const amount = (cents: number, sign = false) => <Money cents={cents} t={t} sign={sign} />;
  const subject = `${employee.employeeNo} · ${employee.name}`;

  return (
    <>
      <PageHeader title={employee.name}>
        <PrintButton />
        {isOwner && <EntryDialog employeeId={id} today={today} />}
      </PageHeader>
      <div className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-2">
        <DateNav kind="month" value={month} max={thisMonth} />
        <p className="text-muted-foreground">{employee.employeeNo}</p>
      </div>
      <div className="grid items-start gap-4 lg:grid-cols-3">
        <div className="grid min-w-0 gap-4 lg:order-2">
          <Panel title={t.toPay}>
            <p className="mb-3 text-3xl font-semibold">
              <span className="text-lg text-muted-foreground">{t.rs}</span> {amount(totalPay(totals))}
            </p>
            <Figures
              rows={[
                [t.part_base, amount(totals.base)],
                [t.part_hours, amount(totals.hours)],
                [t.part_piece, amount(totals.piece)],
                [t.part_settled, amount(totals.settled, true)],
                [t.part_other, amount(totals.other, true)],
              ]}
            />
            {days.some((d) => d.status === "DRAFT") && <p className="mt-3 text-sm text-muted-foreground">{t.draftNote}</p>}
          </Panel>
          {running.map((r) => (
            <Panel key={r.name} title={`${t.runningBalance} · ${nameIn(lang, r)}`}>
              <Figures
                rows={[
                  [t.balanceBefore, amount(r.start, true)],
                  [t.balanceAfter, amount(r.end, true), true],
                ]}
              />
              <p className="mt-2 text-sm text-muted-foreground">{t.shareWaits}</p>
            </Panel>
          ))}
          <Panel title={t.basicAndSection} className="print:hidden">
            <div className="divide-y">
              {[settings.basic, settings.section].map((setting) => (
                <SettingRow key={setting.key} setting={setting} label={t[`value_${setting.key}`]} subject={subject} sections={settings.sections} today={today} canEdit={isOwner} />
              ))}
            </div>
          </Panel>
        </div>

        <div className="grid min-w-0 gap-4 lg:col-span-2">
          <Panel title={t.howCalculated}>
            {days.length === 0 ? (
              <Message icon={CalendarX} title={t.nothingThisPeriod} />
            ) : (
              <ul className="divide-y">
                {days.map(({ date, status, section, sectionId, person, day, moved }) => (
                  <li key={date + sectionId} className="grid break-inside-avoid gap-2 py-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="grid min-w-0 justify-items-start gap-1">
                        <Link href={`/pay/day?section=${sectionId}&date=${date}`} className="py-0.5 font-semibold hover:underline">
                          {shortDate(date, lang)} · {nameIn(lang, section)}
                        </Link>
                        <span className="text-sm text-muted-foreground tabular-nums">
                          {person.inAt ? `${person.inAt.slice(11)} – ${person.outAt?.slice(11) ?? "?"}` : t.state_ABSENT}
                          {moved && ` · ${t.movedToday}`}
                        </span>
                        <DayBadge status={status} t={t} />
                      </div>
                      <span className="shrink-0 text-right text-lg font-semibold">
                        {person.pay === null ? t[`state_${person.state}`] : person.state === "ABSENT" ? "–" : amount(person.pay)}
                      </span>
                    </div>
                    <HowCalculated person={person} day={day} t={t} lang={lang} />
                  </li>
                ))}
              </ul>
            )}
          </Panel>
          <Panel title={t.entries}>
            {entries.length === 0 ? (
              <p className="text-muted-foreground">{t.noEntries}</p>
            ) : (
              <ul className="divide-y">
                {entries.map((e) => (
                  <li key={e.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                    <span className="min-w-0">
                      <span className="block font-medium">
                        {t[`entry_${e.kind}`]}
                        {e.account === "RUNNING" && ` (${t.runningBalance})`}
                      </span>
                      <span className="block text-sm break-words text-muted-foreground">
                        {shortDate(e.date, lang)} · {e.reason} · {e.byName}
                        {e.reversal && ` · ${t.undone}`}
                      </span>
                    </span>
                    <span className="flex items-center gap-3">
                      {amount(e.cents, true)}
                      {isOwner && e.canUndo && (
                        <span className="print:hidden">
                          <UndoButton id={e.id} label={t[`entry_${e.kind}`]} />
                        </span>
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </div>
      </div>
    </>
  );
}
