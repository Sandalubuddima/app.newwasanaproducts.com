import { PageHeader, Panel } from "@/components/page";
import { getI18n } from "@/i18n/server";
import { requirePage } from "@/server/session";
import { PasswordForm } from "./password-form";

export default async function AccountPage() {
  const [user, { t }] = await Promise.all([requirePage(), getI18n()]);
  return (
    <>
      <PageHeader title={t.account} />
      <div className="grid max-w-lg gap-4">
        <Panel>
          <p className="font-medium">{user.name}</p>
          <p className="truncate text-muted-foreground">{user.email}</p>
          <p className="text-muted-foreground">{t[`role_${user.role}`]}</p>
        </Panel>
        <Panel title={t.changePassword}>
          <PasswordForm />
        </Panel>
      </div>
    </>
  );
}
