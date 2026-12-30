import { CircleCheck } from "lucide-react";
import Link from "next/link";
import { PageHeader, Panel } from "@/components/page";
import { SettingRow, StopButton } from "@/components/pay/setting-row";
import { UnconfirmedBadge } from "@/components/pay/ui";
import { getI18n } from "@/i18n/server";
import { cn } from "@/lib/utils";
import { getSettings } from "@/server/pay-queries";
import { requirePage } from "@/server/session";
import { nameIn } from "@/services/pay-text";
import { colomboDate } from "@/services/time";
import { ConfirmSettingButton, ItemDialog, RaiseDialog, SectionDialog } from "./dialogs";

export default async function PaySettingsPage() {
  await requirePage("pay:manage");
  const [{ t, lang }, settings] = await Promise.all([getI18n(), getSettings()]);
  const today = colomboDate(new Date());
  const open = new Map(settings.confirmations.filter((c) => !c.confirmedAt).map((c) => [c.topic, c]));
  const badge = (key: string) => (open.has(key) ? <UnconfirmedBadge t={t} /> : undefined);
  const sections = settings.sections.map(({ id, name, nameSi }) => ({ id, name, nameSi }));
  const stopped = <span className="rounded-full border bg-card px-2.5 py-1 text-sm">{t.stopped}</span>;

  return (
    <>
      <PageHeader title={t.paySettings}>
        <SectionDialog today={today} />
      </PageHeader>
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Panel title={t.toConfirm}>
          <p className="mb-2 text-sm text-muted-foreground">{t.toConfirmHelp}</p>
          <ul className="divide-y">
            {settings.confirmations.map((c) => {
              const label = [t[`topic_${c.topic as "split"}`], c.item && nameIn(lang, c.item)].filter(Boolean).join(": ");
              return (
                <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                  <span className="grid min-w-0 justify-items-start gap-1">
                    <span className="font-medium break-words">{label}</span>
                    {c.confirmedAt ? (
                      <span className="inline-flex items-center gap-1.5 text-sm font-medium text-[#0f6b3a]">
                        <CircleCheck aria-hidden className="size-4" />
                        {t.confirmed} · {c.byName} · {colomboDate(c.confirmedAt)}
                      </span>
                    ) : (
                      <UnconfirmedBadge t={t} />
                    )}
                  </span>
                  {!c.confirmedAt && (c.hasValue ? <ConfirmSettingButton id={c.id} label={label} /> : <span className="text-sm text-destructive">{t.notSet}. {t.setFirst}</span>)}
                </li>
              );
            })}
          </ul>
        </Panel>

        <Panel title={t.company}>
          <div className="divide-y">
            {settings.company.map((setting) => (
              <SettingRow key={setting.key} setting={setting} label={t[`value_${setting.key}`]} badge={badge(setting.key)} today={today} />
            ))}
          </div>
        </Panel>

        {settings.sections.map((s) => {
          const name = nameIn(lang, s);
          return (
            <Panel key={s.id} className={cn(!s.active && "bg-muted")}>
              <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
                <h2 className="flex min-w-0 flex-wrap items-center gap-2 text-lg font-semibold break-words">
                  {name}
                  {!s.active && stopped}
                </h2>
                <div className="flex flex-wrap gap-2">
                  <SectionDialog section={s} today={today} />
                  <StopButton setting={s.status} active={s.active} name={name} today={today} />
                </div>
              </div>
              {s.method && <p className="text-sm text-muted-foreground">{t[`method_${s.method}`]}</p>}
              <div className="divide-y">
                {s.values.map((setting) => (
                  <SettingRow key={setting.key} setting={setting} label={t[`value_${setting.key}`]} subject={name} badge={badge(setting.key)} today={today} />
                ))}
              </div>
              {(s.method === "GROUP" || s.method === "PIECE") && (
                <div className="mt-2 grid gap-3">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="font-semibold">{t.items}</h3>
                    <ItemDialog sectionId={s.id} />
                  </div>
                  {s.items.length === 0 && <p className="text-muted-foreground">{t.noItems}</p>}
                  {s.items.map((item) => {
                    const itemName = nameIn(lang, item);
                    return (
                      <div key={item.id} className={cn("rounded-lg border px-3 pt-3", !item.active && "bg-muted")}>
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <h4 className="flex min-w-0 flex-wrap items-center gap-2 font-semibold break-words">
                            {itemName} {item.unit && <span className="font-normal text-muted-foreground">({item.unit})</span>}
                            {!item.active && stopped}
                          </h4>
                          <div className="flex flex-wrap gap-2">
                            <ItemDialog sectionId={s.id} item={item} />
                            <StopButton setting={item.status} active={item.active} name={itemName} today={today} />
                          </div>
                        </div>
                        <div className="divide-y">
                          <SettingRow setting={item.rate} label={t.value_rate} subject={itemName} today={today} />
                          {item.meaning && <SettingRow setting={item.meaning} label={t.value_meaning} subject={itemName} badge={badge("meaning")} today={today} />}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </Panel>
          );
        })}
      </div>

      <Panel className="mt-4">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold">{t.employees}</h2>
          {settings.employees.length > 0 && (
            <RaiseDialog today={today} employees={settings.employees.map((e) => ({ id: e.id, name: `${e.employeeNo} · ${e.name}`, basic: e.basic.value, sectionId: e.section.value }))} sections={sections} />
          )}
        </div>
        {settings.employees.length === 0 ? (
          <p className="text-muted-foreground">{t.noEmployees}</p>
        ) : (
          <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {settings.employees.map((e) => {
              const subject = `${e.employeeNo} · ${e.name}`;
              return (
                <li key={e.id} className="rounded-lg border px-3 pt-3">
                  <Link href={`/pay/employee/${e.id}`} className="font-semibold break-words hover:underline">
                    {subject}
                  </Link>
                  <div className="divide-y">
                    <SettingRow setting={e.basic} label={t.value_basic} subject={subject} today={today} />
                    <SettingRow setting={e.section} label={t.value_section} subject={subject} sections={sections} today={today} />
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Panel>
    </>
  );
}
