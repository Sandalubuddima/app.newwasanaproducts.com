import { CalendarX, ChevronRight, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { DateNav } from "@/components/date-nav";
import { Message } from "@/components/message";
import { PageHeader, Panel } from "@/components/page";
import { DayAction } from "@/components/pay/day-actions";
import { Differences } from "@/components/pay/differences";
import { DayBadge, Figures, Money, UnconfirmedBadge } from "@/components/pay/ui";
import { buttonVariants } from "@/components/ui/button";
import { shortDate } from "@/i18n/format";
import { getI18n } from "@/i18n/server";
import { cn } from "@/lib/utils";
import { getSummary, totalPay } from "@/server/pay-queries";
import { requirePage } from "@/server/session";
import { periodRange, type PeriodKind } from "@/services/pay-period";
import { money, nameIn, signed } from "@/services/pay-text";
import { can } from "@/services/permissions";
import { colomboDate, isDateString, isMonthString } from "@/services/time";

const VIEWS = ["day", "week", "month"] as const;

export default async function PayPage({ searchParams }: PageProps<"/pay">) {
  const user = await requirePage("pay:view");
  const query = await searchParams;
  const today = colomboDate(new Date());
  const view: PeriodKind = VIEWS.find((v) => v === query.view) ?? "day";
  const picked =
    view === "month" && isMonthString(query.month) ? (query.month === today.slice(0, 7) ? today : `${query.month}-01`)
    : isDateString(query.date) ? query.date
    : today;
  const date = picked <= today ? picked : today;
  const range = periodRange(view, date);
  const [{ t, lang }, { sections, people, differences }] = await Promise.all([getI18n(), getSummary(range, today)]);
  const isOwner = can(user.role, "pay:manage");
  const labels = { day: t.viewDay, week: t.viewWeek, month: t.viewMonth };
  const draft = sections.some((s) => s.days.some((d) => d.status === "DRAFT"));

  return (
    <>
      <PageHeader title={t.pay}>
        {isOwner && (
          <Link href="/pay-settings" className={cn(buttonVariants({ variant: "outline" }), "bg-card")}>
            {t.paySettings}
          </Link>
        )}
      </PageHeader>
      <Differences rows={differences} canAnswer={isOwner} />
      <nav className="mb-4 grid grid-cols-3 gap-1 rounded-xl border bg-card p-1 sm:w-fit">
        {VIEWS.map((v) => (
          <Link
            key={v}
            href={`/pay?view=${v}&date=${date}`}
            aria-current={v === view ? "page" : undefined}
            className={cn("flex min-h-11 items-center justify-center rounded-lg px-5 font-medium", v === view && "bg-primary text-primary-foreground")}
          >
            {labels[v]}
          </Link>
        ))}
      </nav>
      <div className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-2">
        {view === "month" ? (
          <DateNav kind="month" value={date.slice(0, 7)} max={today.slice(0, 7)} />
        ) : (
          <DateNav kind="date" value={date} max={today} days={view === "week" ? 7 : 1} />
        )}
        <p className="font-medium">{view === "day" ? shortDate(date, lang) : `${shortDate(range.from, lang)} – ${shortDate(range.to, lang)}`}</p>
      </div>
      {draft && <p className="mb-4 text-sm text-muted-foreground">{t.draftNote}</p>}

      {sections.length === 0 && <Message icon={CalendarX} title={t.noSectionsOn} />}
      <div className="grid items-start gap-4 lg:grid-cols-2">
        {sections.map((s) => {
          const name = nameIn(lang, s);
          const group = s.method === "GROUP";
          const pick = (test: (day: (typeof s.days)[number]) => boolean) => s.days.filter(test).map((d) => d.date);
          return (
            <Panel key={s.id} title={name} action={s.method && <span className="text-sm text-muted-foreground">{t[`option_${s.method}`]}</span>}>
              {s.days.length === 0 ? (
                <p className="text-muted-foreground">{t.nothingThisPeriod}</p>
              ) : (
                <div className="grid gap-4">
                  <Figures
                    rows={[
                      [t.presentDays, s.sum.present],
                      s.sum.base > 0 && [t.part_base, <Money key="v" cents={s.sum.base} t={t} />],
                      s.sum.hours > 0 && [t.part_hours, <Money key="v" cents={s.sum.hours} t={t} />],
                      s.sum.piece > 0 && [t.part_piece, <Money key="v" cents={s.sum.piece} t={t} />],
                      [t.total, <Money key="v" cents={s.sum.base + s.sum.hours + s.sum.piece} t={t} />, true],
                      group && [t.totalValue, <Money key="v" cents={s.sum.value} t={t} />],
                      group && [t.share, <Money key="v" cents={s.sum.difference} t={t} sign />],
                      s.balance !== null && [t.runningBalance, <Money key="v" cents={s.balance} t={t} sign />],
                    ]}
                  />
                  <ul className="divide-y rounded-lg border">
                    {s.days.map((d) => (
                      <li key={d.date}>
                        <Link href={`/pay/day?section=${s.id}&date=${d.date}`} className="flex min-h-13 items-center gap-2 px-3 py-2 outline-none hover:bg-muted focus-visible:bg-muted">
                          <span className="grid min-w-0 flex-1 gap-1">
                            <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                              <span className="font-medium">{shortDate(d.date, lang)}</span>
                              <DayBadge status={d.status} t={t} />
                              {d.unconfirmed && <UnconfirmedBadge t={t} />}
                            </span>
                            <span className="text-sm text-muted-foreground tabular-nums">
                              {money(d.pay)}
                              {d.difference !== null && ` · ${t.share} ${signed(d.difference)}`}
                            </span>
                            {(d.decide > 0 || d.missing || d.problems || d.waiting > 0 || d.warnings > 0) && (
                              <span className="flex flex-wrap items-center gap-x-2 text-sm font-medium">
                                <TriangleAlert aria-hidden className="size-4 shrink-0" />
                                {[
                                  d.decide > 0 && `${t.state_DECIDE} (${d.decide})`,
                                  d.missing && t.notSet,
                                  d.problems && t.production,
                                  d.waiting > 0 && `${t.state_WAITING} (${d.waiting})`,
                                  d.warnings > 0 && `${t.warnings} (${d.warnings})`,
                                ].filter(Boolean).join(" · ")}
                              </span>
                            )}
                          </span>
                          <ChevronRight aria-hidden className="size-5 shrink-0 text-muted-foreground" />
                        </Link>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              <div className="mt-4 flex flex-wrap gap-2">
                {isOwner && (
                  <>
                    <DayAction action="APPROVE" sectionId={s.id} name={name} dates={pick((d) => d.status === "DRAFT" && d.ready)} />
                    <DayAction action="LOCK" sectionId={s.id} name={name} dates={pick((d) => d.lockable)} />
                  </>
                )}
                {group && (
                  <Link href={`/pay/accounts?section=${s.id}`} className={cn(buttonVariants({ variant: "outline", size: "lg" }), "h-auto min-h-12 whitespace-normal")}>
                    {t.runningAccounts}
                  </Link>
                )}
              </div>
            </Panel>
          );
        })}
      </div>

      {people.length > 0 && (
        <Panel title={t.employees} className="mt-4">
          <p className="mb-2 text-sm text-muted-foreground">{t.shareWaits}</p>
          <ul className="divide-y lg:columns-2 lg:gap-8">
            {people.map((p) => (
              <li key={p.id} className="break-inside-avoid">
                <Link href={`/pay/employee/${p.id}?month=${date.slice(0, 7)}`} className="flex min-h-13 items-center justify-between gap-3 py-2 outline-none hover:underline focus-visible:bg-muted">
                  <span className="min-w-0">
                    <span className="block font-medium break-words">{p.name}</span>
                    <span className="block text-sm text-muted-foreground tabular-nums">
                      {p.employeeNo}
                      {p.totals.share !== 0 && ` · ${t.share} ${signed(p.totals.share)}`}
                    </span>
                  </span>
                  <span className="shrink-0 font-semibold tabular-nums">{money(totalPay(p.totals))}</span>
                </Link>
              </li>
            ))}
          </ul>
        </Panel>
      )}
    </>
  );
}
