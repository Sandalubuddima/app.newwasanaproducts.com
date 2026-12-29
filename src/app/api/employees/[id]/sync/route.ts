import { route } from "@/server/api";
import { resend } from "@/server/employees";

/** Sends the employee to the machine again: Retry, Check again, or the first time. */
export const POST = route("employees:write", null, ({ user, id }) => resend(user, id));
