import { z } from "zod";
import { deviceError, deviceRoute } from "@/server/device-api";
import { recordJobResult } from "@/server/device-jobs";

const attempt = z.number().int().min(1).max(1000);
const resultSchema = z.discriminatedUnion("status", [
  z.strictObject({
    status: z.literal("success"),
    attempt,
    /** null = the machine did not say */
    fingerprint_count: z.number().int().min(0).max(100).nullable(),
  }),
  z.strictObject({
    status: z.literal("failed"),
    attempt,
    error_code: z.string().regex(/^[a-z_]{1,40}$/),
    error_message: z.string().trim().max(200),
  }),
]);

export const POST = deviceRoute(async (device, body, { id }) => {
  const parsed = resultSchema.safeParse(body);
  if (!parsed.success) return deviceError(400, "invalid_body");
  const input = parsed.data;
  const saved = await recordJobResult(device.id, id, {
    attempt: input.attempt,
    success: input.status === "success",
    errorCode: input.status === "failed" ? input.error_code : null,
    errorMessage: input.status === "failed" ? input.error_message : null,
    fingerprintCount: input.status === "success" ? input.fingerprint_count : null,
  });
  if (!saved) return deviceError(404, "job_not_found");
  return Response.json(
    { recorded: saved.recorded, job_status: saved.status.toLowerCase() },
    { headers: { "Cache-Control": "no-store" } },
  );
});
