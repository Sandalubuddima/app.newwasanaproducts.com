import { SearchX } from "lucide-react";
import Link from "next/link";
import { Message } from "@/components/message";
import { buttonVariants } from "@/components/ui/button";
import { getI18n } from "@/i18n/server";

export default async function NotFound() {
  const { t } = await getI18n();
  return (
    <main className="grid min-h-[70dvh] place-items-center">
      <Message icon={SearchX} title={t.notFoundTitle} as="h1">
        <p className="text-muted-foreground">{t.notFoundHelp}</p>
        <Link href="/" className={buttonVariants()}>
          {t.goHome}
        </Link>
      </Message>
    </main>
  );
}
