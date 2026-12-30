import { route } from "@/server/api";
import { changeDays } from "@/server/pay-days";
import { dayActionSchema } from "@/server/pay-schemas";

/** Approving is for owner and manager; `changeDays` allows only the owner to lock or reopen. */
export const POST = route("production:write", dayActionSchema, ({ user, input }) => changeDays(user, input));
