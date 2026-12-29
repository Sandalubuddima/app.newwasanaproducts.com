import { route } from "@/server/api";
import { audit } from "@/server/audit";
import { db } from "@/server/db";
import { newDeviceSchema } from "@/server/schemas";

export const POST = route("devices:manage", newDeviceSchema, ({ user, input }) =>
  db.$transaction(async (tx) => {
    const device = await tx.device.create({ data: input });
    await audit(tx, user, { action: "create", entity: "device", entityId: device.id, label: device.name, after: input });
    return { id: device.id };
  }),
);
