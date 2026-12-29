"use client";

import { CircleAlert } from "lucide-react";
import { useEffect } from "react";
import { Message } from "@/components/message";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/i18n/client";

export default function ErrorPage({ error, retry }: { error: unknown; retry: () => void }) {
  const { t } = useI18n();
  useEffect(() => console.error(error), [error]);
  return (
    <Message icon={CircleAlert} title={t.errorTitle} as="h1">
      <p className="text-muted-foreground">{t.errorHelp}</p>
      <Button onClick={() => retry()}>{t.retry}</Button>
    </Message>
  );
}
