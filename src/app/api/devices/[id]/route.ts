import { route } from "@/server/api";
import { audit } from "@/server/audit";
import { db } from "@/server/db";
import { deviceSchema } from "@/server/schemas";

export const PUT = route("devices:manage", deviceSchema, ({ user, input, id }) =>
  db.$transaction(async (tx) => {
    const select = { name: true, active: true } as const;
    const before = await tx.device.findUniqueOrThrow({ where: { id }, select });
    const after = await tx.device.update({ where: { id }, data: input, select });
    await audit(tx, user, { action: "update", entity: "device", entityId: id, label: after.name, before, after });
  }),
);
