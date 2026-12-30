"use client";

import { useRouter } from "next/navigation";
import { useId, useState, type ReactElement, type ReactNode } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useI18n } from "@/i18n/client";
import { sendJson } from "@/lib/request";

type Props = {
  trigger: ReactElement;
  children: ReactNode;
  title: string;
  description: string;
  confirmLabel: string;
  doneMessage: string;
  method: "POST" | "DELETE";
  url: string;
  body?: unknown;
  /** false = nothing is lost, so the button is not red */
  destructive?: boolean;
  /** Ask for a reason and send it as `reason` */
  needsReason?: boolean;
};

/** Asks first, then calls our API and refreshes the page. */
export function ConfirmButton({ trigger, children, title, description, confirmLabel, doneMessage, method, url, body, destructive = true, needsReason = false }: Props) {
  const { t } = useI18n();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [reason, setReason] = useState("");
  const reasonId = useId();

  async function confirm() {
    setPending(true);
    const result = await sendJson(t, method, url, needsReason ? { ...(body as object), reason } : body);
    setPending(false);
    if (!result.ok) return void toast.error(result.message);
    setOpen(false);
    toast.success(doneMessage);
    router.refresh();
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={trigger}>{children}</DialogTrigger>
      <DialogContent>
        <DialogHeader className="pr-10">
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        {needsReason && (
          <div className="grid gap-1.5">
            <Label htmlFor={reasonId}>{t.reason}</Label>
            <Textarea id={reasonId} value={reason} onChange={(event) => setReason(event.target.value)} rows={2} maxLength={500} />
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)} disabled={pending}>
            {t.cancel}
          </Button>
          <Button variant={destructive ? "destructive" : "default"} onClick={() => void confirm()} disabled={pending || (needsReason && reason.trim().length < 3)}>
            {confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
