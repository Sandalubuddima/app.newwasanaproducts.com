"use client";

import { Pencil, Plus } from "lucide-react";
import { CheckField, FormDialog, text, TextField } from "@/components/form";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/i18n/client";
import { weekdayName } from "@/i18n/format";
import { minuteToClock } from "@/services/time";

export type ShiftRow = {
  id: string;
  name: string;
  startMinute: number;
  endMinute: number;
  breakMinutes: number;
  graceMinutes: number;
  workingDays: number[];
};

const WEEK = [1, 2, 3, 4, 5, 6, 0];

export function ShiftDialog({ shift }: { shift?: ShiftRow }) {
  const { t, lang } = useI18n();
  const workingDays = shift?.workingDays ?? [1, 2, 3, 4, 5, 6];
  return (
    <FormDialog
      title={shift ? t.editShift : t.addShift}
      description={shift && t.shiftEditHelp}
      trigger={shift ? <Button variant="outline" size="sm" aria-label={`${t.edit}: ${shift.name}`} /> : <Button />}
      triggerContent={
        shift ? (
          <>
            <Pencil aria-hidden />
            {t.edit}
          </>
        ) : (
          <>
            <Plus aria-hidden />
            {t.addShift}
          </>
        )
      }
      method={shift ? "PUT" : "POST"}
      url={shift ? `/api/shifts/${shift.id}` : "/api/shifts"}
      toBody={(form) => ({
        name: text(form, "name"),
        startMinute: text(form, "startMinute"),
        endMinute: text(form, "endMinute"),
        breakMinutes: Number(text(form, "breakMinutes")),
        graceMinutes: Number(text(form, "graceMinutes")),
        workingDays: form.getAll("workingDays").map(Number),
      })}
    >
      <TextField label={t.name} name="name" defaultValue={shift?.name} required maxLength={60} />
      <div className="grid grid-cols-2 gap-4">
        <TextField label={t.start} name="startMinute" type="time" required defaultValue={minuteToClock(shift?.startMinute ?? 480)} />
        <TextField label={t.end} name="endMinute" type="time" required defaultValue={minuteToClock(shift?.endMinute ?? 1020)} />
        <TextField label={t.breakMinutes} name="breakMinutes" type="number" inputMode="numeric" min={0} max={480} required defaultValue={shift?.breakMinutes ?? 60} />
        <TextField label={t.graceMinutes} name="graceMinutes" type="number" inputMode="numeric" min={0} max={240} required defaultValue={shift?.graceMinutes ?? 10} />
      </div>
      <fieldset>
        <legend className="mb-1.5 text-sm font-medium">{t.workingDays}</legend>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {WEEK.map((day) => (
            <CheckField key={day} label={weekdayName(day, lang)} name="workingDays" value={day} defaultChecked={workingDays.includes(day)} />
          ))}
        </div>
      </fieldset>
    </FormDialog>
  );
}

export function HolidayDialog({ today }: { today: string }) {
  const { t } = useI18n();
  return (
    <FormDialog
      title={t.addHoliday}
      trigger={<Button variant="outline" />}
      triggerContent={
        <>
          <Plus aria-hidden />
          {t.addHoliday}
        </>
      }
      method="POST"
      url="/api/holidays"
      toBody={(form) => ({ date: text(form, "date"), name: text(form, "name") })}
    >
      <TextField label={t.date} name="date" type="date" defaultValue={today} required />
      <TextField label={t.name} name="name" required maxLength={100} />
    </FormDialog>
  );
}
