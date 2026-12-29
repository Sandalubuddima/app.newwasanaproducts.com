import { route } from "@/server/api";
import { correctDay, removeCorrection } from "@/server/attendance";
import { correctionSchema, removeCorrectionSchema } from "@/server/schemas";

export const PUT = route("attendance:write", correctionSchema, ({ user, input }) => correctDay(user, input));

export const DELETE = route("attendance:write", removeCorrectionSchema, ({ user, input }) =>
  removeCorrection(user, input),
);
