"use client";

import { Plus, Save, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { CheckField, selectClass } from "@/components/form";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useI18n } from "@/i18n/client";
import { sendJson } from "@/lib/request";
import { cn } from "@/lib/utils";
import type { EntrySection } from "@/server/pay-queries";
import { nameIn } from "@/services/pay-text";

type Props = { section: EntrySection; date: string; needsReason: boolean; disabled: boolean };
type Shared = { key: number; itemId: string; quantity: string; employeeIds: string[] };

const cell = (itemId: string, employeeId = "") => `${itemId}|${employeeId}`;

/** Quantities already saved, as the texts in the boxes. */
function initial(section: EntrySection) {
  const boxes: Record<string, string> = {};
  const shared: Shared[] = [];
  for (const [index, { itemId, quantity, employeeIds }] of section.entries.entries()) {
    if (employeeIds.length > 1) shared.push({ key: index, itemId, quantity: String(quantity), employeeIds });
    else {
      const key = cell(itemId, employeeIds[0]);
      boxes[key] = String(Math.round((Number(boxes[key] ?? 0) + quantity) * 100) / 100);
    }
  }
  return { boxes, shared };
}

/** Kilograms per variety for a group, or quantities per person for piece work. No amounts. */
export function ProductionForm({ section, date, needsReason, disabled }: Props) {
  const { t, lang } = useI18n();
  const router = useRouter();
  const [start] = useState(() => initial(section));
  const [boxes, setBoxes] = useState(start.boxes);
  const [shared, setShared] = useState(start.shared);
  const [reason, setReason] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { items, people } = section;

  async function save() {
    setPending(true);
    setError(null);
    const lines = [
      ...Object.entries(boxes)
        .filter(([, value]) => value.trim() !== "")
        .map(([key, value]) => {
          const [itemId, employeeId] = key.split("|");
          return { itemId, quantity: Number(value), employeeIds: employeeId ? [employeeId] : [] };
        }),
      ...shared.filter((s) => s.quantity.trim() !== "").map((s) => ({ itemId: s.itemId, quantity: Number(s.quantity), employeeIds: s.employeeIds })),
    ];
    const result = await sendJson(t, "PUT", "/api/pay/production", { sectionId: section.id, date, version: section.version, lines, reason });
    setPending(false);
    if (!result.ok) return setError(result.message);
    toast.success(t.saved);
    router.refresh();
  }

  const box = (itemId: string, employeeId: string | undefined, label: string, unit: string | null) => {
    const key = cell(itemId, employeeId);
    return (
      <Quantity key={key} id={`q-${key}`} label={label} unit={unit} disabled={disabled} value={boxes[key] ?? ""} onChange={(value) => setBoxes({ ...boxes, [key]: value })} />
    );
  };
  const update = (key: number, change: Partial<Shared>) => setShared(shared.map((s) => (s.key === key ? { ...s, ...change } : s)));

  return (
    <form
      className="grid gap-5"
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      {section.method === "GROUP" ? (
        <>
          <p className="text-sm text-muted-foreground">{t.productionHelp}</p>
          <div className="grid gap-4">{items.map((i) => box(i.id, undefined, nameIn(lang, i), i.unit))}</div>
        </>
      ) : (
        <>
          <ul className="grid gap-4">
            {people.map((p) => (
              <li key={p.id} className="grid gap-3 rounded-lg border p-3">
                <p className="font-semibold break-words">
                  {p.name} <span className="text-sm font-normal text-muted-foreground">{p.employeeNo}</span>
                </p>
                <div className="grid grid-cols-2 gap-3">{items.map((i) => box(i.id, p.id, nameIn(lang, i), i.unit))}</div>
              </li>
            ))}
          </ul>
          <div className="grid gap-3">
            <div>
              <h3 className="font-semibold">{t.shared}</h3>
              <p className="text-sm text-muted-foreground">{t.sharedHelp}</p>
            </div>
            {shared.map((s) => (
              <div key={s.key} className="grid gap-3 rounded-lg border p-3">
                <div className="grid grid-cols-2 gap-3">
                  <div className="grid min-w-0 content-start gap-1.5">
                    <Label htmlFor={`item-${s.key}`}>{t.item}</Label>
                    <select id={`item-${s.key}`} disabled={disabled} value={s.itemId} onChange={(event) => update(s.key, { itemId: event.target.value })} className={cn(selectClass, "h-13")}>
                      {items.map((i) => (
                        <option key={i.id} value={i.id}>
                          {nameIn(lang, i)}
                        </option>
                      ))}
                    </select>
                  </div>
                  <Quantity id={`shared-${s.key}`} label={t.quantity} unit={null} disabled={disabled} required value={s.quantity} onChange={(quantity) => update(s.key, { quantity })} />
                </div>
                <fieldset className="grid gap-2 sm:grid-cols-2" disabled={disabled}>
                  <legend className="mb-1.5 text-sm font-medium">{t.who}</legend>
                  {people.map((p) => (
                    <CheckField
                      key={p.id}
                      label={p.name}
                      checked={s.employeeIds.includes(p.id)}
                      onChange={(event) =>
                        update(s.key, { employeeIds: event.target.checked ? [...s.employeeIds, p.id] : s.employeeIds.filter((id) => id !== p.id) })
                      }
                    />
                  ))}
                </fieldset>
                {!disabled && (
                  <Button type="button" variant="destructive" className="justify-self-start" onClick={() => setShared(shared.filter((x) => x.key !== s.key))}>
                    <Trash2 aria-hidden />
                    {t.remove}
                  </Button>
                )}
              </div>
            ))}
            {!disabled && people.length > 1 && (
              <Button
                type="button"
                variant="outline"
                size="lg"
                className="h-auto min-h-12 whitespace-normal"
                onClick={() => setShared([...shared, { key: Math.max(-1, ...shared.map((s) => s.key)) + 1, itemId: items[0].id, quantity: "", employeeIds: [] }])}
              >
                <Plus aria-hidden />
                {t.addShared}
              </Button>
            )}
          </div>
        </>
      )}
      {needsReason && !disabled && (
        <div className="grid gap-1.5">
          <Label htmlFor="production-reason">{t.reason}</Label>
          <Textarea id="production-reason" required minLength={3} maxLength={500} rows={2} value={reason} onChange={(event) => setReason(event.target.value)} />
        </div>
      )}
      {error && (
        <p role="alert" className="rounded-lg bg-destructive/10 px-3 py-2 text-destructive">
          {error}
        </p>
      )}
      {!disabled && (
        <Button type="submit" className="h-14 text-lg" disabled={pending}>
          <Save aria-hidden className="size-5" />
          {t.save}
        </Button>
      )}
    </form>
  );
}

type QuantityProps = { id: string; label: string; unit: string | null; value: string; disabled: boolean; required?: boolean; onChange: (value: string) => void };

function Quantity({ id, label, unit, value, disabled, required, onChange }: QuantityProps) {
  return (
    <div className="grid min-w-0 content-start gap-1.5">
      <Label htmlFor={id} className="min-w-0 break-words">
        {label}
        {unit && <span className="font-normal text-muted-foreground">({unit})</span>}
      </Label>
      <Input
        id={id}
        type="number"
        inputMode="decimal"
        min={0}
        max={99999.99}
        step={0.01}
        required={required}
        disabled={disabled}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="h-13 text-xl font-semibold tabular-nums disabled:opacity-80"
      />
    </div>
  );
}
