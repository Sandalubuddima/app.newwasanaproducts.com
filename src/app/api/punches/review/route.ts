import { route } from "@/server/api";
import { reviewPunches } from "@/server/punches";
import { reviewSchema } from "@/server/schemas";

export const POST = route("attendance:write", reviewSchema, ({ user, input }) => reviewPunches(user, input));
