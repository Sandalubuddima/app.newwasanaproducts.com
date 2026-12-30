import { route } from "@/server/api";
import { confirmSetting } from "@/server/pay-changes";
import { confirmSchema } from "@/server/pay-schemas";

export const POST = route("pay:manage", confirmSchema, ({ user, input }) => confirmSetting(user, input));
