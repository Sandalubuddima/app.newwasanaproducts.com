import { route } from "@/server/api";
import { targetSchema } from "@/server/schemas";
import { deleteTarget, updateTarget } from "@/server/targets";

export const PUT = route("targets:write", targetSchema, ({ user, input, id }) => updateTarget(user, id, input));

export const DELETE = route("targets:write", null, ({ user, id }) => deleteTarget(user, id));
