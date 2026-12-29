import { Users } from "lucide-react";
import Link from "next/link";
import { Message } from "@/components/message";
import { PageHeader } from "@/components/page";
import { buttonVariants } from "@/components/ui/button";
import { getI18n } from "@/i18n/server";
import { db } from "@/server/db";
import { requirePage } from "@/server/session";
import { can } from "@/services/permissions";
import { colomboDate, fromDbDate } from "@/services/time";
import { EmployeeDialog } from "./employee-dialog";
import { EmployeeList } from "./employee-list";

export default async function EmployeesPage() {
  const user = await requirePage();
  const [{ t }, employees, shifts] = await Promise.all([
    getI18n(),
    db.employee.findMany({ include: { shift: true }, orderBy: [{ active: "desc" }, { employeeNo: "asc" }] }),
    db.shift.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } }),
  ]);
  const canEdit = can(user.role, "employees:write");
  const today = colomboDate(new Date());
  return (
    <>
      <PageHeader title={t.employees}>
        {canEdit && shifts.length > 0 && <EmployeeDialog shifts={shifts} today={today} />}
      </PageHeader>
      {employees.length === 0 ? (
        <Message icon={Users} title={shifts.length ? t.noEmployees : t.needShiftFirst}>
          {shifts.length === 0 && (
            <Link href="/shifts" className={buttonVariants()}>
              {t.shiftsHolidays}
            </Link>
          )}
        </Message>
      ) : (
        <EmployeeList
          employees={employees.map(({ shift, ...e }) => ({
            id: e.id,
            employeeNo: e.employeeNo,
            deviceUserId: e.deviceUserId,
            name: e.name,
            nic: e.nic,
            phone: e.phone,
            job: e.job,
            joinDate: fromDbDate(e.joinDate),
            active: e.active,
            shiftId: e.shiftId,
            shiftName: shift.name,
          }))}
          shifts={shifts}
          today={today}
          canEdit={canEdit}
        />
      )}
    </>
  );
}
