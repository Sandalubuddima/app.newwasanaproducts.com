import { route } from "@/server/api";
import { audit } from "@/server/audit";
import { db } from "@/server/db";
import { hashDeviceKey, newDeviceKey } from "@/server/device-api";

/** Creates a key, replacing any earlier one. This response is the only time the key is visible. */
export const POST = route("devices:manage", null, async ({ user, id }) => {
  const key = newDeviceKey();
  await db.$transaction(async (tx) => {
    const device = await tx.device.update({
      where: { id },
      data: { keyHash: hashDeviceKey(key), keyCreatedAt: new Date() },
    });
    await audit(tx, user, { action: "create_key", entity: "device", entityId: id, label: device.name });
  });
  return Response.json({ key }, { headers: { "Cache-Control": "no-store" } });
});

export const DELETE = route("devices:manage", null, ({ user, id }) =>
  db.$transaction(async (tx) => {
    const device = await tx.device.update({ where: { id }, data: { keyHash: null, keyCreatedAt: null } });
    await audit(tx, user, { action: "revoke_key", entity: "device", entityId: id, label: device.name });
  }),
);
