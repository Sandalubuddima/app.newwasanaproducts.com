import { route } from "@/server/api";
import { moveEmployee } from "@/server/pay-days";
import { moveSchema } from "@/server/pay-schemas";

export const PUT = route("production:write", moveSchema, ({ user, input }) => moveEmployee(user, input));
