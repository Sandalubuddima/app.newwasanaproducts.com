import { CircleCheck, WifiOff } from "lucide-react";
import type { MachineState } from "@/generated/prisma/enums";
import type { Dictionary } from "@/i18n";
import { cn } from "@/lib/utils";
import { isPiOnline } from "@/services/devices";

type PiDevice = { id: string; name: string; piSeenAt: Date | null; machineState: MachineState };

function problem({ piSeenAt, machineState }: PiDevice, t: Dictionary): string | null {
  if (!piSeenAt) return t.piNever;
  if (!isPiOnline(piSeenAt, new Date())) return t.piOffline;
  if (machineState === "OFFLINE") return t.machineOffline;
  if (machineState === "LOGIN_FAILED") return t.machineLogin;
  return null;
}

/** Says why changes are not reaching a machine. Silent when all is well, unless `showOnline`. */
export function PiStatus({ devices, t, showOnline, className }: { devices: PiDevice[]; t: Dictionary; showOnline?: boolean; className?: string }) {
  return devices.map((device) => {
    const message = problem(device, t);
    if (!message && !showOnline) return null;
    return message ? (
      <p key={device.id} role="status" className={cn("flex gap-3 rounded-lg bg-accent px-3 py-2.5 text-sm text-accent-foreground", className)}>
        <WifiOff aria-hidden className="mt-0.5 size-5 shrink-0" />
        <span>
          {devices.length > 1 && <strong>{device.name}: </strong>}
          {message}
        </span>
      </p>
    ) : (
      <p key={device.id} className={cn("flex items-center gap-2 text-sm text-muted-foreground", className)}>
        <CircleCheck aria-hidden className="size-4" />
        {t.piOnline}
      </p>
    );
  });
}
