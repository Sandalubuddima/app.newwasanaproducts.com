"use client";

import { useRouter } from "next/navigation";
import { useState, type ReactElement, type ReactNode } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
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
};

/** Asks first, then calls our API and refreshes the page. */
export function ConfirmButton({ trigger, children, title, description, confirmLabel, doneMessage, method, url, body, destructive = true }: Props) {
  const { t } = useI18n();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);

  async function confirm() {
    setPending(true);
    const result = await sendJson(t, method, url, body);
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
        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)} disabled={pending}>
            {t.cancel}
          </Button>
          <Button variant={destructive ? "destructive" : "default"} onClick={() => void confirm()} disabled={pending}>
            {confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
