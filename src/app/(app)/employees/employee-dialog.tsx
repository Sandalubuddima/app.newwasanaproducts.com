"use client";

import { Pencil, Plus } from "lucide-react";
import { useState } from "react";
import { FormDialog, SelectField, text, TextField } from "@/components/form";
import { ConfirmButton } from "@/components/confirm-button";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/i18n/client";
import type { EmployeeSync } from "@/server/device-jobs";

export type EmployeeRow = {
  id: string;
  employeeNo: string;
  deviceUserId: string;
  name: string;
  nic: string | null;
  phone: string | null;
  job: string | null;
  joinDate: string;
  active: boolean;
  shiftId: string;
  shiftName: string;
  sectionName: string | null;
  sync: EmployeeSync[];
};

type Props = { employee?: EmployeeRow; shifts: { id: string; name: string }[]; today: string; canLink: boolean };

export function EmployeeDialog({ employee, shifts, today, canLink }: Props) {
  const { t } = useI18n();
  return (
    <FormDialog
      title={employee ? t.editEmployee : t.addEmployee}
      trigger={
        employee ? <Button variant="outline" size="sm" aria-label={`${t.edit}: ${employee.name}`} /> : <Button />
      }
      triggerContent={
        employee ? (
          <>
            <Pencil aria-hidden />
            {t.edit}
          </>
        ) : (
          <>
            <Plus aria-hidden />
            {t.addEmployee}
          </>
        )
      }
      method={employee ? "PUT" : "POST"}
      url={employee ? `/api/employees/${employee.id}` : "/api/employees"}
      toBody={(form) => ({
        employeeNo: text(form, "employeeNo"),
        name: text(form, "name"),
        nic: text(form, "nic"),
        phone: text(form, "phone"),
        job: text(form, "job"),
        joinDate: text(form, "joinDate"),
        shiftId: text(form, "shiftId"),
        shiftFrom: text(form, "shiftFrom") || null,
        linkDeviceUserId: text(form, "linkDeviceUserId").trim() || null,
      })}
    >
      <Fields employee={employee} shifts={shifts} today={today} canLink={canLink} />
    </FormDialog>
  );
}

function Fields({ employee, shifts, today, canLink }: Props) {
  const { t } = useI18n();
  const [shiftId, setShiftId] = useState(employee?.shiftId ?? shifts[0]?.id ?? "");
  return (
    <>
      <TextField label={t.name} name="name" defaultValue={employee?.name} required maxLength={120} autoComplete="off" />
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField label={t.employeeNo} name="employeeNo" defaultValue={employee?.employeeNo} required maxLength={30} />
        <TextField label={t.nic} name="nic" defaultValue={employee?.nic ?? ""} maxLength={12} autoComplete="off" />
        <TextField label={t.phone} name="phone" type="tel" defaultValue={employee?.phone ?? ""} maxLength={16} autoComplete="off" />
        <TextField label={t.job} name="job" defaultValue={employee?.job ?? ""} maxLength={80} />
        <TextField label={t.joinDate} name="joinDate" type="date" defaultValue={employee?.joinDate ?? today} required />
        <SelectField label={t.shift} name="shiftId" value={shiftId} onChange={(event) => setShiftId(event.target.value)} required>
          {shifts.map((shift) => (
            <option key={shift.id} value={shift.id}>
              {shift.name}
            </option>
          ))}
        </SelectField>
        {employee && shiftId !== employee.shiftId && (
          <TextField label={t.shiftFrom} name="shiftFrom" type="date" defaultValue={today} max={today} required />
        )}
      </div>
      <p className="text-sm text-muted-foreground">
        {employee ? `${t.deviceUserId}: ${employee.deviceUserId}` : t.deviceUserIdAuto}
      </p>
      {canLink && (
        <details className="rounded-lg border px-3">
          <summary className="flex min-h-11 cursor-pointer items-center font-medium">{t.advanced}</summary>
          <div className="pb-3">
            <TextField
              label={t.linkExisting}
              name="linkDeviceUserId"
              maxLength={32}
              autoComplete="off"
              help={t.linkExistingHelp}
            />
          </div>
        </details>
      )}
    </>
  );
}

export function ActiveButton({ employee }: { employee: EmployeeRow }) {
  const { t } = useI18n();
  const { id, name, active } = employee;
  const label = active ? t.deactivate : t.activate;
  return (
    <ConfirmButton
      trigger={<Button variant="outline" size="sm" aria-label={`${label}: ${name}`} />}
      title={`${label} · ${name}`}
      description={active ? t.deactivateHelp : t.activateHelp}
      confirmLabel={label}
      doneMessage={t.saved}
      destructive={active}
      method="POST"
      url={`/api/employees/${id}/status`}
      body={{ active: !active }}
    >
      {label}
    </ConfirmButton>
  );
}
