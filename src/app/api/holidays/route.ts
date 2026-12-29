import { route } from "@/server/api";
import { attendanceTransaction, recalculate } from "@/server/attendance";
import { audit } from "@/server/audit";
import { holidaySchema } from "@/server/schemas";
import { toDbDate } from "@/services/time";

export const POST = route("shifts:write", holidaySchema, ({ user, input }) =>
  attendanceTransaction(async (tx) => {
    const holiday = await tx.holiday.create({ data: { name: input.name, date: toDbDate(input.date) } });
    await recalculate(tx, { from: input.date, to: input.date });
    await audit(tx, user, {
      action: "create",
      entity: "holiday",
      entityId: holiday.id,
      label: `${input.date} ${input.name}`,
      after: holiday,
    });
    return { id: holiday.id };
  }),
);
