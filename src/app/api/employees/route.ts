import { route } from "@/server/api";
import { createEmployee } from "@/server/employees";
import { employeeSchema } from "@/server/schemas";

export const POST = route("employees:write", employeeSchema, ({ user, input }) => createEmployee(user, input));
