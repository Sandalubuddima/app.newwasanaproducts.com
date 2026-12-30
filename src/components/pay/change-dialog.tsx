"use client";

import { useRouter } from "next/navigation";
import { useState, type ReactElement, type ReactNode } from "react";
import { toast } from "sonner";
import { InvalidFields, SelectField, text, TextField } from "@/components/form";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import type { Dictionary } from "@/i18n";
import { useI18n } from "@/i18n/client";
import { shortDate } from "@/i18n/format";
import { sendJson } from "@/lib/request";
import type { Preview } from "@/server/pay-changes";
import { money, nameIn, partHourText, showValue, signed, toInput } from "@/services/pay-text";
import { definition, type ValueKey } from "@/services/pay-values";

export type SectionOption = { id: string; name: string; nameSi: string | null };

type Props = {
  title: string;
  description?: string;
  trigger: ReactElement;
  triggerContent: ReactNode;
  today: string;
  toBody: (form: FormData) => object;
  children?: ReactNode;
  /** Show the result before saving even when the change starts today or later */
  alwaysCheck?: boolean;
  sections?: SectionOption[];
};

/**
 * Every change of a pay value goes through here: value, start date and note. When it starts in the
 * past, the affected days and amounts are shown first and must be confirmed.
 */
export function ChangeDialog(props: Props) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={props.trigger}>{props.triggerContent}</DialogTrigger>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-lg">
        <Body {...props} close={() => setOpen(false)} />
      </DialogContent>
    </Dialog>
  );
}

function Body({ title, description, today, toBody, children, alwaysCheck, sections, close }: Props & { close: () => void }) {
  const { t } = useI18n();
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<{ message: string; fields: string[] } | null>(null);
  const [check, setCheck] = useState<{ body: object; preview: Preview } | null>(null);

  async function save(body: object) {
    const result = await sendJson(t, "POST", "/api/pay/values", body);
    if (result.ok) {
      toast.success(t.saved);
      close();
      router.refresh();
    }
    return result;
  }

  async function run(body: object, confirmed: Preview | null) {
    setPending(true);
    setError(null);
    if (confirmed) {
      const result = await save({ ...body, token: confirmed.token });
      if (result.ok) return;
      setError(result);
      // Something changed since the preview: show the new figures.
      if (result.code !== "needsConfirm") return setPending(false);
    }
    const result = await sendJson(t, "POST", "/api/pay/values/preview", body);
    if (!result.ok) {
      setError(result);
      return setPending(false);
    }
    const preview = result.data as Preview;
    if (confirmed || preview.past || alwaysCheck) setCheck({ body, preview });
    else {
      const saved = await save({ ...body, token: preview.token });
      if (saved.ok) return;
      setError(saved);
    }
    setPending(false);
  }

  const message = error && (
    <p role="alert" className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">
      {error.message}
    </p>
  );

  return (
    <div className="grid gap-5">
      <DialogHeader className="pr-10">
        <DialogTitle className="text-lg leading-snug">{check ? t.checkChange : title}</DialogTitle>
        {(description || check) && <DialogDescription>{check ? title : description}</DialogDescription>}
      </DialogHeader>
      {check && (
        <>
          <PreviewView preview={check.preview} sections={sections} />
          {message}
          <DialogFooter>
            <Button variant="outline" size="lg" disabled={pending} onClick={() => setCheck(null)}>
              {t.back}
            </Button>
            <Button size="lg" disabled={pending} onClick={() => void run(check.body, check.preview)}>
              {t.confirmSave}
            </Button>
          </DialogFooter>
        </>
      )}
      {/* Hidden, not removed, so "Back" keeps what was typed. */}
      <form
        hidden={check !== null}
        className="grid gap-5 [&[hidden]]:hidden"
        onSubmit={(event) => {
          event.preventDefault();
          const form = new FormData(event.currentTarget);
          void run({ ...toBody(form), startDate: text(form, "startDate"), note: text(form, "note") }, null);
        }}
      >
        <InvalidFields value={error?.fields ?? []}>
          <div className="grid gap-4">
            {children}
            <TextField label={t.startsOn} name="startDate" type="date" required defaultValue={today} help={t.startsOnHelp} />
            <TextField label={`${t.note} (${t.optional})`} name="note" maxLength={300} autoComplete="off" />
          </div>
        </InvalidFields>
        {!check && message}
        <DialogFooter>
          <Button type="button" variant="outline" size="lg" onClick={close} disabled={pending}>
            {t.cancel}
          </Button>
          <Button type="submit" size="lg" disabled={pending}>
            {t.continue}
          </Button>
        </DialogFooter>
      </form>
    </div>
  );
}

function PreviewView({ preview, sections = [] }: { preview: Preview; sections?: SectionOption[] }) {
  const { t, lang } = useI18n();
  const { rows, days, past } = preview;
  const sectionName = (id: string) => nameIn(lang, sections.find((s) => s.id === id) ?? { name: id, nameSi: null });
  const employees = new Set(days.flatMap((d) => d.people.map((p) => p.employeeId)));
  return (
    <div className="grid gap-4 text-base">
      <ul className="divide-y rounded-lg border">
        {rows.map((row, index) => (
          <li key={index} className="px-3 py-2">
            <span className="block text-sm text-muted-foreground">{row.name ? nameIn(lang, { name: row.name, nameSi: row.nameSi }) : t[`value_${row.key}`]}</span>
            <span className="tabular-nums">
              {showValue(t, row.key, row.oldValue, sectionName)} → <b>{showValue(t, row.key, row.value, sectionName)}</b>
            </span>
            <span className="block text-sm text-muted-foreground">
              {t.startsOn}: {shortDate(row.startDate, lang)}
              {row.until && ` · ${t.until} ${shortDate(row.until, lang)}`}
            </span>
          </li>
        ))}
      </ul>
      {days.length === 0 ? (
        <p>{t.noDaysAffected}</p>
      ) : (
        <>
          {past && <p className="font-medium">{t.pastWarning}</p>}
          <p className="text-sm">
            {t.affectedDays}: <b>{days.length}</b> · {t.affectedEmployees}: <b>{employees.size}</b>
          </p>
          <ul className="grid max-h-[40dvh] gap-2 overflow-y-auto">
            {days.map((day) => (
              <li key={day.sectionId + day.date} className="rounded-lg border p-3">
                <p className="mb-1 flex flex-wrap justify-between gap-x-2 font-medium">
                  <span>
                    {shortDate(day.date, lang)} · {nameIn(lang, day)}
                  </span>
                  <span className="text-sm text-muted-foreground">{t[`day_${day.status}`]}</span>
                </p>
                <ul className="grid gap-1 text-sm">
                  {day.people.map((p) => (
                    <PersonChange key={p.employeeId} person={p} />
                  ))}
                </ul>
              </li>
            ))}
          </ul>
          <p className="text-sm text-muted-foreground">
            {t.draftRecalculated} {t.closedNotChanged}
          </p>
        </>
      )}
    </div>
  );
}

type PersonAmounts = { name: string; payBefore: number; payAfter: number; shareBefore: number; shareAfter: number };

/** "Basic 3,500.00 → 3,600.00 (+100.00)", and the same for the share when that changes. */
export function PersonChange({ person: p }: { person: PersonAmounts }) {
  const { t } = useI18n();
  const line = (label: string, before: number, after: number) =>
    before !== after && (
      <span className="flex flex-wrap justify-between gap-x-2 tabular-nums">
        <span className="text-muted-foreground">{label}</span>
        <span>
          {money(before)} → {money(after)} <b className={after < before ? "text-destructive" : undefined}>({signed(after - before)})</b>
        </span>
      </span>
    );
  return (
    <li>
      <span className="block font-medium break-words">{p.name}</span>
      {line(t.pay, p.payBefore, p.payAfter)}
      {line(t.share, p.shareBefore, p.shareAfter)}
    </li>
  );
}

const PART_HOURS = [1, 15, 30, 60];

/** The right kind of input for a setting. */
export function ValueField({ name, valueKey, value, sections }: { name: string; valueKey: ValueKey; value: string | null; sections?: SectionOption[] }) {
  const { t, lang } = useI18n();
  const { kind, options, required } = definition(valueKey);
  const help = valueKey === "halfDay" || valueKey === "late" ? t[`help_${valueKey}`] : required || kind === "choice" || kind === "partHour" || kind === "section" ? undefined : t.leaveEmpty;
  const common = { label: t.newValue, name, defaultValue: toInput(valueKey, value), help, className: "h-13 text-lg" };
  const list: [string, string][] | null =
    kind === "choice" ? options!.map((o) => [o, t[`option_${o}` as keyof Dictionary]])
    : kind === "partHour" ? PART_HOURS.map((m) => [String(m), partHourText(t, m)])
    : kind === "section" ? (sections ?? []).map((s) => [s.id, nameIn(lang, s)])
    : null;
  if (list) {
    return (
      <SelectField {...common} required={required}>
        {!required && <option value="">{kind === "section" ? t.noSection : t.notSet}</option>}
        {list.map(([id, label]) => (
          <option key={id} value={id}>
            {label}
          </option>
        ))}
      </SelectField>
    );
  }
  if (kind === "clock" || kind === "duration") return <TextField {...common} type="time" />;
  if (kind === "percent") return <TextField {...common} type="number" inputMode="numeric" min={0} max={100} step={1} />;
  if (kind === "minutes") return <TextField {...common} type="number" inputMode="numeric" min={0} step={1} />;
  if (kind === "money") return <TextField {...common} label={`${t.newValue} (${t.rs})`} inputMode="decimal" autoComplete="off" pattern="[\d,]+(\.\d{1,2})?" />;
  return <TextField {...common} maxLength={200} autoComplete="off" />;
}
