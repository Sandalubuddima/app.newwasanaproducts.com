import { db } from "@/server/db";
import { deviceError, deviceRoute, heartbeatSchema } from "@/server/device-api";

/** Fits the integer column even if a reset machine clock is decades off. */
const MAX_OFFSET = 2_000_000_000;

export const POST = deviceRoute(async (device, body) => {
  const parsed = heartbeatSchema.safeParse(body);
  if (!parsed.success) return deviceError(400, "invalid_body");

  const now = new Date();
  const offset = Math.round((parsed.data.device_time.getTime() - now.getTime()) / 1000);
  await db.device.update({
    where: { id: device.id },
    data: {
      lastSeenAt: now,
      clockOffsetSeconds: Math.max(-MAX_OFFSET, Math.min(MAX_OFFSET, offset)),
      problems: parsed.data.problems,
    },
  });
  // Future times are left out: the Pi resumes from here, and would skip real punches until then.
  const last = await db.punchEvent.aggregate({
    where: { deviceId: device.id, OR: [{ flag: null }, { flag: "OLD" }] },
    _max: { punchedAt: true },
  });
  return Response.json(
    { server_time: now.toISOString(), last_punched_at: last._max.punchedAt?.toISOString() ?? null },
    { headers: { "Cache-Control": "no-store" } },
  );
});
