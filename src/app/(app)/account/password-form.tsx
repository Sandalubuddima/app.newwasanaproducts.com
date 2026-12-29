"use client";

import { useState } from "react";
import { toast } from "sonner";
import { text, TextField } from "@/components/form";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/i18n/client";

export function PasswordForm() {
  const { t } = useI18n();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function change(form: HTMLFormElement) {
    const data = new FormData(form);
    setPending(true);
    setError(null);
    try {
      const response = await fetch("/api/auth/change-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          currentPassword: text(data, "currentPassword"),
          newPassword: text(data, "newPassword"),
          revokeOtherSessions: true,
        }),
      });
      if (response.ok) {
        form.reset();
        toast.success(t.passwordChanged);
      } else {
        setError(response.status === 400 ? t.wrongPassword : response.status === 429 ? t.tooManyTries : t.error_server);
      }
    } catch {
      setError(t.error_network);
    }
    setPending(false);
  }

  return (
    <form
      method="post"
      className="grid gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        void change(event.currentTarget);
      }}
    >
      <TextField label={t.currentPassword} name="currentPassword" type="password" autoComplete="current-password" required />
      <TextField label={t.newPassword} name="newPassword" type="password" autoComplete="new-password" required minLength={10} maxLength={128} help={t.passwordHelp} />
      {error && (
        <p role="alert" className="rounded-lg bg-destructive/10 px-3 py-2 text-destructive">
          {error}
        </p>
      )}
      <Button type="submit" disabled={pending}>
        {t.changePassword}
      </Button>
    </form>
  );
}
