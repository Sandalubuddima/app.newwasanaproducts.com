"use client";

import { Check, X } from "lucide-react";
import Link from "next/link";
import { ConfirmButton } from "@/components/confirm-button";
import { PersonChange } from "@/components/pay/change-dialog";
import { DayBadge, Notice } from "@/components/pay/ui";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/i18n/client";
import { shortDate } from "@/i18n/format";
import type { DifferenceRow } from "@/server/pay-queries";
import { nameIn } from "@/services/pay-text";

/** Differences found on approved or locked days, for the owner to accept or reject. */
export function Differences({ rows, canAnswer }: { rows: DifferenceRow[]; canAnswer: boolean }) {
  const { t, lang } = useI18n();
  if (rows.length === 0) return null;
  return (
    <Notice className="mb-4 print:hidden">
      <h2 className="font-semibold">
        {t.differences} ({rows.length})
      </h2>
      <p className="mb-3 text-sm">{t.differenceHelp}</p>
      <ul className="grid gap-3">
        {rows.map((row) => {
          const label = `${nameIn(lang, row)} · ${shortDate(row.date, lang)}`;
          const answer = (accept: boolean) => ({ sectionId: row.sectionId, date: row.date, accept, token: row.token });
          return (
            <li key={row.token} className="grid gap-2 rounded-lg border bg-card p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Link href={`/pay/day?section=${row.sectionId}&date=${row.date}`} className="py-1 font-medium underline-offset-2 hover:underline">
                  {label}
                </Link>
                <DayBadge status={row.status} t={t} />
              </div>
              {row.blocked ? (
                <p className="text-sm">{t.differenceBlocked}</p>
              ) : (
                <ul className="grid gap-1.5 text-sm">
                  {row.people.map((p) => (
                    <PersonChange key={p.employeeId} person={p} />
                  ))}
                </ul>
              )}
              {canAnswer && (
                <div className="flex flex-wrap gap-2">
                  {!row.blocked && (
                    <ConfirmButton
                      trigger={<Button />}
                      title={`${t.accept} · ${label}`}
                      description={t.differenceHelp}
                      confirmLabel={t.accept}
                      doneMessage={t.answered}
                      destructive={false}
                      needsReason
                      method="POST"
                      url="/api/pay/differences"
                      body={answer(true)}
                    >
                      <Check aria-hidden />
                      {t.accept}
                    </ConfirmButton>
                  )}
                  <ConfirmButton
                    trigger={<Button variant="outline" />}
                    title={`${t.reject} · ${label}`}
                    description={t.differenceHelp}
                    confirmLabel={t.reject}
                    doneMessage={t.answered}
                    needsReason
                    method="POST"
                    url="/api/pay/differences"
                    body={answer(false)}
                  >
                    <X aria-hidden />
                    {t.reject}
                  </ConfirmButton>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </Notice>
  );
}
