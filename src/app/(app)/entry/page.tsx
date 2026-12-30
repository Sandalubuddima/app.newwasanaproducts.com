import { CalendarX, CircleCheck, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { DateNav } from "@/components/date-nav";
import { Message } from "@/components/message";
import { PageHeader, Panel } from "@/components/page";
import { DayAction } from "@/components/pay/day-actions";
import { DayBadge, Notice } from "@/components/pay/ui";
import { StatusBadge } from "@/components/status-badge";
import { buttonVariants } from "@/components/ui/button";
import { shortDate } from "@/i18n/format";
import { getI18n } from "@/i18n/server";
import { cn } from "@/lib/utils";
import { getEntryDay } from "@/server/pay-queries";
import { requirePage } from "@/server/session";
import { nameIn } from "@/services/pay-text";
import { can } from "@/services/permissions";
import { colomboDate, isDateString } from "@/services/time";
import { DecisionDialog, MoveDialog } from "./dialogs";
import { ProductionForm } from "./production-form";

export default async function EntryPage({ searchParams }: PageProps<"/entry">) {
  const user = await requirePage("production:write");
  const query = await searchParams;
  const today = colomboDate(new Date());
  const date = isDateString(query.date) && query.date <= today ? query.date : today;
  const [{ t, lang }, { sections, noSection }] = await Promise.all([getI18n(), getEntryDay(date)]);
  const isOwner = can(user.role, "pay:manage");
  const section = sections.find((s) => s.id === query.section) ?? sections[0];
  const options = sections.map(({ id, name, nameSi }) => ({ id, name, nameSi }));

  return (
    <>
      <PageHeader title={t.dailyEntry} />
      <div className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-2">
        <DateNav kind="date" value={date} max={today} />
        <p className="font-medium">{shortDate(date, lang)}</p>
      </div>
      {!section ? (
        <Message icon={CalendarX} title={t.noSectionsOn} />
      ) : (
        <>
          <nav className="mb-4 grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
            {sections.map((s) => (
              <Link
                key={s.id}
                href={`/entry?date=${date}&section=${s.id}`}
                aria-current={s.id === section.id ? "page" : undefined}
                className={cn(
                  "flex min-h-13 min-w-0 items-center justify-between gap-2 rounded-xl border bg-card px-4 font-medium outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
                  s.id === section.id && "border-primary bg-primary text-primary-foreground",
                )}
              >
                <span className="min-w-0 break-words">{nameIn(lang, s)}</span>
                {s.status !== "DRAFT" ? (
                  <CircleCheck aria-label={t[`day_${s.status}`]} className="size-5 shrink-0" />
                ) : s.people.some((p) => p.state === "DECIDE") ? (
                  <TriangleAlert aria-label={t.state_DECIDE} className="size-5 shrink-0" />
                ) : null}
              </Link>
            ))}
          </nav>
          <Section section={section} />
        </>
      )}
      {noSection.length > 0 && (
        <Panel title={`${t.noSection} (${noSection.length})`} className="mt-4">
          <p className="mb-2 text-sm text-muted-foreground">{t.noSectionHelp}</p>
          <ul className="divide-y">
            {noSection.map((e) => (
              <li key={e.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span className="min-w-0 break-words">{e.name}</span>
                {options.length > 0 && <MoveDialog employeeId={e.id} name={e.name} date={date} current={null} moved={false} sections={options} />}
              </li>
            ))}
          </ul>
        </Panel>
      )}
    </>
  );

  function Section({ section }: { section: (typeof sections)[number] }) {
    const { method, status, people } = section;
    const name = nameIn(lang, section);
    const produces = method === "GROUP" || method === "PIECE";
    const closed = status !== "DRAFT";
    const canChange = !closed || isOwner;
    const decide = people.filter((p) => p.state === "DECIDE").length;
    const waiting = people.filter((p) => p.state === "WAITING").length;
    const time = (value: string | null) => value?.slice(11) ?? "–";
    return (
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <div className="grid min-w-0 gap-4">
          {closed && (
            <Notice>
              <DayBadge status={status} t={t} />
              <p className="mt-2">{isOwner ? t.closedForOwner : t.closedForYou}</p>
            </Notice>
          )}
          {produces && (
            <Panel title={t.production}>
              {section.items.length === 0 ? (
                <p className="text-muted-foreground">{t.noItems}</p>
              ) : method === "PIECE" && people.length === 0 ? (
                <p className="text-muted-foreground">{t.noPeopleInSection}</p>
              ) : (
                <ProductionForm key={`${section.id}|${date}|${section.version}|${status}`} section={section} date={date} needsReason={closed} disabled={!canChange} />
              )}
            </Panel>
          )}
        </div>

        <div className="grid min-w-0 gap-4">
          <Panel title={`${t.employees} (${people.length})`}>
            {people.length === 0 ? (
              <p className="text-muted-foreground">{t.noPeopleInSection}</p>
            ) : (
              <ul className="divide-y">
                {people.map((p) => (
                  <li key={p.id} className="grid gap-2 py-3">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <span className="min-w-0">
                        <span className="block font-medium break-words">{p.name}</span>
                        <span className="block text-sm text-muted-foreground tabular-nums">
                          {p.employeeNo}
                          {p.inAt && ` · ${time(p.inAt)} – ${p.outAt ? time(p.outAt) : "?"}`}
                        </span>
                      </span>
                      <StatusBadge status={p.attendance} t={t} />
                    </div>
                    {p.issues.length > 0 && (
                      <p className="text-sm font-medium">
                        {p.issues.map((i) => (i.minutes ? `${t[`issue_${i.kind}`]}: ${i.minutes} ${t.minutesShort}` : t[`issue_${i.kind}`])).join(" · ")}
                      </p>
                    )}
                    {p.decision && (
                      <p className="text-sm break-words">
                        {t.decision}: <b>{t[`decision_${p.decision.kind}`]}</b> – {p.decision.reason}
                      </p>
                    )}
                    {p.moved && <p className="text-sm text-muted-foreground">{t.movedToday}</p>}
                    {canChange && p.state === "DECIDE" && (
                      <div className="flex flex-wrap gap-2">
                        <DecisionDialog person={p} date={date} canSetAmount={isOwner} urgent />
                        {p.issues.some((i) => i.kind === "missingOut") && (
                          <Link href={`/attendance?date=${date}&status=missing`} className={cn(buttonVariants({ variant: "outline" }))}>
                            {t.correctAttendance}
                          </Link>
                        )}
                      </div>
                    )}
                    {canChange && (
                      <details>
                        <summary aria-label={`${t.change}: ${p.name}`} className="inline-flex min-h-11 cursor-pointer items-center text-primary">
                          {t.change}
                        </summary>
                        <div className="flex flex-wrap gap-2 pb-1">
                          {method !== "PIECE" && p.state !== "DECIDE" && (p.attendance === "PRESENT" || p.attendance === "MISSING_OUT") && (
                            <DecisionDialog person={p} date={date} canSetAmount={isOwner} urgent={false} />
                          )}
                          <MoveDialog employeeId={p.id} name={p.name} date={date} current={section.id} moved={p.moved} sections={options} />
                        </div>
                      </details>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          {!closed && !section.empty && (
            <Panel title={t.approve}>
              {section.ready ? (
                <p className="mb-3 text-sm text-muted-foreground">{t.approveHelp}</p>
              ) : (
                <ul className="grid list-disc gap-1 pl-5">
                  {section.problems.map((p) => (
                    <li key={p}>{t[`problem_${p}`]}</li>
                  ))}
                  {decide > 0 && <li>{`${t.needsDecisions}: ${decide}`}</li>}
                  {waiting > 0 && <li>{`${t.stillWorking}: ${waiting}`}</li>}
                  {section.settingsMissing && <li>{t.settingsMissing}</li>}
                </ul>
              )}
              {section.ready && <DayAction action="APPROVE" sectionId={section.id} dates={[date]} name={name} />}
            </Panel>
          )}
        </div>
      </div>
    );
  }
}
