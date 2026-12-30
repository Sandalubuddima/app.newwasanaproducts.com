import { route } from "@/server/api";
import { renameItem } from "@/server/pay-changes";
import { itemSchema } from "@/server/pay-schemas";

export const PUT = route("pay:manage", itemSchema, ({ user, input, id }) => renameItem(user, id, input));
