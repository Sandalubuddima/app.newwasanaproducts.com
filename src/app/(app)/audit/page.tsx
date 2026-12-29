import { History } from "lucide-react";
import { Message } from "@/components/message";
import { PageHeader } from "@/components/page";
import type { Dictionary } from "@/i18n";
import { dayAndMonth } from "@/i18n/format";
import { getI18n } from "@/i18n/server";
import { db } from "@/server/db";
import { requirePage } from "@/server/session";
import { colomboDate, colomboTime } from "@/services/time";

export default async function AuditPage() {
  await requirePage("audit:view");
  const [{ t, lang }, entries] = await Promise.all([
    getI18n(),
    db.auditLog.findMany({ orderBy: { at: "desc" }, take: 100 }),
  ]);
  const when = (value: Date) => `${dayAndMonth(colomboDate(value), lang)} ${colomboTime(value)}`;
  /** In/out times before and after an attendance correction. */
  const times = (json: unknown) => {
    const day = json as { firstIn?: string | null; lastOut?: string | null } | null;
    const show = (value?: string | null) => (value ? when(new Date(value)) : "–");
    return `${show(day?.firstIn)} / ${show(day?.lastOut)}`;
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
