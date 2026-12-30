import { route } from "@/server/api";
import { settle } from "@/server/pay-days";
import { settleSchema } from "@/server/pay-schemas";

export const POST = route("pay:manage", settleSchema, ({ user, input }) => settle(user, input));
