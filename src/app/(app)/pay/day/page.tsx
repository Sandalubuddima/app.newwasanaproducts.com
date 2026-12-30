import { CalendarX, Download, SquarePen } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { DateNav } from "@/components/date-nav";
import { Message } from "@/components/message";
import { PageHeader, Panel } from "@/components/page";
import { DayAction } from "@/components/pay/day-actions";
import { Differences } from "@/components/pay/differences";
import { HowCalculated, PersonNotes } from "@/components/pay/how-calculated";
import { PrintButton } from "@/components/pay/print-button";
import { DayBadge, Figures, Money, Notice, UnconfirmedBadge } from "@/components/pay/ui";
import { buttonVariants } from "@/components/ui/button";
import type { Dictionary } from "@/i18n";
import { number, shortDate } from "@/i18n/format";
import { getI18n } from "@/i18n/server";
import { cn } from "@/lib/utils";
import { getDaySheet } from "@/server/pay-queries";
import { requirePage } from "@/server/session";
import type { PersonDay } from "@/services/pay";
import { nameIn } from "@/services/pay-text";
import { can } from "@/services/permissions";
import { colomboDate, isDateString } from "@/services/time";
import { OpeningDialog } from "../dialogs";

export default async function DaySheetPage({ searchParams }: PageProps<"/pay/day">) {
  const user = await requirePage("pay:view");
  const query = await searchParams;
  const today = colomboDate(new Date());
  const date = isDateString(query.date) && query.date <= today ? query.date : today;
  const [{ t, lang }, sheet] = await Promise.all([getI18n(), getDaySheet(typeof query.section === "string" ? query.section : "", date)]);
  if (!sheet) notFound();
  const { section, day, status, balance } = sheet;
  const isOwner = can(user.role, "pay:manage");
  const name = nameIn(lang, section);
  const group = day?.rules.method === "GROUP";
  const time = (value: string | null) => value?.slice(11) ?? "–";
  const amount = (cents: number | null, sign = false) => <Money cents={cents} t={t} sign={sign} />;
  const stateOf = (p: PersonDay) => (p.state === "PAID" ? null : t[`state_${p.state}`]);

  return (
    <>
      <PageHeader title={`${t.daySheet} · ${name}`}>
        <PrintButton />
        <a href={`/api/pay/export?section=${section.id}&date=${date}`} download className={cn(buttonVariants({ variant: "outline" }))}>
          <Download aria-hidden />
          {t.exportCsv}
        </a>
        {can(user.role, "production:write") && (
          <Link href={`/entry?date=${date}&section=${section.id}`} className={cn(buttonVariants({ variant: "outline" }))}>
            <SquarePen aria-hidden />
            {t.dailyEntry}
          </Link>
        )}
      </PageHeader>
      <div className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-2">
        <div className="print:hidden">
          <DateNav kind="date" value={date} max={today} />
        </div>
        <p className="font-medium">
          {shortDate(date, lang)} <span className="hidden print:inline">{date}</span>
        </p>
        <DayBadge status={status} t={t} />
        {sheet.unconfirmed.length > 0 && status !== "LOCKED" && <UnconfirmedBadge t={t} />}
      </div>
      <Differences rows={sheet.difference ? [sheet.difference] : []} canAnswer={isOwner} />

      {!day || (day.empty && status === "DRAFT") ? (
        <Message icon={CalendarX} title={day ? t.nothingThisDay : t.noSectionsOn} />
      ) : (
        <>
          {(day.missing.length > 0 || day.problems.length > 0) && (
            <Notice className="mb-4">
              {day.problems.map((p) => (
                <p key={p}>{t[`problem_${p}`]}</p>
              ))}
              {day.missing.length > 0 && (
                <>
                  <p className="font-medium">{t.missingValues}:</p>
                  <ul className="list-disc pl-5">
                    {day.missing.map((m) => (
                      <li key={m.key + m.name}>
                        {t[`value_${m.key}`]}
                        {m.name && `: ${nameIn(lang, { name: m.name, nameSi: m.nameSi })}`}
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </Notice>
          )}

          {/* Table for wide screens and paper, cards for phones. On a phone the totals come first. */}
          <div className="grid gap-4">
          <div className="hidden overflow-x-auto rounded-xl border bg-card md:block print:block print:rounded-none print:border-black">
            <table className="w-full text-left print:text-sm">
              <thead className="border-b bg-muted text-sm">
                <tr className="*:px-3 *:py-2.5 *:font-medium">
                  <th scope="col">{t.worker}</th>
                  <th scope="col">{t.in}</th>
                  <th scope="col">{t.out}</th>
                  {(group ? [t.basic, t.earnedBasic, t.share, t.runningBalance] : [t.part_base, t.part_hours, t.part_piece, t.total]).map((label) => (
                    <th key={label} scope="col" className="text-right">
                      {label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y">
                {day.people.map((p) => (
                  <tr key={p.employeeId} className="align-top tabular-nums *:px-3 *:py-2">
                    <td>
                      <Link href={`/pay/employee/${p.employeeId}?month=${date.slice(0, 7)}`} className="font-medium hover:underline">
                        {p.name}
                      </Link>
                      <span className="block text-sm text-muted-foreground">
                        {p.employeeNo}
                        {stateOf(p) && ` · ${stateOf(p)}`}
                      </span>
                      <div className="text-sm">
                        <PersonNotes person={p} t={t} />
                      </div>
                    </td>
                    <td>{time(p.inAt)}</td>
                    <td>{time(p.outAt)}</td>
                    {group ? (
                      <>
                        <td className="text-right">{amount(p.basic)}</td>
                        <td className="text-right">{p.state === "ABSENT" ? "–" : amountOf(p, p.base, t)}</td>
                        <td className="text-right">{p.share === null ? "–" : amount(p.share, true)}</td>
                        <td className="text-right">{amount(balance.people[p.employeeId] ?? 0, true)}</td>
                      </>
                    ) : (
                      <>
                        <td className="text-right">{amountOf(p, p.base, t)}</td>
                        <td className="text-right">{amountOf(p, p.hours, t)}</td>
                        <td className="text-right">{amountOf(p, p.piece, t)}</td>
                        <td className="text-right font-semibold">{amountOf(p, p.pay, t)}</td>
                      </>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <ul className="grid gap-3 md:hidden print:hidden">
            {day.people.map((p) => (
              <li key={p.employeeId} className="grid gap-2 rounded-xl border bg-card p-4">
                <div className="flex items-start justify-between gap-3">
                  <Link href={`/pay/employee/${p.employeeId}?month=${date.slice(0, 7)}`} className="min-w-0 hover:underline">
                    <span className="block font-semibold break-words">{p.name}</span>
                    <span className="block text-sm text-muted-foreground tabular-nums">
                      {p.employeeNo} · {p.inAt ? `${time(p.inAt)} – ${time(p.outAt)}` : t.state_ABSENT}
                    </span>
                  </Link>
                  <span className="shrink-0 text-lg font-semibold">{p.state === "ABSENT" ? "–" : amountOf(p, p.pay, t)}</span>
                </div>
                <HowCalculated person={p} day={day} t={t} lang={lang} />
                {group && <Figures className="border-t pt-2 text-sm" rows={[[t.runningBalance, amount(balance.people[p.employeeId] ?? 0, true)]]} />}
              </li>
            ))}
          </ul>

          <div className="grid min-w-0 items-start gap-4 max-md:order-first md:grid-cols-2 print:order-none print:grid-cols-2">
            {day.lines.length > 0 && (
              <Panel title={t.production}>
                <div className="overflow-x-auto">
                  <table className="w-full text-right tabular-nums">
                    <thead className="text-sm text-muted-foreground">
                      <tr className="*:pb-2 *:pl-2 *:font-medium">
                        <th scope="col" className="!pl-0 text-left">{t.item}</th>
                        <th scope="col">{t.quantity}</th>
                        <th scope="col">{t.rate}</th>
                        <th scope="col">{t.value}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {day.lines.map((l) => (
                        <tr key={l.itemId} className="*:py-2 *:pl-2">
                          <th scope="row" className="!pl-0 text-left font-medium">{nameIn(lang, l)}</th>
                          <td>{l.quantity === null ? "–" : `${number(l.quantity / 100)}${l.unit ? ` ${l.unit}` : ""}`}</td>
                          <td>{amount(l.rate)}</td>
                          <td>{l.quantity === null ? "–" : amount(l.value)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Panel>
            )}
            {group && (
              <Panel title={name}>
                <Figures
                  className="text-lg"
                  rows={[
                    [t.totalValue, amount(day.value)],
                    [t.targetPay, amount(day.target)],
                    [t.plusMinus, amount(day.difference, true), true],
                    [t.balanceBefore, amount(balance.before, true)],
                    balance.other !== 0 && [t.otherEntries, amount(balance.other, true)],
                    [t.balanceAfter, amount(balance.after, true), true],
                  ]}
                />
                {balance.open > 0 && (
                  <p className="mt-2 text-sm font-medium">
                    {t.openDays}: {balance.open}
                  </p>
                )}
                {isOwner && (
                  <div className="mt-4 print:hidden">
                    <OpeningDialog sectionId={section.id} people={day.people.map((p) => ({ id: p.employeeId, name: `${p.employeeNo} · ${p.name}` }))} today={today} />
                  </div>
                )}
              </Panel>
            )}
          </div>
          </div>
          {sheet.accepted && <p className="mt-3 text-sm">{t.acceptedNote}</p>}

          <div className="mt-4 flex flex-wrap items-center gap-3">
            {isOwner && (
              <div className="flex flex-wrap gap-2 print:hidden">
                <DayAction action="APPROVE" sectionId={section.id} name={name} dates={status === "DRAFT" && day.ready ? [date] : []} />
                <DayAction action="LOCK" sectionId={section.id} name={name} dates={status === "APPROVED" && !sheet.difference && sheet.unconfirmed.length === 0 ? [date] : []} />
                <DayAction action="REOPEN" sectionId={section.id} name={name} dates={status === "APPROVED" && !sheet.accepted ? [date] : []} />
              </div>
            )}
            <p className="text-sm text-muted-foreground">
              {[sheet.approvedBy && `${t.approvedBy}: ${sheet.approvedBy}`, sheet.lockedBy && `${t.lockedBy}: ${sheet.lockedBy}`].filter(Boolean).join(" · ")}
            </p>
          </div>
          {sheet.unconfirmed.length > 0 && status !== "LOCKED" && (
            <Notice className="mt-4 print:hidden">
              <p className="font-medium">{t.toConfirm}:</p>
              <ul className="list-disc pl-5">
                {sheet.unconfirmed.map((topic) => (
                  <li key={topic}>{t[`topic_${topic}` as keyof Dictionary]}</li>
                ))}
              </ul>
              {isOwner && (
                <Link href="/pay-settings" className="mt-1 inline-flex min-h-11 items-center font-medium text-primary underline">
                  {t.paySettings}
                </Link>
              )}
            </Notice>
          )}
        </>
      )}
    </>
  );
}

/** A figure of a person whose day may not be calculated yet. */
function amountOf(person: PersonDay, cents: number | null, t: Dictionary) {
  if (person.pay === null) return <span className="text-sm text-muted-foreground">{person.state === "PAID" ? t.notSet : t[`state_${person.state}`]}</span>;
  return <Money cents={cents} t={t} />;
}
