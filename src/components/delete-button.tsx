"use client";

import { Trash2 } from "lucide-react";
import { ConfirmButton } from "@/components/confirm-button";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/i18n/client";

export function DeleteButton({ url, label }: { url: string; label: string }) {
  const { t } = useI18n();
  return (
    <ConfirmButton
      trigger={<Button variant="ghost" size="icon" aria-label={`${t.delete}: ${label}`} />}
      title={t.deleteConfirm}
      description={label}
      confirmLabel={t.delete}
      doneMessage={t.deleted}
      method="DELETE"
      url={url}
    >
      <Trash2 aria-hidden className="text-destructive" />
    </ConfirmButton>
  );
}
