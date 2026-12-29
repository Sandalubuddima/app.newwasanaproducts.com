import { redirect } from "next/navigation";
import { Brand } from "@/components/brand";
import { LanguageToggle } from "@/components/language-toggle";
import { getI18n } from "@/i18n/server";
import { currentUser } from "@/server/session";
import { LoginForm } from "./login-form";

export default async function LoginPage() {
  if (await currentUser()) redirect("/");
  const { t } = await getI18n();
  return (
    <main className="flex min-h-dvh flex-col bg-primary">
      <div className="h-2 bg-accent" />
      <div className="m-auto grid w-full max-w-md gap-6 px-4 py-8">
        <div className="text-primary-foreground">
          <Brand t={t} />
        </div>
        <div className="grid gap-6 rounded-xl bg-card p-5 sm:p-7">
          <h1 className="text-2xl font-semibold">{t.signIn}</h1>
          <LoginForm />
        </div>
        <div className="justify-self-center">
          <LanguageToggle />
        </div>
      </div>
    </main>
  );
}
