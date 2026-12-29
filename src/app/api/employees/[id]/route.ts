import { route } from "@/server/api";
import { updateEmployee } from "@/server/employees";
import { employeeSchema } from "@/server/schemas";

export const PUT = route("employees:write", employeeSchema, ({ user, input, id }) => updateEmployee(user, id, input));
