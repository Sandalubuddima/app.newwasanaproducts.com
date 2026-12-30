import { route } from "@/server/api";
import { createSection } from "@/server/pay-changes";
import { newSectionSchema } from "@/server/pay-schemas";

export const POST = route("pay:manage", newSectionSchema, ({ user, input }) => createSection(user, input));
