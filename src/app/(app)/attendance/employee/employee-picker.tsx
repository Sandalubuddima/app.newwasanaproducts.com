"use client";

import { useRouter } from "next/navigation";
import { selectClass } from "@/components/form";
import { useI18n } from "@/i18n/client";
import { cn } from "@/lib/utils";

type Option = { id: string; employeeNo: string; name: string; active: boolean };

export function EmployeePicker({ employees, value, month }: { employees: Option[]; value: string; month: string }) {
  const { t } = useI18n();
  const router = useRouter();
  return (
    <select
      aria-label={t.chooseEmployee}
      value={value}
      onChange={(event) => router.push(`/attendance/employee/${event.target.value}?month=${month}`)}
      className={cn(selectClass, "sm:w-80")}
    >
      {!value && <option value="">{t.chooseEmployee}</option>}
      {employees.map((e) => (
        <option key={e.id} value={e.id}>
          {e.employeeNo} · {e.name}
          {e.active ? "" : ` (${t.inactive})`}
        </option>
      ))}
    </select>
  );
}
