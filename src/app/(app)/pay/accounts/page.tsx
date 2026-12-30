import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHeader, Panel } from "@/components/page";
import { Figures, Money, Notice, UnconfirmedBadge } from "@/components/pay/ui";
import { shortDate } from "@/i18n/format";
import { getI18n } from "@/i18n/server";
import { getAccounts } from "@/server/pay-queries";
import { requirePage } from "@/server/session";
import { nameIn } from "@/services/pay-text";
import { can } from "@/services/permissions";
import { colomboDate } from "@/services/time";
import { OpeningDialog, SettleButton, UndoButton } from "../dialogs";

export default async function AccountsPage({ searchParams }: PageProps<"/pay/accounts">) {
  const user = await requirePage("pay:view");
  const query = await searchParams;
  const [{ t, lang }, data] = await Promise.all([getI18n(), getAccounts(typeof query.section === "string" ? query.section : "")]);
  if (!data) notFound();
  const { section, settlement } = data;
  const isOwner = can(user.role, "pay:manage");
  return (
    <>
      <PageHeader title={`${t.runningAccounts} · ${nameIn(lang, section)}`}>
        {isOwner && (
          <OpeningDialog sectionId={section.id} people={data.people.map(({ id, name }) => ({ id, name }))} today={colomboDate(new Date())} />
        )}
      </PageHeader>
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Panel title={t.runningBalance}>
          <ul className="divide-y">
            {data.people.map((p) => (
              <li key={p.id} className="flex min-h-12 items-center justify-between gap-3">
                <Link href={`/pay/employee/${p.id}`} className="min-w-0 py-2 break-words hover:underline">
                  {p.name}
                </Link>
                <Money cents={p.cents} t={t} sign />
              </li>
            ))}
          </ul>
          <Figures className="mt-2 text-lg" rows={[[t.wholeGroup, <Money key="v" cents={data.group} t={t} sign />, true]]} />
          {data.open > 0 && (
            <p className="mt-2 text-sm font-medium">
              {t.openDays}: {data.open}
            </p>
          )}
        </Panel>
        <div className="grid min-w-0 gap-4">
          <Panel title={t.settle}>
            {!settlement ? (
              <p>
                {t.value_settlement}: <b className="text-destructive">{t.notSet}</b>
              </p>
            ) : (
              <div className="grid gap-3">
                <p className="text-sm text-muted-foreground">{t.settleHelp}</p>
                <p>
                  {t.settleUntil}: <b>{shortDate(settlement.to, lang)}</b> ({t[`option_${data.period as "WEEKLY"}`]})
                </p>
                {!settlement.confirmed && <UnconfirmedBadge t={t} />}
                {settlement.amounts.length === 0 ? (
                  <p>{t.settleNothing}</p>
                ) : (
                  <Figures rows={settlement.amounts.map((a) => [a.name, <Money key="v" cents={a.cents} t={t} sign />] as const)} />
                )}
                {settlement.openDays.length > 0 && (
                  <Notice>
                    <p className="font-medium">{t.settleOpen}:</p>
                    <p className="flex flex-wrap gap-x-3">
                      {settlement.openDays.map((date) => (
                        <Link key={date} href={`/pay/day?section=${section.id}&date=${date}`} className="inline-flex min-h-9 items-center underline">
                          {shortDate(date, lang)}
                        </Link>
                      ))}
                    </p>
                  </Notice>
                )}
                {isOwner && settlement.confirmed && settlement.openDays.length === 0 && settlement.amounts.length > 0 && (
                  <SettleButton sectionId={section.id} to={settlement.to} token={settlement.token} label={shortDate(settlement.to, lang)} />
                )}
              </div>
            )}
          </Panel>
          <Panel title={t.history}>
            {data.openings.length === 0 ? (
              <p className="text-muted-foreground">{t.noEntries}</p>
            ) : (
              <ul className="divide-y">
                {data.openings.map((e) => (
                  <li key={e.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                    <span className="min-w-0">
                      <span className="block font-medium break-words">
                        {t[`entry_${e.kind}`]} · {e.who ?? t.wholeGroup}
                      </span>
                      <span className="block text-sm break-words text-muted-foreground">
                        {e.date} · {e.reason} · {e.byName}
                      </span>
                    </span>
                    <span className="flex items-center gap-3">
                      <Money cents={e.cents} t={t} sign />
                      {isOwner && e.canUndo && <UndoButton id={e.id} label={`${t[`entry_${e.kind}`]} · ${e.who ?? t.wholeGroup}`} />}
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
