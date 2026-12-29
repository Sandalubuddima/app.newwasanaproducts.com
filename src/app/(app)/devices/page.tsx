import { CircleCheck, CircleDashed, Fingerprint, TriangleAlert, Wifi, WifiOff } from "lucide-react";
import { AutoRefresh } from "@/components/auto-refresh";
import { Message } from "@/components/message";
import { PiStatus } from "@/components/pi-status";
import { PageHeader } from "@/components/page";
import type { Dictionary } from "@/i18n";
import { shortDate } from "@/i18n/format";
import { getI18n } from "@/i18n/server";
import { cn } from "@/lib/utils";
import { db } from "@/server/db";
import { requirePage } from "@/server/session";
import { DEVICE_PROBLEMS, isClockOff, isDeviceOnline } from "@/services/devices";
import { colomboDate, colomboTime, formatDuration } from "@/services/time";
import { CreateKeyButton, DeviceDialog, RevokeKeyButton, SendAllButton } from "./dialogs";

/** 200 → "3 min", 7500 → "2:05 h", larger → "12 days" */
function offsetText(seconds: number, t: Dictionary): string {
  const minutes = Math.floor(Math.abs(seconds) / 60);
  if (minutes < 60) return `${minutes} ${t.minutesShort}`;
  if (minutes < 48 * 60) return `${formatDuration(minutes)} ${t.hoursShort}`;
  return `${Math.floor(minutes / 1440)} ${t.days}`;
}

function Warning({ title, children }: { title: string; children: string }) {
  return (
    <div role="alert" className="flex gap-3 rounded-lg bg-accent px-3 py-2.5 text-accent-foreground">
      <TriangleAlert aria-hidden className="mt-0.5 size-5 shrink-0" />
      <div>
        <p className="font-semibold">{title}</p>
        <p className="text-sm">{children}</p>
      </div>
    </div>
  );
}

function Clock({ offset, t }: { offset: number | null; t: Dictionary }) {
  if (offset !== null && isClockOff(offset)) {
    return (
      <Warning title={`${offset > 0 ? t.clockAhead : t.clockBehind} ${offsetText(offset, t)}`}>{t.clockFix}</Warning>
    );
  }
  const Icon = offset === null ? CircleDashed : CircleCheck;
  return (
    <p className="flex items-center gap-2 text-sm text-muted-foreground">
      <Icon aria-hidden className="size-4" />
      {offset === null ? t.clockUnknown : t.clockOk}
    </p>
  );
}

export default async function DevicesPage() {
  await requirePage("devices:manage");
  const [{ t, lang }, devices] = await Promise.all([
    getI18n(),
    db.device.findMany({ orderBy: [{ active: "desc" }, { name: "asc" }], omit: { keyHash: true } }),
  ]);
  const now = new Date();
  const when = (value: Date) => `${shortDate(colomboDate(value), lang)} ${colomboTime(value)}`;
  return (
    <>
      <AutoRefresh />
      <PageHeader title={t.devices}>
        <DeviceDialog />
      </PageHeader>
      {devices.length === 0 ? (
        <Message icon={Fingerprint} title={t.noDevicesYet} />
      ) : (
        <ul className="grid gap-3 lg:grid-cols-2">
          {devices.map((device) => {
            const online = isDeviceOnline(device.lastSeenAt, now);
            const Icon = online ? Wifi : WifiOff;
            const info = { id: device.id, name: device.name, active: device.active };
            // Revoking clears keyCreatedAt together with the hash.
            const hasKey = device.keyCreatedAt !== null;
            return (
              <li key={device.id} className={cn("grid content-start gap-3 rounded-xl border bg-card p-4", !device.active && "bg-muted")}>
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h2 className="font-semibold break-words">{device.name}</h2>
                    <p className="text-sm break-words text-muted-foreground">
                      {t.serial}: {device.serial}
                    </p>
                  </div>
                  <span
                    className={cn(
                      "inline-flex shrink-0 items-center gap-1.5 text-sm font-medium",
                      !device.active ? "text-muted-foreground" : online ? "text-[#0f6b3a]" : "text-destructive",
                    )}
                  >
                    {device.active && <Icon aria-hidden className="size-4" />}
                    {!device.active ? t.inactive : online ? t.online : t.offline}
                  </span>
                </div>
                <p className="text-sm">
                  {t.lastSeen}: {device.lastSeenAt ? when(device.lastSeenAt) : t.never}
                  <br />
                  {hasKey ? `${t.keyActive}: ${when(device.keyCreatedAt!)}` : t.noKey}
                </p>
                <Clock offset={device.clockOffsetSeconds} t={t} />
                {DEVICE_PROBLEMS.filter((p) => device.problems.includes(p)).map((p) => (
                  <Warning key={p} title={t[`problem_${p}`]}>
                    {t[`problemHelp_${p}`]}
                  </Warning>
                ))}
                {device.active && hasKey && <PiStatus devices={[device]} t={t} showOnline />}
                <div className="flex flex-wrap gap-2">
                  <CreateKeyButton device={info} hasKey={hasKey} />
                  {hasKey && <RevokeKeyButton device={info} />}
                  <DeviceDialog device={info} />
                  {device.active && <SendAllButton device={info} />}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
