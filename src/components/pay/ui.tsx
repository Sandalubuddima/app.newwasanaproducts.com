import { CircleCheck, CircleDashed, Lock, TriangleAlert, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import type { Dictionary } from "@/i18n";
import { cn } from "@/lib/utils";
import { money, signed } from "@/services/pay-text";

type DayStatus = "DRAFT" | "APPROVED" | "LOCKED";
const LOOK: Record<DayStatus, [LucideIcon, string]> = {
  DRAFT: [CircleDashed, "bg-muted text-muted-foreground"],
  APPROVED: [CircleCheck, "bg-secondary text-secondary-foreground"],
  LOCKED: [Lock, "bg-primary text-primary-foreground"],
};

export function DayBadge({ status, t }: { status: DayStatus; t: Dictionary }) {
  const [Icon, color] = LOOK[status];
  return (
    <span className={cn("inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-sm font-medium", color)}>
      <Icon aria-hidden className="size-4 shrink-0" />
      {t[`day_${status}`]}
    </span>
  );
}

export function UnconfirmedBadge({ t }: { t: Dictionary }) {
  return (
    <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-accent px-2.5 py-1 text-sm font-medium text-accent-foreground">
      <TriangleAlert aria-hidden className="size-4 shrink-0" />
      {t.unconfirmed}
    </span>
  );
}

export function Notice({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cn("flex items-start gap-3 rounded-xl border border-accent bg-accent/20 px-4 py-3", className)}>
      <TriangleAlert aria-hidden className="mt-0.5 size-5 shrink-0" />
      <div className="min-w-0 flex-1 break-words">{children}</div>
    </div>
  );
}

/** An amount, or "Not set" when it could not be calculated. */
export function Money({ cents, t, sign = false }: { cents: number | null; t: Dictionary; sign?: boolean }) {
  if (cents === null) return <span className="text-muted-foreground">{t.notSet}</span>;
  return <span className={cn("tabular-nums", sign && cents < 0 && "text-destructive")}>{sign ? signed(cents) : money(cents)}</span>;
}

/** Label on the left, figure on the right. */
export function Figures({ rows, className }: { rows: (readonly [label: string, value: ReactNode, strong?: boolean] | false)[]; className?: string }) {
  return (
    <dl className={cn("grid gap-1.5", className)}>
      {rows.map(
        (row) =>
          row && (
            <div key={row[0]} className={cn("flex items-baseline justify-between gap-3", row[2] && "border-t pt-1.5 font-semibold")}>
              <dt className={cn("min-w-0", !row[2] && "text-muted-foreground")}>{row[0]}</dt>
              <dd className="shrink-0 text-right">{row[1]}</dd>
            </div>
          ),
      )}
    </dl>
  );
}
