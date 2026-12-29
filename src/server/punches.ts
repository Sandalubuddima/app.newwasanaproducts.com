import type { z } from "zod";
import { ApiError } from "./api-error";
import { attendanceTransaction, recalculateForPunches, recalculateSinceFirstPunch } from "./attendance";
import { audit, type Actor } from "./audit";
import type { linkSchema, reviewSchema } from "./schemas";

/** Gives a device user ID to an employee, as well as the one they already have. */
export function linkDeviceUser(actor: Actor, { deviceUserId, employeeId }: z.output<typeof linkSchema>) {
  return attendanceTransaction(async (tx) => {
    const employee = await tx.employee.findUniqueOrThrow({ where: { id: employeeId } });
    if (await tx.employee.findUnique({ where: { deviceUserId } })) throw new ApiError("duplicate", ["deviceUserId"]);
    await tx.deviceUserLink.create({ data: { deviceUserId, employeeId } });
    await recalculateSinceFirstPunch(tx, employeeId, deviceUserId);
    await audit(tx, actor, {
      action: "link",
      entity: "employee",
      entityId: employeeId,
      label: `${employee.employeeNo} ${employee.name} · ${deviceUserId}`,
    });
  });
}

export function unlinkDeviceUser(actor: Actor, deviceUserId: string) {
  return attendanceTransaction(async (tx) => {
    const { employee } = await tx.deviceUserLink.delete({ where: { deviceUserId }, include: { employee: true } });
    await recalculateSinceFirstPunch(tx, employee.id, deviceUserId);
    await audit(tx, actor, {
      action: "unlink",
      entity: "employee",
      entityId: employee.id,
      label: `${employee.employeeNo} ${employee.name} · ${deviceUserId}`,
    });
  });
}

/** Decides whether flagged punches count. The punches themselves are never changed. */
export function reviewPunches(actor: Actor, { punchIds, accepted }: z.output<typeof reviewSchema>) {
  return attendanceTransaction(async (tx) => {
    const ids = [...new Set(punchIds)];
    const punches = await tx.punchEvent.findMany({ where: { id: { in: ids }, flag: { not: null }, review: null } });
    if (punches.length !== ids.length) throw new ApiError("notFound");
    await tx.punchReview.createMany({ data: ids.map((punchEventId) => ({ punchEventId, accepted, byUserId: actor.id })) });
    if (accepted) await recalculateForPunches(tx, punches, new Date());
    for (const punch of punches) {
      await audit(tx, actor, {
        action: accepted ? "accept" : "ignore",
        entity: "punch",
        entityId: punch.id,
        label: punch.deviceUserId,
        after: { punchedAt: punch.punchedAt, flag: punch.flag },
      });
    }
  });
}
