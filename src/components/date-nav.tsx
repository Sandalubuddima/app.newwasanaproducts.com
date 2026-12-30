"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useTransition } from "react";
import { buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useI18n } from "@/i18n/client";
import { cn } from "@/lib/utils";
import { addDays, addMonths, isDateString, isMonthString } from "@/services/time";

/** Previous / pick / next, kept in the URL so it can be shared and reloaded. */
export function DateNav({ kind, value, max, days = 1 }: { kind: "date" | "month"; value: string; max?: string; /** How far the arrows go, e.g. 7 for a week */ days?: number }) {
  const { t } = useI18n();
  const router = useRouter();
  const path = usePathname();
  const params = useSearchParams();
  const [pending, startTransition] = useTransition();

  const step = kind === "date" ? addDays : (month: string, count: number) => addMonths(month, Math.sign(count));
  const valid = kind === "date" ? isDateString : isMonthString;
  const link = (next: string) => {
    const query = new URLSearchParams(params);
    query.set(kind, next);
    return `${path}?${query}`;
  };
  const arrow = cn(buttonVariants({ variant: "outline", size: "icon" }), "bg-card");
  const next = step(value, days);
  const canGoNext = !max || next <= max || (days > 1 && value < max);

  return (
    <div className={cn("flex items-center gap-2", pending && "opacity-60")}>
      <Link href={link(step(value, -days))} aria-label={t.previous} className={arrow}>
        <ChevronLeft aria-hidden />
      </Link>
      <Input
        // The key resets the box when the arrows change the date.
        key={value}
        type={kind}
        aria-label={kind === "date" ? t.date : t.month}
        defaultValue={value}
        max={max}
        className="w-44"
        onChange={(event) => {
          const picked = event.target.value;
          if (valid(picked) && picked >= "2000" && (!max || picked <= max)) {
            startTransition(() => router.push(link(picked)));
          }
        }}
      />
      {canGoNext ? (
        <Link href={link(max && next > max ? max : next)} aria-label={t.next} className={arrow}>
          <ChevronRight aria-hidden />
        </Link>
      ) : (
        <span aria-hidden className={cn(arrow, "opacity-40")}>
          <ChevronRight />
        </span>
      )}
    </div>
  );
}
