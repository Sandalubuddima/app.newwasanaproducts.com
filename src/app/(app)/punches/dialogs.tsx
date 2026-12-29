"use client";

import { Check, Link2, Unlink, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { ConfirmButton } from "@/components/confirm-button";
import { FormDialog, SelectField, text } from "@/components/form";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/i18n/client";
import { sendJson } from "@/lib/request";

type EmployeeOption = { id: string; employeeNo: string; name: string; active: boolean };

export function LinkDialog({ deviceUserId, employees }: { deviceUserId: string; employees: EmployeeOption[] }) {
  const { t } = useI18n();
  return (
    <FormDialog
      title={t.linkTitle}
      description={`${t.deviceUserId}: ${deviceUserId}`}
      trigger={<Button size="sm" aria-label={`${t.link}: ${deviceUserId}`} />}
      triggerContent={
        <>
          <Link2 aria-hidden />
          {t.link}
        </>
      }
      submitLabel={t.link}
      method="POST"
      url="/api/punches/link"
      toBody={(form) => ({ deviceUserId, employeeId: text(form, "employeeId") })}
    >
      <SelectField label={t.employees} name="employeeId" required defaultValue="">
        <option value="" disabled>
          {t.chooseEmployee}
        </option>
        {employees.map((e) => (
          <option key={e.id} value={e.id}>
            {e.employeeNo} · {e.name}
            {e.active ? "" : ` (${t.inactive})`}
          </option>
        ))}
      </SelectField>
    </FormDialog>
  );
}

export function UnlinkButton({ deviceUserId, label }: { deviceUserId: string; label: string }) {
  const { t } = useI18n();
  return (
    <ConfirmButton
      trigger={<Button variant="ghost" size="icon" aria-label={`${t.unlink}: ${label}`} />}
      title={t.unlinkConfirm}
      description={label}
      confirmLabel={t.unlink}
      doneMessage={t.saved}
      method="DELETE"
      url="/api/punches/link"
      body={{ deviceUserId }}
    >
      <Unlink aria-hidden className="text-destructive" />
    </ConfirmButton>
  );
}

export function ReviewButtons({ punchIds }: { punchIds: string[] }) {
  const { t } = useI18n();
  const router = useRouter();
  const [pending, setPending] = useState(false);

  async function decide(accepted: boolean) {
    setPending(true);
    const result = await sendJson(t, "POST", "/api/punches/review", { punchIds, accepted });
    setPending(false);
    if (!result.ok) return void toast.error(result.message);
    toast.success(t.saved);
    router.refresh();
  }

  return (
    <div className="flex flex-wrap gap-2">
      <Button size="sm" variant="outline" disabled={pending} onClick={() => void decide(true)}>
        <Check aria-hidden />
        {t.accept}
      </Button>
      <Button size="sm" variant="outline" disabled={pending} onClick={() => void decide(false)}>
        <X aria-hidden />
        {t.ignore}
      </Button>
    </div>
  );
}
