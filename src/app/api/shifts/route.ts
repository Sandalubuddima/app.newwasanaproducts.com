import { route } from "@/server/api";
import { audit } from "@/server/audit";
import { db } from "@/server/db";
import { shiftSchema } from "@/server/schemas";

export const POST = route("shifts:write", shiftSchema, ({ user, input }) =>
  db.$transaction(async (tx) => {
    const shift = await tx.shift.create({ data: input });
    await audit(tx, user, { action: "create", entity: "shift", entityId: shift.id, label: shift.name, after: shift });
    return { id: shift.id };
  }),
);
