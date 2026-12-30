import { route } from "@/server/api";
import { answerDifference } from "@/server/pay-days";
import { changeAnswerSchema } from "@/server/pay-schemas";

export const POST = route("pay:manage", changeAnswerSchema, ({ user, input }) => answerDifference(user, input));
