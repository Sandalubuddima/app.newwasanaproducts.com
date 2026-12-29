import { PageHeader } from "@/components/page";
import { getI18n } from "@/i18n/server";
import { db } from "@/server/db";
import { requirePage } from "@/server/session";
import { UserDialog } from "./user-dialog";

export default async function UsersPage() {
  const me = await requirePage("users:manage");
  const [{ t }, users] = await Promise.all([
    getI18n(),
    db.user.findMany({
      select: { id: true, name: true, email: true, role: true, active: true },
      orderBy: [{ active: "desc" }, { name: "asc" }],
    }),
  ]);
  return (
    <>
      <PageHeader title={t.users}>
        <UserDialog />
      </PageHeader>
      <ul className="divide-y rounded-xl border bg-card">
        {users.map((user) => (
          <li key={user.id} className="flex items-center justify-between gap-3 p-4">
            <div className="min-w-0">
              <p className="font-medium break-words">{user.name}</p>
              <p className="truncate text-sm text-muted-foreground">{user.email}</p>
              <p className="text-sm">
                {t[`role_${user.role}`]}
                {user.id === me.id && ` · ${t.you}`}
                {!user.active && ` · ${t.inactive}`}
              </p>
            </div>
            {user.id !== me.id && <UserDialog user={user} />}
          </li>
        ))}
      </ul>
    </>
  );
}
