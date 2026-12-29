"use client";

import { CircleAlert, CircleCheck, CircleDashed, Clock, Fingerprint, LoaderCircle, type LucideIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import type { Dictionary } from "@/i18n";
import { useI18n } from "@/i18n/client";
import { en } from "@/i18n/en";
import { si } from "@/i18n/si";
import { sendJson } from "@/lib/request";
import { cn } from "@/lib/utils";
import type { EmployeeSync } from "@/server/device-jobs";
import type { EmployeeRow } from "./employee-dialog";

const GOOD = "bg-secondary text-secondary-foreground";
const QUIET = "bg-muted text-muted-foreground";
const LOOK: Record<NonNullable<EmployeeSync["state"]> | "NONE", [LucideIcon, string]> = {
  NONE: [CircleDashed, QUIET],
  WAITING: [Clock, "bg-accent text-accent-foreground"],
  SENDING: [LoaderCircle, "bg-primary text-primary-foreground"],
  ON_DEVICE: [CircleCheck, GOOD],
  REMOVED: [CircleCheck, QUIET],
  FAILED: [CircleAlert, "bg-[#fde8e6] text-[#8f1b12]"],
};

function Badge({ icon: Icon, color, children }: { icon: LucideIcon; color: string; children: string }) {
  return (
    <span className={cn("inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-sm font-medium", color)}>
      <Icon aria-hidden className="size-4 shrink-0" />
      {children}
    </span>
  );
}

const reason = (code: string, t: Dictionary) => t[`jobError_${code}` as keyof Dictionary] ?? t.jobError_other;

function MachineSync({ sync, isMain, showName }: { sync: EmployeeSync; isMain: boolean; showName: boolean }) {
  const { t } = useI18n();
  const { state, errorCode, errorMessage, fingerprint } = sync;
  const [Icon, color] = LOOK[state ?? "NONE"];
  const title = [showName && sync.deviceName, !isMain && `${t.removing} (${sync.deviceUserId})`].filter(Boolean).join(" · ");
  return (
    <div className="grid gap-2">
      {title && <p className="text-sm font-medium">{title}</p>}
      <div className="flex flex-wrap gap-2">
        <Badge icon={Icon} color={color}>
          {t[`sync_${state ?? "NONE"}`]}
        </Badge>
        {state === "ON_DEVICE" && (
          <Badge icon={Fingerprint} color={fingerprint ? GOOD : fingerprint === false ? "bg-accent text-accent-foreground" : QUIET}>
            {fingerprint ? t.fingerprintAdded : fingerprint === false ? t.fingerprintMissing : t.fingerprintUnknown}
          </Badge>
        )}
      </div>
      {errorCode && (state === "FAILED" || state === "WAITING") && (
        <p className={cn("text-sm break-words", state === "FAILED" && "text-destructive")}>
          {state === "WAITING" && `${t.willRetry}. `}
          {reason(errorCode, t)}
          {errorMessage && <span className="block text-muted-foreground">{errorMessage}</span>}
        </p>
      )}
      {state === "ON_DEVICE" && !fingerprint && (
        // Always both languages: whoever stands at the machine may not be the one who chose the language.
        <div className="grid gap-1 rounded-lg border px-3 py-2 text-sm">
          <p lang="si">{si.fingerprintSteps.replace("{id}", sync.deviceUserId)}</p>
          <p lang="en">{en.fingerprintSteps.replace("{id}", sync.deviceUserId)}</p>
        </div>
      )}
    </div>
  );
}

/** Where this employee stands on each machine, with the one button that helps. */
export function SyncStatus({ employee, canEdit }: { employee: EmployeeRow; canEdit: boolean }) {
  const { t } = useI18n();
  const router = useRouter();
  const [pending, setPending] = useState(false);
  // Someone who left before this machine existed was never on it.
  const shown = employee.sync.filter((s) => s.state !== null || employee.active);
  if (shown.length === 0) return null;

  const action = shown.some((s) => s.state === "FAILED")
    ? t.retrySync
    : shown.some((s) => s.state === null)
      ? t.sendToMachine
      : shown.some((s) => s.state === "ON_DEVICE" && !s.fingerprint)
        ? t.checkAgain
        : null;

  async function send() {
    setPending(true);
    const result = await sendJson(t, "POST", `/api/employees/${employee.id}/sync`);
    setPending(false);
    if (!result.ok) return void toast.error(result.message);
    toast.success(t.queued);
    router.refresh();
  }

  return (
    <div className="grid justify-items-start gap-3 border-t pt-3" aria-live="polite">
      {shown.map((s) => (
        <MachineSync
          key={`${s.deviceId} ${s.deviceUserId}`}
          sync={s}
          isMain={s.deviceUserId === employee.deviceUserId}
          showName={new Set(shown.map((x) => x.deviceId)).size > 1}
        />
      ))}
      {canEdit && action && (
        <Button size="sm" variant="outline" onClick={() => void send()} disabled={pending} aria-label={`${action}: ${employee.name}`}>
          {action}
        </Button>
      )}
    </div>
  );
}
