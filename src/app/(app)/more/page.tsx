import { MoreLinks } from "@/components/navigation";
import { PageHeader } from "@/components/page";
import { SignOutButton } from "@/components/sign-out-button";
import { getI18n } from "@/i18n/server";
import { requirePage } from "@/server/session";

export default async function MorePage() {
  const [user, { t }] = await Promise.all([requirePage(), getI18n()]);
  return (
    <>
      <PageHeader title={t.more} />
      <div className="grid gap-4">
        <MoreLinks role={user.role} />
        <p>
          <span className="font-medium">{user.name}</span>{" "}
          <span className="text-muted-foreground">· {t[`role_${user.role}`]}</span>
        </p>
        <SignOutButton />
      </div>
    </>
  );
}
