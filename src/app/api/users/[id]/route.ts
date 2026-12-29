import { route } from "@/server/api";
import { ApiError } from "@/server/api-error";
import { audit } from "@/server/audit";
import { db } from "@/server/db";
import { userSchema } from "@/server/schemas";
import { setPassword } from "@/server/users";

export const PUT = route("users:manage", userSchema, ({ user, input, id }) => {
  const { password, ...data } = input;
  // Owners cannot lock themselves out, so there is always at least one active owner.
  if (id === user.id && (!data.active || data.role !== "OWNER" || password)) throw new ApiError("ownAccount");

  return db.$transaction(async (tx) => {
    const select = { name: true, email: true, role: true, active: true } as const;
    const before = await tx.user.findUniqueOrThrow({ where: { id }, select });
    const after = await tx.user.update({ where: { id }, data, select });
    if (password) await setPassword(tx, id, password);
    if (password || !after.active || after.role !== before.role) await tx.session.deleteMany({ where: { userId: id } });
    await audit(tx, user, {
      action: "update",
      entity: "user",
      entityId: id,
      label: after.email,
      before,
      after: { ...after, passwordReset: Boolean(password) },
    });
  });
});
