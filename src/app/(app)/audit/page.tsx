import { History } from "lucide-react";
import { Message } from "@/components/message";
import { PageHeader } from "@/components/page";
import type { Dictionary } from "@/i18n";
import { dayAndMonth } from "@/i18n/format";
import { getI18n } from "@/i18n/server";
import { PAY_ENTITIES } from "@/server/audit";
import { db } from "@/server/db";
import { requirePage } from "@/server/session";
import { nameIn, showValue, signed } from "@/services/pay-text";
import type { Topic, ValueKey } from "@/services/pay-values";
import { can } from "@/services/permissions";
import { colomboDate, colomboTime } from "@/services/time";

export default async function AuditPage() {
  const user = await requirePage("audit:view");
  const seesPay = can(user.role, "pay:view");
  const [{ t, lang }, entries, sections] = await Promise.all([
    getI18n(),
    db.auditLog.findMany({ where: seesPay ? {} : { entity: { notIn: [...PAY_ENTITIES] } }, orderBy: { at: "desc" }, take: 100 }),
    seesPay ? db.paySection.findMany({ select: { id: true, name: true, nameSi: true } }) : [],
  ]);
  const when = (value: Date) => `${dayAndMonth(colomboDate(value), lang)} ${colomboTime(value)}`;
  /** In/out times before and after an attendance correction. */
  const times = (json: unknown) => {
    const day = json as { firstIn?: string | null; lastOut?: string | null } | null;
    const show = (value?: string | null) => (value ? when(new Date(value)) : "–");
    return `${show(day?.firstIn)} / ${show(day?.lastOut)}`;
  };
  type Setting = { key?: ValueKey; value?: string | null; startDate?: string; topic?: string } | null;
  const setting = (json: unknown) => {
    const { key, value = null } = (json ?? {}) as NonNullable<Setting>;
    const section = (id: string) => nameIn(lang, sections.find((s) => s.id === id) ?? { name: id, nameSi: null });
    return key ? showValue(t, key, value, section) : "–";
  };
  return (
    <>
      <PageHeader title={t.auditLog} />
      {entries.length === 0 ? (
        <Message icon={History} title={t.noAudit} />
      ) : (
        <ol className="divide-y rounded-xl border bg-card">
          {entries.map((entry) => (
            <li key={entry.id} className="grid gap-1 p-4 sm:grid-cols-[1fr_auto] sm:gap-4">
              <div className="min-w-0">
                <p className="break-words">
                  <span className="font-medium">
                    {t[`entity_${entry.entity}` as keyof Dictionary]} · {t[`action_${entry.action}` as keyof Dictionary]}
                  </span>{" "}
                  {entry.label}
                </p>
                {(entry.action === "correct" || entry.action === "uncorrect") && (
                  <p className="text-sm text-muted-foreground tabular-nums">
                    {times(entry.before)} → {times(entry.after)}
                  </p>
                )}
                {entry.entity === "payValue" && (
                  <p className="text-sm break-words text-muted-foreground tabular-nums">
                    {t[`value_${(entry.after as { key: ValueKey }).key}`]}: {setting(entry.before)} → {setting(entry.after)} ({t.startsOn}{" "}
                    {(entry.after as { startDate: string }).startDate})
                  </p>
                )}
                {entry.entity === "payConfirmation" && (
                  <p className="text-sm text-muted-foreground">{t[`topic_${(entry.after as { topic: Topic }).topic}`]}</p>
                )}
                {entry.entity === "payEntry" && entry.action === "create" && (
                  <p className="text-sm text-muted-foreground tabular-nums">
                    {t[`entry_${(entry.after as { kind: "PLUS" }).kind}`]} {signed((entry.after as { cents: number }).cents)}
                  </p>
                )}
                {entry.reason && (
                  <p className="text-sm break-words">
                    {t.reason}: {entry.reason}
                  </p>
                )}
              </div>
              <p className="text-sm text-muted-foreground sm:text-right">
                {when(entry.at)}
                <br className="hidden sm:block" /> <span className="sm:hidden">· </span>
                {entry.actorName}
              </p>
            </li>
          ))}
        </ol>
      )}
    </>
  );
}
