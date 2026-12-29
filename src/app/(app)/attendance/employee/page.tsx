import { UserSearch } from "lucide-react";
import { Message } from "@/components/message";
import { PageHeader } from "@/components/page";
import { getI18n } from "@/i18n/server";
import { getEmployeeOptions } from "@/server/queries";
import { requirePage } from "@/server/session";
import { colomboDate } from "@/services/time";
import { AttendanceTabs } from "../tabs";
import { EmployeePicker } from "./employee-picker";

export default async function ChooseEmployeePage() {
  await requirePage();
  const [{ t }, employees] = await Promise.all([getI18n(), getEmployeeOptions()]);
  return (
    <>
      <PageHeader title={t.attendance} />
      <AttendanceTabs active="employee" t={t} />
      {employees.length === 0 ? (
        <Message icon={UserSearch} title={t.noEmployees} />
      ) : (
        <Message icon={UserSearch} title={t.chooseEmployee}>
          <EmployeePicker employees={employees} value="" month={colomboDate(new Date()).slice(0, 7)} />
        </Message>
      )}
    </>
  );
}
