"use client";

import { RefreshCw } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/i18n/client";
import { sendJson } from "@/lib/request";
import { cn } from "@/lib/utils";

export function RecalculateButton(props: { from: string; to: string; employeeId?: string }) {
  const { t } = useI18n();
  const router = useRouter();
  const [pending, setPending] = useState(false);
  return (
    <Button
      variant="outline"
      className="bg-card"
      disabled={pending}
      onClick={async () => {
        setPending(true);
        const result = await sendJson(t, "POST", "/api/attendance/recalculate", props);
        setPending(false);
        if (!result.ok) return void toast.error(result.message);
        toast.success(t.recalculated);
        router.refresh();
      }}
    >
      <RefreshCw aria-hidden className={cn(pending && "animate-spin")} />
      {t.recalculate}
    </Button>
  );
}
