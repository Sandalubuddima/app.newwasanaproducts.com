import { Users } from "lucide-react";
import Link from "next/link";
import { AutoRefresh } from "@/components/auto-refresh";
import { Message } from "@/components/message";
import { PageHeader } from "@/components/page";
import { PiStatus } from "@/components/pi-status";
import { buttonVariants } from "@/components/ui/button";
import { getI18n } from "@/i18n/server";
import { db } from "@/server/db";
import { getEmployeeSync } from "@/server/device-jobs";
import { getSectionNames } from "@/server/pay-queries";
import { requirePage } from "@/server/session";
import { can } from "@/services/permissions";
import { nameIn } from "@/services/pay-text";
import { colomboDate, fromDbDate } from "@/services/time";
import { EmployeeDialog } from "./employee-dialog";
import { EmployeeList } from "./employee-list";

export default async function EmployeesPage() {
  const user = await requirePage();
  const [{ t, lang }, employees, shifts, devices] = await Promise.all([
    getI18n(),
    db.employee.findMany({ include: { shift: true }, orderBy: [{ active: "desc" }, { employeeNo: "asc" }] }),
    db.shift.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } }),
    db.device.findMany({ where: { active: true }, orderBy: { name: "asc" }, omit: { keyHash: true } }),
  ]);
  const today = colomboDate(new Date());
  const [sync, sectionOf] = await Promise.all([getEmployeeSync(employees), getSectionNames(today)]);
  const moving = [...sync.values()].flat().some((s) => s.state === "WAITING" || s.state === "SENDING");
  const canLink = can(user.role, "devices:manage");
  const canEdit = can(user.role, "employees:write");
  return (
    <>
      <AutoRefresh seconds={moving ? 5 : 20} />
      <PageHeader title={t.employees}>
        {canEdit && shifts.length > 0 && <EmployeeDialog shifts={shifts} today={today} canLink={canLink} />}
      </PageHeader>
      <PiStatus devices={devices} t={t} className="mb-4" />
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
            sectionName: sectionOf.get(e.id) ? nameIn(lang, sectionOf.get(e.id)!) : null,
            sync: sync.get(e.id) ?? [],
          }))}
          shifts={shifts}
          today={today}
          canEdit={canEdit}
          canLink={canLink}
          canSeePay={can(user.role, "pay:view")}
        />
      )}
    </>
  );
}
