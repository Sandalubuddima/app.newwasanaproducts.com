import { cache } from "react";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { can, type Permission, type Role } from "@/services/permissions";
import { auth } from "./auth";

export type CurrentUser = { id: string; name: string; email: string; role: Role };

/** The signed-in, active user for these request headers, or null. */
export async function getUser(requestHeaders: Headers): Promise<CurrentUser | null> {
  const session = await auth.api.getSession({ headers: requestHeaders });
  if (!session?.user.active) return null;
  const { id, name, email, role } = session.user;
  return { id, name, email, role: role as Role };
}

export const currentUser = cache(async () => getUser(await headers()));

/** Every page calls this; the layout alone is not a security check. */
export async function requirePage(permission: Permission = "view"): Promise<CurrentUser> {
  const user = await currentUser();
  if (!user) redirect("/login");
  if (!can(user.role, permission)) notFound();
  return user;
}
