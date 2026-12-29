import { route } from "@/server/api";
import { setEmployeeActive } from "@/server/employees";
import { activeSchema } from "@/server/schemas";

export const POST = route("employees:write", activeSchema, ({ user, input, id }) =>
  setEmployeeActive(user, id, input.active),
);
