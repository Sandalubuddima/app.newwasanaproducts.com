import { route } from "@/server/api";
import { audit } from "@/server/audit";
import { db } from "@/server/db";
import { newUserSchema } from "@/server/schemas";
import { createUser } from "@/server/users";

export const POST = route("users:manage", newUserSchema, ({ user, input }) =>
  db.$transaction(async (tx) => {
    const created = await createUser(tx, input);
    await audit(tx, user, {
      action: "create",
      entity: "user",
      entityId: created.id,
      label: created.email,
      after: { name: created.name, email: created.email, role: created.role },
    });
    return { id: created.id };
  }),
);
