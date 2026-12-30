import { route } from "@/server/api";
import { addOpening } from "@/server/pay-days";
import { openingSchema } from "@/server/pay-schemas";

export const POST = route("pay:manage", openingSchema, ({ user, input }) => addOpening(user, input));
