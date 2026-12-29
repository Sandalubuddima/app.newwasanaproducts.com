"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { LANG_COOKIE, type Lang } from "@/i18n";
import { useI18n } from "@/i18n/client";
import { cn } from "@/lib/utils";

const OPTIONS: { value: Lang; label: string }[] = [
  { value: "si", label: "සිංහල" },
  { value: "en", label: "English" },
];

function saveLanguage(value: Lang) {
  document.cookie = `${LANG_COOKIE}=${value}; path=/; max-age=31536000; samesite=lax`;
}

export function LanguageToggle() {
  const { lang, t } = useI18n();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  return (
    <div role="group" aria-label={t.language} className="inline-flex w-fit shrink-0 rounded-lg border bg-card p-0.5 text-foreground">
      {OPTIONS.map(({ value, label }) => (
        <button
          key={value}
          type="button"
          lang={value}
          aria-pressed={lang === value}
          disabled={pending}
          onClick={() => {
            saveLanguage(value);
            startTransition(() => router.refresh());
          }}
          className={cn(
            "min-h-10 rounded-md px-2.5 text-sm font-medium outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
            lang === value && "bg-primary text-primary-foreground",
          )}
        >
          {label}
        </button>
      ))}
    </div>
  );
}
