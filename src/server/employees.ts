import type { z } from "zod";
import { addDays, colomboDate, toDbDate } from "@/services/time";
import { attendanceTransaction, backfillBeforeShiftChange, recalculate } from "./attendance";
import { audit, type Actor } from "./audit";
import { ApiError } from "./api-error";
import { db } from "./db";
import type { employeeSchema } from "./schemas";

type EmployeeInput = z.output<typeof employeeSchema>;

const label = (e: { employeeNo: string; name: string }) => `${e.employeeNo} ${e.name}`;

export async function createEmployee(actor: Actor, input: EmployeeInput) {
  const { employeeNo, deviceUserId, name, nic, phone, job, active, shiftId } = input;
  const today = colomboDate(new Date());
  return attendanceTransaction(async (tx) => {
    const employee = await tx.employee.create({
      data: {
        employeeNo, deviceUserId, name, nic, phone, job, active, shiftId,
        joinDate: toDbDate(input.joinDate),
        inactiveSince: active ? null : toDbDate(today),
      },
    });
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

export async function updateEmployee(actor: Actor, id: string, input: EmployeeInput) {
  const { shiftFrom, joinDate, ...data } = input;
  const today = colomboDate(new Date());
  const current = await db.employee.findUnique({ where: { id } });
  if (!current) throw new ApiError("notFound");
  const shiftChanged = current.shiftId !== input.shiftId;
  if (shiftChanged) await backfillBeforeShiftChange(id);

  return attendanceTransaction(async (tx) => {
    const before = await tx.employee.findUniqueOrThrow({ where: { id } });
    const inactiveSince = input.active ? null : (before.inactiveSince ?? toDbDate(today));
    const after = await tx.employee.update({
      where: { id },
      data: { ...data, joinDate: toDbDate(joinDate), inactiveSince },
    });
    await tx.dailyAttendance.deleteMany({ where: { employeeId: id, date: { lt: toDbDate(joinDate) } } });
    if (shiftChanged) {
      await recalculate(tx, { from: shiftFrom ?? today, to: today, employeeIds: [id], useCurrentShift: true });
    }
    // Open days may have changed because of a new device user ID, join date or active state.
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
