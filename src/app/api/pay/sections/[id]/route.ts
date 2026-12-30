import { route } from "@/server/api";
import { renameSection } from "@/server/pay-changes";
import { sectionSchema } from "@/server/pay-schemas";

export const PUT = route("pay:manage", sectionSchema, ({ user, input, id }) => renameSection(user, id, input));
