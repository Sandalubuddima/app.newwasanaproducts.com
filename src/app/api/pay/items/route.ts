import { route } from "@/server/api";
import { createItem } from "@/server/pay-changes";
import { newItemSchema } from "@/server/pay-schemas";

export const POST = route("pay:manage", newItemSchema, ({ user, input }) => createItem(user, input));
