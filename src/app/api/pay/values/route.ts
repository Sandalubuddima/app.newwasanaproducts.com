import { route } from "@/server/api";
import { saveValues } from "@/server/pay-changes";
import { payValueSchema } from "@/server/pay-schemas";

export const POST = route("pay:manage", payValueSchema, ({ user, input }) => saveValues(user, input));
