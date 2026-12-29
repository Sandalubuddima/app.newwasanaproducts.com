"use client";

import { Pencil, Undo2 } from "lucide-react";
import { FormDialog, text, TextAreaField, TextField } from "@/components/form";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/i18n/client";
import { shortDate } from "@/i18n/format";
import { sendJson } from "@/lib/request";
import type { AttendanceRow } from "@/server/queries";
import { toLocalDateTime } from "@/services/time";

const URL = "/api/attendance/correction";

export function CorrectionDialog({ row }: { row: AttendanceRow }) {
  const { t, lang } = useI18n();
  const { employeeId, date } = row;
  const local = (value: Date | null) => (value ? toLocalDateTime(value) : "");
  return (
    <FormDialog
      title={t.correctTitle}
      description={`${row.employeeName} · ${shortDate(date, lang)} · ${row.shiftName}`}
      trigger={<Button variant="outline" size="sm" aria-label={`${t.correct}: ${row.employeeName}, ${date}`} />}
      triggerContent={
        <>
          <Pencil aria-hidden />
          {t.correct}
        </>
      }
      method="PUT"
      url={URL}
      toBody={(form) => ({
        employeeId,
        date,
        inAt: text(form, "inAt"),
        outAt: text(form, "outAt") || null,
        reason: text(form, "reason"),
      })}
      extra={(run, pending) =>
        row.corrected && (
          <Button
            type="button"
            variant="destructive"
            disabled={pending}
            onClick={(event) => {
              const form = event.currentTarget.form;
              const reason = form?.elements.namedItem("reason") as HTMLTextAreaElement;
              if (!reason.reportValidity()) return;
              void run(() => sendJson(t, "DELETE", URL, { employeeId, date, reason: reason.value }), t.saved);
            }}
          >
            <Undo2 aria-hidden />
            {t.removeCorrection}
          </Button>
        )
      }
    >
      <p className="text-sm text-muted-foreground">{t.correctHelp}</p>
      <TextField
        label={t.inTime}
        name="inAt"
        type="datetime-local"
        required
        defaultValue={local(row.firstIn) || `${date}T08:00`}
      />
      <TextField label={t.outTime} name="outAt" type="datetime-local" help={t.outOptional} defaultValue={local(row.lastOut)} />
      <TextAreaField label={t.reason} name="reason" required minLength={3} maxLength={500} rows={2} help={t.reasonHelp} />
    </FormDialog>
  );
}
