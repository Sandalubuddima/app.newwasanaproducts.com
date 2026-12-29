import { CircleAlert, CircleCheck, CircleDashed, CircleDot, CircleX, Coffee, type LucideIcon } from "lucide-react";
import type { AttendanceStatus } from "@/generated/prisma/enums";
import type { Dictionary } from "@/i18n";
import { cn } from "@/lib/utils";

const LOOK: Record<AttendanceStatus, [LucideIcon, string]> = {
  IN: [CircleDot, "bg-primary text-primary-foreground"],
  PRESENT: [CircleCheck, "bg-secondary text-secondary-foreground"],
  ABSENT: [CircleX, "bg-[#fde8e6] text-[#8f1b12]"],
  MISSING_OUT: [CircleAlert, "bg-accent text-accent-foreground"],
  PENDING: [CircleDashed, "bg-muted text-muted-foreground"],
  OFF: [Coffee, "bg-muted text-muted-foreground"],
};

export function StatusBadge({ status, t }: { status: AttendanceStatus | null; t: Dictionary }) {
  if (!status) return <span className="text-muted-foreground">–</span>;
  const [Icon, color] = LOOK[status];
  return (
    <span className={cn("inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-sm font-medium whitespace-nowrap", color)}>
      <Icon aria-hidden className="size-4 shrink-0" />
      {t[`status_${status}`]}
    </span>
  );
}
