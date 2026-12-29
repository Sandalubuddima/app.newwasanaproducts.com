import { route } from "@/server/api";
import { targetSchema } from "@/server/schemas";
import { createTarget } from "@/server/targets";

export const POST = route("targets:write", targetSchema, ({ user, input }) => createTarget(user, input));
