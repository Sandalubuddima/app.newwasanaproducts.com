"use client";

import { CalendarDays, SearchX, WalletCards } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Message } from "@/components/message";
import { buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useI18n } from "@/i18n/client";
import { cn } from "@/lib/utils";
import { ActiveButton, EmployeeDialog, type EmployeeRow } from "./employee-dialog";
import { SyncStatus } from "./sync-status";

type Props = { employees: EmployeeRow[]; shifts: { id: string; name: string }[]; today: string; canEdit: boolean; canLink: boolean; canSeePay: boolean };

export function EmployeeList({ employees, shifts, today, canEdit, canLink, canSeePay }: Props) {
  const { t } = useI18n();
  const [search, setSearch] = useState("");
  const needle = search.trim().toLowerCase();
  const shown = employees.filter((e) =>
    [e.name, e.employeeNo, e.deviceUserId, e.job ?? ""].some((value) => value.toLowerCase().includes(needle)),
  );
  return (
    <>
      <Input
        type="search"
        aria-label={t.search}
        placeholder={t.search}
        value={search}
        onChange={(event) => setSearch(event.target.value)}
        className="mb-4 sm:max-w-sm"
      />
      {shown.length === 0 && <Message icon={SearchX} title={t.noResults} />}
      <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {shown.map((e) => (
          <li key={e.id} className={cn("grid content-start gap-3 rounded-xl border bg-card p-4", !e.active && "bg-muted")}>
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <h2 className="font-semibold break-words">{e.name}</h2>
                <p className="text-sm text-muted-foreground">{[e.employeeNo, e.job].filter(Boolean).join(" · ")}</p>
              </div>
              {!e.active && <span className="shrink-0 rounded-full border bg-card px-2.5 py-1 text-sm">{t.inactive}</span>}
            </div>
            <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
              {[
                [t.section, e.sectionName ?? t.noSection],
                [t.shift, e.shiftName],
                [t.deviceUserId, e.deviceUserId],
                [t.phone, e.phone],
                [t.nic, e.nic],
                [t.joinDate, e.joinDate],
              ].map(([label, value]) =>
                value ? (
                  <div key={label} className="contents">
                    <dt className="text-muted-foreground">{label}</dt>
                    <dd className="min-w-0 break-words">{value}</dd>
                  </div>
                ) : null,
              )}
            </dl>
            <SyncStatus employee={e} canEdit={canEdit} />
            <div className="mt-auto flex flex-wrap gap-2">
              <Link href={`/attendance/employee/${e.id}`} className={buttonVariants({ variant: "secondary", size: "sm" })}>
                <CalendarDays aria-hidden />
                {t.viewAttendance}
              </Link>
              {canSeePay && (
                <Link href={`/pay/employee/${e.id}`} className={buttonVariants({ variant: "secondary", size: "sm" })}>
                  <WalletCards aria-hidden />
                  {t.viewPay}
                </Link>
              )}
              {canEdit && <EmployeeDialog employee={e} shifts={shifts} today={today} canLink={canLink} />}
              {canEdit && <ActiveButton employee={e} />}
            </div>
          </li>
        ))}
      </ul>
    </>
  );
}
