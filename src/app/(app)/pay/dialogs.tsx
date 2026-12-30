"use client";

import { Plus, Undo2 } from "lucide-react";
import { ConfirmButton } from "@/components/confirm-button";
import { FormDialog, SelectField, text, TextAreaField, TextField } from "@/components/form";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/i18n/client";

export function OpeningDialog({ sectionId, people, today }: { sectionId: string; people: { id: string; name: string }[]; today: string }) {
  const { t } = useI18n();
  return (
    <FormDialog
      title={t.openingBalance}
      trigger={<Button variant="outline" />}
      triggerContent={
        <>
          <Plus aria-hidden />
          {t.openingBalance}
        </>
      }
      method="POST"
      url="/api/pay/opening"
      toBody={(form) => ({
        sectionId,
        employeeId: text(form, "employeeId") || null,
        amount: text(form, "amount"),
        date: text(form, "date"),
        reason: text(form, "reason"),
      })}
    >
      <p className="text-sm text-muted-foreground">{t.openingHelp}</p>
      <SelectField label={t.who} name="employeeId">
        <option value="">{t.wholeGroup}</option>
        {people.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name}
          </option>
        ))}
      </SelectField>
      {/* Not inputMode="decimal": some phones then have no minus key. */}
      <TextField label={`${t.amount} (${t.rs})`} name="amount" required autoComplete="off" placeholder="-" className="h-13 text-lg" />
      <TextField label={t.date} name="date" type="date" required defaultValue={today} max={today} />
      <TextAreaField label={t.reason} name="reason" required minLength={3} maxLength={500} rows={2} help={t.reasonHelp} />
    </FormDialog>
  );
}

export function EntryDialog({ employeeId, today }: { employeeId: string; today: string }) {
  const { t } = useI18n();
  return (
    <FormDialog
      title={t.addEntry}
      trigger={<Button className="h-auto min-h-11 whitespace-normal" />}
      triggerContent={
        <>
          <Plus aria-hidden />
          {t.addEntry}
        </>
      }
      method="POST"
      url="/api/pay/entries"
      toBody={(form) => ({ employeeId, kind: text(form, "kind"), amount: text(form, "amount"), date: text(form, "date"), reason: text(form, "reason") })}
    >
      <SelectField label={t.entryKind} name="kind" className="h-13 text-lg">
        {(["ADVANCE", "PLUS", "MINUS"] as const).map((kind) => (
          <option key={kind} value={kind}>
            {t[`entry_${kind}`]}
          </option>
        ))}
      </SelectField>
      <TextField label={`${t.amount} (${t.rs})`} name="amount" inputMode="decimal" required autoComplete="off" className="h-13 text-lg" />
      <TextField label={t.date} name="date" type="date" required defaultValue={today} max={today} />
      <TextAreaField label={t.reason} name="reason" required minLength={3} maxLength={500} rows={2} help={t.reasonHelp} />
    </FormDialog>
  );
}

export function UndoButton({ id, label }: { id: string; label: string }) {
  const { t } = useI18n();
  return (
    <ConfirmButton
      trigger={<Button variant="outline" size="sm" aria-label={`${t.undo}: ${label}`} />}
      title={`${t.undo} · ${label}`}
      description={t.undoHelp}
      confirmLabel={t.undo}
      doneMessage={t.saved}
      needsReason
      method="POST"
      url={`/api/pay/entries/${id}/undo`}
      body={{}}
    >
      <Undo2 aria-hidden />
      {t.undo}
    </ConfirmButton>
  );
}

export function SettleButton({ sectionId, to, token, label }: { sectionId: string; to: string; token: string; label: string }) {
  const { t } = useI18n();
  return (
    <ConfirmButton
      trigger={<Button size="lg" />}
      title={`${t.settle} · ${label}`}
      description={t.settleHelp}
      confirmLabel={t.settle}
      doneMessage={t.saved}
      destructive={false}
      method="POST"
      url="/api/pay/settle"
      body={{ sectionId, to, token }}
    >
      {t.settle}
    </ConfirmButton>
  );
}
