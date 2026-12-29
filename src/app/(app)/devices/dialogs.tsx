"use client";

import { Copy, KeyRound, Pencil, Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { ConfirmButton } from "@/components/confirm-button";
import { CheckField, FormDialog, text, TextField } from "@/components/form";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useI18n } from "@/i18n/client";

type DeviceInfo = { id: string; name: string; active: boolean };

export function DeviceDialog({ device }: { device?: DeviceInfo }) {
  const { t } = useI18n();
  return (
    <FormDialog
      title={device ? t.editDevice : t.addDevice}
      trigger={device ? <Button variant="outline" size="sm" aria-label={`${t.edit}: ${device.name}`} /> : <Button />}
      triggerContent={
        device ? (
          <>
            <Pencil aria-hidden />
            {t.edit}
          </>
        ) : (
          <>
            <Plus aria-hidden />
            {t.addDevice}
          </>
        )
      }
      method={device ? "PUT" : "POST"}
      url={device ? `/api/devices/${device.id}` : "/api/devices"}
      toBody={(form) => ({
        name: text(form, "name"),
        ...(device ? { active: form.has("active") } : { serial: text(form, "serial") }),
      })}
    >
      <TextField label={t.name} name="name" defaultValue={device?.name} required maxLength={60} />
      {!device && <TextField label={t.serial} name="serial" required maxLength={60} autoComplete="off" />}
      {device && <CheckField label={t.active} name="active" defaultChecked={device.active} />}
    </FormDialog>
  );
}

/** Creates a key and shows it once. Closing the dialog forgets it. */
export function CreateKeyButton({ device, hasKey }: { device: DeviceInfo; hasKey: boolean }) {
  const { t } = useI18n();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [key, setKey] = useState<string | null>(null);
  const action = hasKey ? t.replaceKey : t.createKey;

  async function create() {
    setPending(true);
    try {
      const response = await fetch(`/api/devices/${device.id}/key`, { method: "POST" });
      if (!response.ok) throw new Error(String(response.status));
      setKey(((await response.json()) as { key: string }).key);
    } catch {
      toast.error(t.error_server);
    }
    setPending(false);
  }

  function change(next: boolean) {
    setOpen(next);
    if (!next && key) {
      setKey(null);
      router.refresh();
    }
  }

  return (
    <Dialog open={open} onOpenChange={change} disablePointerDismissal={key !== null}>
      <DialogTrigger render={<Button variant={hasKey ? "outline" : "default"} size="sm" />}>
        <KeyRound aria-hidden />
        {action}
      </DialogTrigger>
      <DialogContent>
        <DialogHeader className="pr-10">
          <DialogTitle className="leading-snug">
            {action} · {device.name}
          </DialogTitle>
          <DialogDescription>{key ? t.keyOnce : hasKey ? t.replaceKeyHelp : t.createKeyHelp}</DialogDescription>
        </DialogHeader>
        {key && (
          <Input readOnly value={key} aria-label={t.key} className="font-mono" onFocus={(event) => event.target.select()} />
        )}
        <DialogFooter>
          <Button variant="outline" onClick={() => change(false)} disabled={pending}>
            {key ? t.close : t.cancel}
          </Button>
          {key ? (
            <Button
              onClick={() =>
                navigator.clipboard.writeText(key).then(
                  () => toast.success(t.copied),
                  () => toast.error(t.copyFailed),
                )
              }
            >
              <Copy aria-hidden />
              {t.copy}
            </Button>
          ) : (
            <Button onClick={() => void create()} disabled={pending}>
              {action}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function RevokeKeyButton({ device }: { device: DeviceInfo }) {
  const { t } = useI18n();
  return (
    <ConfirmButton
      trigger={<Button variant="destructive" size="sm" />}
      title={`${t.revokeKey} · ${device.name}`}
      description={t.revokeKeyHelp}
      confirmLabel={t.revokeKey}
      doneMessage={t.saved}
      method="DELETE"
      url={`/api/devices/${device.id}/key`}
    >
      {t.revokeKey}
    </ConfirmButton>
  );
}

export function SendAllButton({ device }: { device: DeviceInfo }) {
  const { t } = useI18n();
  return (
    <ConfirmButton
      trigger={<Button variant="outline" size="sm" />}
      title={`${t.sendAll} · ${device.name}`}
      description={t.sendAllHelp}
      confirmLabel={t.sendAll}
      doneMessage={t.queued}
      destructive={false}
      method="POST"
      url={`/api/devices/${device.id}/sync`}
    >
      {t.sendAll}
    </ConfirmButton>
  );
}
