"use client";

import { Pencil, Plus } from "lucide-react";
import { useState } from "react";
import { CheckField, FormDialog, SelectField, text, TextField } from "@/components/form";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/i18n/client";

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
};

type Props = { employee?: EmployeeRow; shifts: { id: string; name: string }[]; today: string };

export function EmployeeDialog({ employee, shifts, today }: Props) {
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
        deviceUserId: text(form, "deviceUserId"),
        name: text(form, "name"),
        nic: text(form, "nic"),
        phone: text(form, "phone"),
        job: text(form, "job"),
        joinDate: text(form, "joinDate"),
        active: employee ? form.has("active") : true,
        shiftId: text(form, "shiftId"),
        shiftFrom: text(form, "shiftFrom") || null,
      })}
    >
      <Fields employee={employee} shifts={shifts} today={today} />
    </FormDialog>
  );
}

function Fields({ employee, shifts, today }: Props) {
  const { t } = useI18n();
  const [shiftId, setShiftId] = useState(employee?.shiftId ?? shifts[0]?.id ?? "");
  return (
    <>
      <TextField label={t.name} name="name" defaultValue={employee?.name} required maxLength={120} autoComplete="off" />
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField label={t.employeeNo} name="employeeNo" defaultValue={employee?.employeeNo} required maxLength={30} />
        <TextField
          label={t.deviceUserId}
          name="deviceUserId"
          defaultValue={employee?.deviceUserId}
          required
          maxLength={30}
          help={t.deviceUserIdHelp}
        />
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
      {employee && <CheckField label={t.active} name="active" defaultChecked={employee.active} />}
    </>
  );
}
