"use client";

import { Check, Lock, Undo2 } from "lucide-react";
import { ConfirmButton } from "@/components/confirm-button";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/i18n/client";
import { shortDate } from "@/i18n/format";

type Action = "APPROVE" | "LOCK" | "REOPEN";
const LOOK = {
  APPROVE: { Icon: Check, one: "approve", many: "approveDays", help: "approveHelp" },
  LOCK: { Icon: Lock, one: "lockDay", many: "lockDays", help: "lockHelp" },
  REOPEN: { Icon: Undo2, one: "reopen", many: "reopen", help: "reasonHelp" },
} as const;

/** Approve, lock or reopen one or more days of a section. */
export function DayAction({ action, sectionId, dates, name }: { action: Action; sectionId: string; dates: string[]; name: string }) {
  const { t, lang } = useI18n();
  const { Icon, one, many, help } = LOOK[action];
  if (dates.length === 0) return null;
  const label = dates.length > 1 ? `${t[many]} (${dates.length})` : t[one];
  return (
    <ConfirmButton
      trigger={<Button size="lg" variant={action === "REOPEN" ? "outline" : "default"} className="h-auto min-h-12 whitespace-normal" />}
      title={`${label} · ${name}`}
      description={`${dates.map((d) => shortDate(d, lang)).join(", ")}. ${t[help]}`}
      confirmLabel={t[one]}
      doneMessage={t.saved}
      destructive={false}
      needsReason={action === "REOPEN"}
      method="POST"
      url="/api/pay/days"
      body={{ action, sectionId, dates }}
    >
      <Icon aria-hidden />
      {label}
    </ConfirmButton>
  );
}
