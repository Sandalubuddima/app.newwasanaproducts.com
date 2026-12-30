"use client";

import { ArrowLeftRight, Scale, Undo2 } from "lucide-react";
import { useState } from "react";
import { FormDialog, SelectField, text, TextAreaField, TextField } from "@/components/form";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/i18n/client";
import { shortDate } from "@/i18n/format";
import { sendJson } from "@/lib/request";
import type { EntrySection } from "@/server/pay-queries";
import { nameIn } from "@/services/pay-text";

type Person = EntrySection["people"][number];
type Option = { id: string; name: string; nameSi: string | null };

export function DecisionDialog({ person, date, canSetAmount, urgent }: { person: Person; date: string; canSetAmount: boolean; urgent: boolean }) {
  const { t, lang } = useI18n();
  const employeeId = person.id;
  return (
    <FormDialog
      title={`${t.decide} · ${person.name}`}
      description={shortDate(date, lang)}
      trigger={<Button variant={urgent ? "default" : "outline"} aria-label={`${t.decide}: ${person.name}`} />}
      triggerContent={
        <>
          <Scale aria-hidden />
          {t.decide}
        </>
      }
      method="PUT"
      url="/api/pay/decision"
      toBody={(form) => ({ employeeId, date, kind: text(form, "kind"), amount: text(form, "amount") || null, reason: text(form, "reason") })}
      extra={(run, pending) =>
        person.decision && (
          <Button
            type="button"
            variant="destructive"
            disabled={pending}
            onClick={(event) => {
              const reason = event.currentTarget.form?.elements.namedItem("reason") as HTMLTextAreaElement;
              if (!reason.reportValidity()) return;
              run(() => sendJson(t, "DELETE", "/api/pay/decision", { employeeId, date, reason: reason.value }), t.saved);
            }}
          >
            <Undo2 aria-hidden />
            {t.removeDecision}
          </Button>
        )
      }
    >
      <DecisionFields current={person.decision?.kind ?? null} canSetAmount={canSetAmount} />
    </FormDialog>
  );
}

function DecisionFields({ current, canSetAmount }: { current: string | null; canSetAmount: boolean }) {
  const { t } = useI18n();
  const [kind, setKind] = useState(current ?? "");
  const kinds = (["FULL", "HALF", "NONE", "AMOUNT"] as const).filter((k) => k !== "AMOUNT" || canSetAmount);
  return (
    <>
      <p className="text-sm text-muted-foreground">{t.decisionHelp}</p>
      <fieldset className="grid gap-2">
        <legend className="sr-only">{t.decision}</legend>
        {kinds.map((k) => (
          <label
            key={k}
            className="flex min-h-13 cursor-pointer items-center gap-3 rounded-lg border bg-card px-4 text-base has-checked:border-primary has-checked:bg-secondary has-focus-visible:ring-3 has-focus-visible:ring-ring/50"
          >
            <input type="radio" name="kind" value={k} required checked={kind === k} onChange={() => setKind(k)} className="size-5 accent-primary outline-none" />
            {t[`decision_${k}`]}
          </label>
        ))}
      </fieldset>
      {kind === "AMOUNT" && <TextField label={`${t.amount} (${t.rs})`} name="amount" inputMode="decimal" required autoComplete="off" />}
      <TextAreaField label={t.reason} name="reason" required minLength={3} maxLength={500} rows={2} help={t.reasonHelp} />
    </>
  );
}

type MoveProps = { employeeId: string; name: string; date: string; current: string | null; moved: boolean; sections: Option[] };

export function MoveDialog({ employeeId, name, date, current, moved, sections }: MoveProps) {
  const { t, lang } = useI18n();
  return (
    <FormDialog
      title={`${t.moveForDay} · ${name}`}
      description={`${shortDate(date, lang)}. ${t.moveHelp}`}
      trigger={<Button variant="outline" className="h-auto min-h-11 whitespace-normal" aria-label={`${t.moveForDay}: ${name}`} />}
      triggerContent={
        <>
          <ArrowLeftRight aria-hidden />
          {t.moveForDay}
        </>
      }
      method="PUT"
      url="/api/pay/move"
      toBody={(form) => ({ employeeId, date, sectionId: text(form, "sectionId") || null, reason: text(form, "reason") })}
    >
      <SelectField label={t.section} name="sectionId" className="h-13 text-lg">
        {moved && <option value="">{t.ownSection}</option>}
        {sections
          .filter((s) => s.id !== current)
          .map((s) => (
            <option key={s.id} value={s.id}>
              {nameIn(lang, s)}
            </option>
          ))}
      </SelectField>
      <TextAreaField label={t.reason} name="reason" required minLength={3} maxLength={500} rows={2} help={t.reasonHelp} />
    </FormDialog>
  );
}
