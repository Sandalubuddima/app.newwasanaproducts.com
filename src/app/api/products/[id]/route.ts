import { route } from "@/server/api";
import { audit } from "@/server/audit";
import { db } from "@/server/db";
import { productSchema } from "@/server/schemas";

export const PUT = route("targets:write", productSchema, ({ user, input, id }) =>
  db.$transaction(async (tx) => {
    const before = await tx.product.findUniqueOrThrow({ where: { id } });
    const after = await tx.product.update({ where: { id }, data: input });
    await audit(tx, user, { action: "update", entity: "product", entityId: id, label: after.name, before, after });
  }),
);
