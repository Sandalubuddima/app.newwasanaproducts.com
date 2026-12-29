import { recordPunches } from "@/server/attendance";
import { batchSchema, deviceError, deviceRoute, MAX_EVENTS, parseEvent } from "@/server/device-api";

export const POST = deviceRoute(async (device, body) => {
  const batch = batchSchema.safeParse(body);
  if (!batch.success) {
    const events = (body as { events?: unknown } | null)?.events;
    const tooMany = Array.isArray(events) && events.length > MAX_EVENTS;
    return deviceError(400, tooMany ? "too_many_events" : "invalid_body");
  }

  const parsed = batch.data.events.map(parseEvent);
  const outcomes = (await recordPunches(device.id, parsed.flatMap((e) => (e.ok ? [e.punch] : [])))).values();

  const totals = { accepted: 0, duplicate: 0, rejected: 0 };
  const results = parsed.map((event, index) => {
    const base = { index, event_id: event.eventId };
    if (!event.ok) {
      totals.rejected += 1;
      return { ...base, status: "rejected", reason: event.reason };
    }
    const outcome = outcomes.next().value!;
    if (outcome.status === "conflict") {
      totals.rejected += 1;
      return { ...base, status: "rejected", reason: "event_id_conflict" };
    }
    totals[outcome.status] += 1;
    if (outcome.status === "accepted" && outcome.flag) {
      return { ...base, status: outcome.status, review: outcome.flag === "FUTURE" ? "future_time" : "old_time" };
    }
    return { ...base, status: outcome.status };
  });
  return Response.json({ ...totals, results }, { headers: { "Cache-Control": "no-store" } });
});
