"use client";

import { Check, Pencil, Plus, TrendingUp } from "lucide-react";
import { useState } from "react";
import { ConfirmButton } from "@/components/confirm-button";
import { CheckField, FormDialog, SelectField, text, TextField } from "@/components/form";
import { ChangeDialog, type SectionOption } from "@/components/pay/change-dialog";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/i18n/client";
import { nameIn, showValue } from "@/services/pay-text";
import { METHODS, type Method } from "@/services/pay-values";

export function ConfirmSettingButton({ id, label }: { id: string; label: string }) {
  const { t } = useI18n();
  return (
    <ConfirmButton
      trigger={<Button aria-label={`${t.confirmValue}: ${label}`} />}
      title={t.confirmValue}
      description={label}
      confirmLabel={t.confirmValue}
      doneMessage={t.saved}
      destructive={false}
      method="POST"
      url="/api/pay/confirm"
      body={{ id }}
    >
      <Check aria-hidden />
      {t.confirmValue}
    </ConfirmButton>
  );
}

function NameFields({ of }: { of?: { name: string; nameSi: string | null } }) {
  const { t } = useI18n();
  return (
    <>
      <TextField label={t.name} name="name" defaultValue={of?.name} required maxLength={60} autoComplete="off" />
      <TextField label={`${t.nameSi} (${t.optional})`} name="nameSi" defaultValue={of?.nameSi ?? ""} maxLength={60} autoComplete="off" />
    </>
  );
}

const editTrigger = (label: string) => <Button variant="outline" size="icon" aria-label={label} />;

export function SectionDialog({ section, today }: { section?: { id: string; name: string; nameSi: string | null }; today: string }) {
  const { t } = useI18n();
  return (
    <FormDialog
      title={section ? t.editSection : t.addSection}
      trigger={section ? editTrigger(`${t.editSection}: ${section.name}`) : <Button />}
      triggerContent={
        section ? (
          <Pencil aria-hidden />
        ) : (
          <>
            <Plus aria-hidden />
            {t.addSection}
          </>
        )
      }
      method={section ? "PUT" : "POST"}
      url={section ? `/api/pay/sections/${section.id}` : "/api/pay/sections"}
      toBody={(form) => ({
        name: text(form, "name"),
        nameSi: text(form, "nameSi"),
        ...(section ? {} : { method: text(form, "method"), startDate: text(form, "startDate") }),
      })}
    >
      <NameFields of={section} />
      {!section && (
        <>
          <MethodField />
          <TextField label={t.startsOn} name="startDate" type="date" required defaultValue={today} />
        </>
      )}
    </FormDialog>
  );
}

function MethodField() {
  const { t } = useI18n();
  const [method, setMethod] = useState<Method>(METHODS[0]);
  return (
    <SelectField label={t.method} name="method" value={method} onChange={(event) => setMethod(event.target.value as Method)} help={t[`method_${method}`]}>
      {METHODS.map((m) => (
        <option key={m} value={m}>
          {t[`option_${m}`]}
        </option>
      ))}
    </SelectField>
  );
}

type Item = { id: string; name: string; nameSi: string | null; unit: string | null };

export function ItemDialog({ sectionId, item }: { sectionId: string; item?: Item }) {
  const { t } = useI18n();
  return (
    <FormDialog
      title={item ? t.editItem : t.addItem}
      trigger={item ? editTrigger(`${t.editItem}: ${item.name}`) : <Button variant="outline" />}
      triggerContent={
        item ? (
          <Pencil aria-hidden />
        ) : (
          <>
            <Plus aria-hidden />
            {t.addItem}
          </>
        )
      }
      method={item ? "PUT" : "POST"}
      url={item ? `/api/pay/items/${item.id}` : "/api/pay/items"}
      toBody={(form) => ({ ...(item ? {} : { sectionId }), name: text(form, "name"), nameSi: text(form, "nameSi"), unit: text(form, "unit") })}
    >
      <NameFields of={item} />
      <TextField label={`${t.unit} (${t.optional})`} name="unit" defaultValue={item?.unit ?? ""} maxLength={20} help={t.unitHelp} />
    </FormDialog>
  );
}

type RaiseProps = { today: string; employees: { id: string; name: string; basic: string | null; sectionId: string | null }[]; sections: SectionOption[] };

export function RaiseDialog(props: RaiseProps) {
  const { t } = useI18n();
  return (
    <ChangeDialog
      title={t.raiseSeveral}
      description={t.raiseHelp}
      trigger={<Button className="h-auto min-h-11 shrink whitespace-normal" />}
      triggerContent={
        <>
          <TrendingUp aria-hidden />
          {t.raiseSeveral}
        </>
      }
      today={props.today}
      alwaysCheck
      toBody={(form) => ({ raise: text(form, "raise"), by: text(form, "by"), employeeIds: form.getAll("employee").map(String) })}
    >
      <RaiseFields {...props} />
    </ChangeDialog>
  );
}

function RaiseFields({ employees, sections }: RaiseProps) {
  const { t, lang } = useI18n();
  const [chosen, setChosen] = useState<string[]>([]);
  const groups = [
    { label: t.selectAll, ids: employees.map((e) => e.id) },
    ...sections.map((s) => ({ label: nameIn(lang, s), ids: employees.filter((e) => e.sectionId === s.id).map((e) => e.id) })),
  ].filter((g) => g.ids.length > 0);
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2">
        <SelectField label={t.raiseBy} name="raise" className="h-13 text-lg">
          <option value="AMOUNT">{t.raise_AMOUNT}</option>
          <option value="PERCENT">{t.raise_PERCENT}</option>
        </SelectField>
        <TextField label={t.amount} name="by" inputMode="decimal" required autoComplete="off" className="h-13 text-lg" />
      </div>
      <fieldset className="grid gap-2">
        <legend className="mb-1.5 text-sm font-medium">
          {t.employees} ({chosen.length})
        </legend>
        <div className="flex flex-wrap gap-2">
          {groups.map((g) => {
            const all = g.ids.every((id) => chosen.includes(id));
            return (
              <Button
                key={g.label}
                type="button"
                size="sm"
                variant={all ? "default" : "outline"}
                aria-pressed={all}
                onClick={() => setChosen(all ? chosen.filter((id) => !g.ids.includes(id)) : [...new Set([...chosen, ...g.ids])])}
              >
                {g.label}
              </Button>
            );
          })}
        </div>
        <div className="grid max-h-60 auto-rows-max gap-2 overflow-y-auto p-1">
          {employees.map((e) => (
            <CheckField
              key={e.id}
              name="employee"
              value={e.id}
              label={`${e.name} · ${showValue(t, "basic", e.basic)}`}
              checked={chosen.includes(e.id)}
              onChange={(event) => setChosen(event.target.checked ? [...chosen, e.id] : chosen.filter((id) => id !== e.id))}
            />
          ))}
        </div>
      </fieldset>
    </>
  );
}
