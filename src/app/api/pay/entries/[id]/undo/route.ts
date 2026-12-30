import { route } from "@/server/api";
import { undoEntry } from "@/server/pay-days";
import { undoSchema } from "@/server/pay-schemas";

export const POST = route("pay:manage", undoSchema, ({ user, input, id }) => undoEntry(user, id, input));
