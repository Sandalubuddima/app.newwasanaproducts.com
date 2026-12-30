"use client";

import { Pencil, Play, Square } from "lucide-react";
import type { ReactNode } from "react";
import { ChangeDialog, ValueField, type SectionOption } from "@/components/pay/change-dialog";
import { text } from "@/components/form";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/i18n/client";
import { dayAndMonth, shortDate } from "@/i18n/format";
import { cn } from "@/lib/utils";
import type { SettingValue } from "@/server/pay-queries";
import { showValue, nameIn } from "@/services/pay-text";
import { colomboDate, colomboTime } from "@/services/time";

type Props = {
  setting: SettingValue;
  label: string;
  /** Whose value it is, for the dialog */
  subject?: string;
  badge?: ReactNode;
  sections?: SectionOption[];
  today: string;
  canEdit?: boolean;
};

/** One setting: what counts now, what is planned, how to change it and everything it has been. */
export function SettingRow({ setting, label, subject, badge, sections, today, canEdit = true }: Props) {
  const { t, lang } = useI18n();
  const { key, value } = setting;
  const show = (v: string | null) =>
    v === null && key === "section" ? t.noSection : showValue(t, key, v, (id) => nameIn(lang, sections?.find((s) => s.id === id) ?? { name: id, nameSi: null }));
  return (
    <div className="grid gap-1 py-3">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm text-muted-foreground">{label}</p>
          <p className="flex flex-wrap items-center gap-2">
            <span className={cn("text-lg font-semibold break-words tabular-nums", value === null && "text-destructive")}>{show(value)}</span>
            {badge}
          </p>
        </div>
        {canEdit && (
          <ChangeDialog
            title={subject ? `${subject} · ${label}` : label}
            description={`${t.now}: ${show(value)}`}
            trigger={<Button variant="outline" className="shrink-0" aria-label={`${t.change}: ${subject ? `${subject}, ` : ""}${label}`} />}
            triggerContent={
              <>
                <Pencil aria-hidden />
                {t.change}
              </>
            }
            today={today}
            sections={sections}
            toBody={(form) => ({ key, subjectId: setting.subjectId, value: text(form, "value") || null })}
          >
            <ValueField name="value" valueKey={key} value={value} sections={sections} />
          </ChangeDialog>
        )}
      </div>
      <Planned setting={setting} show={show} />
      <History setting={setting} show={show} />
    </div>
  );
}

function Planned({ setting, show }: { setting: SettingValue; show: (value: string | null) => string }) {
  const { lang } = useI18n();
  return (
    setting.next && (
      <p className="text-sm font-medium tabular-nums">
        {shortDate(setting.next.startDate, lang)} → {show(setting.next.value)}
      </p>
    )
  );
}

function History({ setting, show }: { setting: SettingValue; show: (value: string | null) => string }) {
  const { t, lang } = useI18n();
  if (setting.history.length === 0) return null;
  return (
    <details className="text-sm">
      <summary className="inline-flex min-h-9 cursor-pointer items-center text-primary">
        {t.history} ({setting.history.length})
      </summary>
      <ol className="mt-1 divide-y rounded-lg border">
        {setting.history.map((row) => (
          <li key={row.id} className="px-3 py-2">
            <p className="tabular-nums">
              {show(row.oldValue)} → <b>{show(row.value)}</b>
            </p>
            <p className="text-muted-foreground">
              {t.startsOn}: {row.startDate}
            </p>
            <p className="text-muted-foreground">
              {row.byName} · {dayAndMonth(colomboDate(row.createdAt), lang)} {colomboTime(row.createdAt)}
            </p>
            {row.note && <p className="break-words">{row.note}</p>}
          </li>
        ))}
      </ol>
    </details>
  );
}

/** Stops or restarts a section or an item from a date. Nothing is deleted. */
export function StopButton({ setting, active, name, today }: { setting: SettingValue; active: boolean; name: string; today: string }) {
  const { t, lang } = useI18n();
  const label = active ? t.stop : t.startAgain;
  const Icon = active ? Square : Play;
  const { next } = setting;
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <ChangeDialog
        title={`${label}: ${name}`}
        trigger={<Button variant="outline" aria-label={`${label}: ${name}`} />}
        triggerContent={
          <>
            <Icon aria-hidden />
            {label}
          </>
        }
        today={today}
        toBody={() => ({ key: setting.key, subjectId: setting.subjectId, value: active ? "0" : "1" })}
      />
      {next && (
        <span className="text-sm font-medium">
          {shortDate(next.startDate, lang)} → {next.value === "0" ? t.stopped : t.running}
        </span>
      )}
    </span>
  );
}
