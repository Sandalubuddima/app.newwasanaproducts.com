import { route } from "@/server/api";
import { previewValues } from "@/server/pay-changes";
import { payValueSchema } from "@/server/pay-schemas";

/** Changes nothing: shows which days, employees and amounts a change would affect. */
export const POST = route("pay:manage", payValueSchema, ({ input }) => previewValues(input));
