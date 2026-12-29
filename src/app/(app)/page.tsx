import { ChevronRight, Clock, Fingerprint, LogIn, TriangleAlert, UserX, Wifi, WifiOff, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { AutoRefresh } from "@/components/auto-refresh";
import { Message } from "@/components/message";
import { PageHeader, Panel, ProgressBar } from "@/components/page";
import { WeekChart } from "@/components/week-chart";
import { dayAndMonth, shortDate } from "@/i18n/format";
import { getI18n } from "@/i18n/server";
import { cn } from "@/lib/utils";
import { getDashboard, hasPunchesToCheck } from "@/server/queries";
import { requirePage } from "@/server/session";
import { can } from "@/services/permissions";
import { colomboDate, colomboTime, formatDuration } from "@/services/time";

function Tile({
  icon: Icon,
  label,
  value,
  note,
  href,
  tone,
}: {
  icon: LucideIcon;
  label: string;
  value: number | string;
  note?: string;
  href: string;
  tone: string;
}) {
  return (
    <Link
      href={href}
      className="grid min-w-0 content-start gap-1 rounded-xl border bg-card p-4 outline-none hover:border-primary focus-visible:ring-3 focus-visible:ring-ring/50"
    >
      <span className="flex items-center justify-between gap-2">
        <span className="text-4xl font-semibold">{value}</span>
        <span className={cn("grid size-10 shrink-0 place-items-center rounded-lg", tone)}>
          <Icon aria-hidden className="size-5" />
        </span>
      </span>
      <span className="font-medium">{label}</span>
      {note && <span className="text-sm text-muted-foreground">{note}</span>}
    </Link>
  );
}

export default async function DashboardPage() {
  const user = await requirePage();
  const canCheck = can(user.role, "attendance:write");
  const [{ t, lang }, data, toCheck] = await Promise.all([getI18n(), getDashboard(), canCheck ? hasPunchesToCheck() : false]);
  const day = `/attendance?date=${data.today}`;
  const when = (instant: Date) => {
    const date = colomboDate(instant);
    return date === data.today ? colomboTime(instant) : `${dayAndMonth(date, lang)} ${colomboTime(instant)}`;
  };

  return (
    <>
      <AutoRefresh />
      <PageHeader title={t.dashboard}>
        <p className="text-muted-foreground">{shortDate(data.today, lang)}</p>
      </PageHeader>

      {toCheck && (
        <Link
          href="/punches"
          className="mb-3 flex min-h-12 items-center gap-3 rounded-xl border border-accent bg-accent/20 px-4 py-2 font-medium outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          <TriangleAlert aria-hidden className="size-5 shrink-0" />
          {t.punchesToCheck}
          <ChevronRight aria-hidden className="ml-auto size-5 shrink-0" />
        </Link>
      )}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Tile
          icon={LogIn}
          label={t.inNow}
          value={data.inNow}
          note={`${data.employeeCount} ${t.ofEmployees}`}
          href={`${day}&status=in`}
          tone="bg-primary text-primary-foreground"
        />
        <Tile icon={Clock} label={t.late} value={data.late} note={t.today} href={`${day}&status=late`} tone="bg-accent text-accent-foreground" />
        <Tile icon={UserX} label={t.absent} value={data.absent} note={t.today} href={`${day}&status=absent`} tone="bg-[#fde8e6] text-[#8f1b12]" />
        <Tile
          icon={TriangleAlert}
          label={t.missingOut}
          value={data.missingOut}
          note={t.lastDays}
          href={`/attendance?date=${data.lastMissingDate ?? data.today}&status=missing`}
          tone="bg-accent text-accent-foreground"
        />
      </div>

      <div className="mt-3 grid gap-3 lg:grid-cols-3">
        <Panel title={t.lastDays} className="lg:col-span-2">
          {data.hasAttendance ? <WeekChart days={data.days} /> : <Message icon={Fingerprint} title={t.noAttendance} />}
        </Panel>

        <div className="grid content-start gap-3 sm:grid-cols-2 lg:grid-cols-1">
          <Panel title={t.targetToday}>
            {data.targets.count === 0 ? (
              <p className="text-muted-foreground">{t.noTargetsToday}</p>
            ) : (
              <Link href="/targets" className="grid gap-2">
                <span className="text-4xl font-semibold">{data.targets.percent}%</span>
                <ProgressBar percent={data.targets.percent} label={t.targetToday} />
                <span className="text-sm text-muted-foreground">
                  {data.targets.completed} / {data.targets.count} {t.targetsDone}
                </span>
              </Link>
            )}
          </Panel>
          <Panel title={t.otThisMonth}>
            <p className="text-4xl font-semibold">{formatDuration(data.otMinutes)}</p>
          </Panel>
        </div>

        <Panel title={t.latestPunches} className="lg:col-span-2">
          {data.punches.length === 0 ? (
            <p className="text-muted-foreground">{t.noPunches}</p>
          ) : (
            <ul className="divide-y">
              {data.punches.map((punch) => (
                <li key={punch.id} className="flex items-center justify-between gap-3 py-2.5">
                  <span className="min-w-0">
                    <span className="block truncate font-medium">{punch.name ?? `${t.unknownPerson} ${punch.deviceUserId}`}</span>
                    <span className="block truncate text-sm text-muted-foreground">{punch.deviceName}</span>
                  </span>
                  <span className="shrink-0 tabular-nums">{when(punch.punchedAt)}</span>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel title={t.devices}>
          {data.devices.length === 0 ? (
            <p className="text-muted-foreground">{t.noDevices}</p>
          ) : (
            <ul className="divide-y">
              {data.devices.map((device) => {
                const Icon = device.online ? Wifi : WifiOff;
                return (
                  <li key={device.id} className="flex items-center justify-between gap-3 py-2.5">
                    <span className="min-w-0">
                      <span className="block truncate font-medium">{device.name}</span>
                      <span className="block text-sm text-muted-foreground">
                        {t.lastSeen}: {device.lastSeenAt ? when(device.lastSeenAt) : t.never}
                      </span>
                    </span>
                    <span
                      className={cn(
                        "inline-flex shrink-0 items-center gap-1.5 text-sm font-medium",
                        device.online ? "text-[#0f6b3a]" : "text-destructive",
                      )}
                    >
                      <Icon aria-hidden className="size-4" />
                      {device.online ? t.online : t.offline}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </Panel>
      </div>
    </>
  );
}
