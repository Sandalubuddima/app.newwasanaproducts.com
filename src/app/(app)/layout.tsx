import { Brand } from "@/components/brand";
import { LanguageToggle } from "@/components/language-toggle";
import { BottomNav, Sidebar } from "@/components/navigation";
import { SignOutButton } from "@/components/sign-out-button";
import { getI18n } from "@/i18n/server";
import { requirePage } from "@/server/session";

export default async function AppLayout({ children }: LayoutProps<"/">) {
  const [user, { t }] = await Promise.all([requirePage(), getI18n()]);
  return (
    <div className="lg:grid lg:grid-cols-[16rem_1fr]">
      <aside className="sticky top-0 hidden h-dvh flex-col gap-6 overflow-y-auto bg-primary p-4 text-primary-foreground lg:flex print:hidden">
        <Brand t={t} />
        <Sidebar role={user.role} />
        <div className="mt-auto grid gap-3">
          <div className="text-sm">
            <p className="truncate font-medium">{user.name}</p>
            <p className="opacity-80">{t[`role_${user.role}`]}</p>
          </div>
          <LanguageToggle />
          <SignOutButton />
        </div>
      </aside>
      <div className="min-w-0">
        <header className="flex items-center justify-between gap-2 bg-primary px-4 py-2 text-primary-foreground lg:hidden print:hidden">
          <Brand t={t} />
          <LanguageToggle />
        </header>
        <main className="mx-auto max-w-7xl px-4 pt-5 pb-28 lg:px-8 lg:pt-8 lg:pb-10">{children}</main>
      </div>
      <BottomNav role={user.role} />
    </div>
  );
}
