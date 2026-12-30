import { route } from "@/server/api";
import { addEntry } from "@/server/pay-days";
import { entrySchema } from "@/server/pay-schemas";

export const POST = route("pay:manage", entrySchema, ({ user, input }) => addEntry(user, input));
