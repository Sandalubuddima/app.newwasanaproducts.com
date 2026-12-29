"use client";

import { LogOut } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/i18n/client";
import { sendJson } from "@/lib/request";

export function SignOutButton() {
  const { t } = useI18n();
  const router = useRouter();
  const [pending, setPending] = useState(false);
  return (
    <Button
      variant="outline"
      className="text-foreground"
      disabled={pending}
      onClick={async () => {
        setPending(true);
        const result = await sendJson(t, "POST", "/api/auth/sign-out", {});
        if (result.ok) {
          router.replace("/login");
          router.refresh(); // Clears this user's cached pages.
          return;
        }
        setPending(false);
        toast.error(result.message);
      }}
    >
      <LogOut aria-hidden />
      {t.signOut}
    </Button>
  );
}
