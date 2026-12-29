"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { TextField, text } from "@/components/form";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/i18n/client";

export function LoginForm() {
  const { t } = useI18n();
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function signIn(form: FormData) {
    setPending(true);
    setError(null);
    try {
      const response = await fetch("/api/auth/sign-in/email", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: text(form, "email").trim(), password: text(form, "password") }),
      });
      if (response.ok) {
        router.replace("/");
        router.refresh();
        return;
      }
      setError(
        response.status === 429
          ? t.tooManyTries
          : response.status === 403
            ? t.loginDisabled
            : response.status < 500
              ? t.loginFailed
              : t.error_server,
      );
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
        void signIn(new FormData(event.currentTarget));
      }}
    >
      <TextField label={t.email} name="email" type="email" autoComplete="username" required />
      <TextField
        label={t.password}
        name="password"
        type={showPassword ? "text" : "password"}
        autoComplete="current-password"
        required
      />
      <label className="flex min-h-11 items-center gap-3">
        <input
          type="checkbox"
          className="size-5 accent-primary"
          checked={showPassword}
          onChange={(event) => setShowPassword(event.target.checked)}
        />
        {t.showPassword}
      </label>
      {error && (
        <p role="alert" className="rounded-lg bg-destructive/10 px-3 py-2 text-destructive">
          {error}
        </p>
      )}
      <Button type="submit" size="lg" disabled={pending}>
        {t.signIn}
      </Button>
    </form>
  );
}
