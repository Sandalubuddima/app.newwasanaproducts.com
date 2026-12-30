import { route } from "@/server/api";
import { saveProduction } from "@/server/pay-days";
import { productionSchema } from "@/server/pay-schemas";

export const PUT = route("production:write", productionSchema, ({ user, input }) => saveProduction(user, input));
