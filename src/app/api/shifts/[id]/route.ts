import { route } from "@/server/api";
import { attendanceTransaction, recalculate } from "@/server/attendance";
import { audit } from "@/server/audit";
import { shiftSchema } from "@/server/schemas";
import { addDays, colomboDate } from "@/services/time";

export const PUT = route("shifts:write", shiftSchema, ({ user, input, id }) =>
  attendanceTransaction(async (tx) => {
    const before = await tx.shift.findUniqueOrThrow({ where: { id }, include: { employees: { select: { id: true } } } });
    const { employees, ...beforeShift } = before;
    const after = await tx.shift.update({ where: { id }, data: input });
    const today = colomboDate(new Date());
    await recalculate(tx, { from: addDays(today, -1), to: today, employeeIds: employees.map((e) => e.id) });
    await audit(tx, user, { action: "update", entity: "shift", entityId: id, label: after.name, before: beforeShift, after });
  }),
);
