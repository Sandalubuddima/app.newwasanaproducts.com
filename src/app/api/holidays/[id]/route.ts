import { route } from "@/server/api";
import { attendanceTransaction, recalculate } from "@/server/attendance";
import { audit } from "@/server/audit";
import { fromDbDate } from "@/services/time";

export const DELETE = route("shifts:write", null, ({ user, id }) =>
  attendanceTransaction(async (tx) => {
    const holiday = await tx.holiday.delete({ where: { id } });
    const date = fromDbDate(holiday.date);
    await recalculate(tx, { from: date, to: date });
    await audit(tx, user, {
      action: "delete",
      entity: "holiday",
      entityId: id,
      label: `${date} ${holiday.name}`,
      before: holiday,
    });
  }),
);
