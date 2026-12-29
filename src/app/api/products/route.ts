import { route } from "@/server/api";
import { audit } from "@/server/audit";
import { db } from "@/server/db";
import { productSchema } from "@/server/schemas";

export const POST = route("targets:write", productSchema, ({ user, input }) =>
  db.$transaction(async (tx) => {
    const product = await tx.product.create({ data: input });
    await audit(tx, user, { action: "create", entity: "product", entityId: product.id, label: product.name, after: product });
    return { id: product.id };
  }),
);
