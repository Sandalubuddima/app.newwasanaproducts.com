import { route } from "@/server/api";
import { ApiError } from "@/server/api-error";
import { attendanceTransaction, recalculate } from "@/server/attendance";
import { audit } from "@/server/audit";
import { recalculateSchema } from "@/server/schemas";
import { addDays } from "@/services/time";

const MAX_DAYS = 31;

export const POST = route("attendance:write", recalculateSchema, ({ user, input }) => {
  if (input.to > addDays(input.from, MAX_DAYS - 1)) throw new ApiError("outOfRange", ["to"]);
  return attendanceTransaction(async (tx) => {
    const employee = input.employeeId
      ? await tx.employee.findUniqueOrThrow({ where: { id: input.employeeId } })
      : null;
    await recalculate(tx, { from: input.from, to: input.to, employeeIds: employee ? [employee.id] : undefined });
    const dates = input.from === input.to ? input.from : `${input.from} – ${input.to}`;
    await audit(tx, user, {
      action: "recalculate",
      entity: "attendance",
      entityId: employee?.id ?? "all",
      label: employee ? `${employee.employeeNo} ${employee.name} · ${dates}` : dates,
    });
  });
});
