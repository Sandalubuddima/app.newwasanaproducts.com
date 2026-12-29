import type { z } from "zod";
import { can, type Role } from "@/services/permissions";
import { addDays, colomboDate, toDbDate } from "@/services/time";
import { attendanceTransaction, backfillBeforeShiftChange, recalculate, recalculateSinceFirstPunch } from "./attendance";
import { audit, type Actor } from "./audit";
import { ApiError } from "./api-error";
import { db, type Tx } from "./db";
import { belongsToSomeoneElse, newDeviceUserId, queueEmployee, queueOldIdRemoval, resendEmployee } from "./device-jobs";
import type { employeeSchema } from "./schemas";

type EmployeeInput = z.output<typeof employeeSchema>;
type EmployeeActor = Actor & { role: Role };

const label = (e: { employeeNo: string; name: string }) => `${e.employeeNo} ${e.name}`;

/** Checks an ID the owner typed for a user who is already on the machine. */
async function checkLink(tx: Tx, actor: EmployeeActor, deviceUserId: string, employeeId?: string) {
  if (!can(actor.role, "devices:manage")) throw new ApiError("forbidden");
  const owner = await tx.employee.findUnique({ where: { deviceUserId } });
  const link = await tx.deviceUserLink.findUnique({ where: { deviceUserId } });
  if ((owner && owner.id !== employeeId) || (link && link.employeeId !== employeeId)) {
    throw new ApiError("duplicate", ["linkDeviceUserId"]);
  }
  if (link) await tx.deviceUserLink.delete({ where: { deviceUserId } });
}

export async function createEmployee(actor: EmployeeActor, input: EmployeeInput) {
  const { employeeNo, name, nic, phone, job, shiftId, linkDeviceUserId } = input;
  return attendanceTransaction(async (tx) => {
    if (linkDeviceUserId) await checkLink(tx, actor, linkDeviceUserId);
    const employee = await tx.employee.create({
      data: {
        employeeNo, name, nic, phone, job, shiftId,
        deviceUserId: linkDeviceUserId ?? (await newDeviceUserId(tx)),
        deviceIdLinked: Boolean(linkDeviceUserId),
        joinDate: toDbDate(input.joinDate),
      },
    });
    await queueEmployee(tx, employee);
    await audit(tx, actor, {
      action: "create",
      entity: "employee",
      entityId: employee.id,
      label: label(employee),
      after: employee,
    });
    return { id: employee.id };
  });
}

export async function updateEmployee(actor: EmployeeActor, id: string, input: EmployeeInput) {
  const { shiftFrom, joinDate, linkDeviceUserId, ...data } = input;
  const today = colomboDate(new Date());
  const current = await db.employee.findUnique({ where: { id } });
  if (!current) throw new ApiError("notFound");
  const shiftChanged = current.shiftId !== input.shiftId;
  if (shiftChanged) await backfillBeforeShiftChange(id);

  return attendanceTransaction(async (tx) => {
    const before = await tx.employee.findUniqueOrThrow({ where: { id } });
    if (linkDeviceUserId) await checkLink(tx, actor, linkDeviceUserId, id);
    const after = await tx.employee.update({
      where: { id },
      data: {
        ...data,
        joinDate: toDbDate(joinDate),
        ...(linkDeviceUserId ? { deviceUserId: linkDeviceUserId, deviceIdLinked: true } : {}),
      },
    });
    const idChanged = before.deviceUserId !== after.deviceUserId;
    if (idChanged) {
      const automatic = !before.deviceIdLinked;
      if (!automatic || !(await belongsToSomeoneElse(tx, before.deviceUserId))) {
        // Punches made with the old number still belong to this person.
        await tx.deviceUserLink.create({ data: { deviceUserId: before.deviceUserId, employeeId: id, automatic } });
      }
      if (automatic) await queueOldIdRemoval(tx, after, before.deviceUserId);
    }
    if (after.active) {
      await queueEmployee(tx, after, { force: after.deviceIdLinked && !before.deviceIdLinked });
    }

    await tx.dailyAttendance.deleteMany({ where: { employeeId: id, date: { lt: toDbDate(joinDate) } } });
    if (shiftChanged) {
      await recalculate(tx, { from: shiftFrom ?? today, to: today, employeeIds: [id], useCurrentShift: true });
    }
    if (idChanged) {
      await recalculateSinceFirstPunch(tx, id, before.deviceUserId);
      await recalculateSinceFirstPunch(tx, id, after.deviceUserId);
    }
    // Open days may have changed because of a new device user ID or join date.
    await recalculate(tx, { from: addDays(today, -1), to: today, employeeIds: [id] });
    await audit(tx, actor, {
      action: "update",
      entity: "employee",
      entityId: id,
      label: label(after),
      before,
      after: shiftChanged ? { ...after, shiftFrom: shiftFrom ?? today } : after,
    });
  });
}

/** Turns an employee off (removed from the machine, history kept) or on again. */
export async function setEmployeeActive(actor: Actor, id: string, active: boolean) {
  const today = colomboDate(new Date());
  return attendanceTransaction(async (tx) => {
    const before = await tx.employee.findUniqueOrThrow({ where: { id } });
    if (before.active === active) return;
    const after = await tx.employee.update({
      where: { id },
      data: { active, inactiveSince: active ? null : toDbDate(today) },
    });
    await queueEmployee(tx, after);
    await recalculate(tx, { from: addDays(today, -1), to: today, employeeIds: [id] });
    await audit(tx, actor, {
      action: "update",
      entity: "employee",
      entityId: id,
      label: label(after),
      before: { active: before.active },
      after: { active },
    });
  });
}

export function resend(actor: Actor, id: string) {
  return db.$transaction(async (tx) => {
    const employee = await resendEmployee(tx, id);
    await audit(tx, actor, { action: "resend", entity: "employee", entityId: id, label: label(employee) });
  });
}
