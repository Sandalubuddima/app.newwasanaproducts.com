import { route } from "@/server/api";
import { removeDecision, saveDecision } from "@/server/pay-days";
import { decisionSchema, removeDecisionSchema } from "@/server/pay-schemas";

export const PUT = route("production:write", decisionSchema, ({ user, input }) => saveDecision(user, input));

export const DELETE = route("production:write", removeDecisionSchema, ({ user, input }) => removeDecision(user, input));
