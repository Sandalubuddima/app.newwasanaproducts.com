import { route } from "@/server/api";
import { audit } from "@/server/audit";
import { db } from "@/server/db";
import { queueEmployee } from "@/server/device-jobs";

/** Queues every active employee this machine does not have yet. */
export const POST = route("devices:manage", null, ({ user, id }) =>
  db.$transaction(
    async (tx) => {
      const device = await tx.device.findUniqueOrThrow({ where: { id } });
      const employees = await tx.employee.findMany({ where: { active: true }, orderBy: { employeeNo: "asc" } });
      for (const employee of employees) await queueEmployee(tx, employee, { deviceId: id });
      await audit(tx, user, { action: "resend", entity: "device", entityId: id, label: device.name });
    },
    { timeout: 30_000 },
  ),
);
