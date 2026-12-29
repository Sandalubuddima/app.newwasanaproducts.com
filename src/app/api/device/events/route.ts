import { recordPunches, type PunchOutcome } from "@/server/attendance";
import { noteFingerprints } from "@/server/device-jobs";
import { batchSchema, deviceError, deviceRoute, MAX_EVENTS, parseEvent } from "@/server/device-api";

const isTrusted = (outcome: PunchOutcome) => outcome.status === "accepted" && outcome.flag === null;

export const POST = deviceRoute(async (device, body) => {
  const batch = batchSchema.safeParse(body);
  if (!batch.success) {
    const events = (body as { events?: unknown } | null)?.events;
    const tooMany = Array.isArray(events) && events.length > MAX_EVENTS;
    return deviceError(400, tooMany ? "too_many_events" : "invalid_body");
  }

  const parsed = batch.data.events.map(parseEvent);
  const outcomes = await recordPunches(device.id, parsed.flatMap((e) => (e.ok ? [e.punch] : [])));

  // A punch made with a finger proves that the machine has this person's fingerprint.
  const valid = parsed.flatMap((e) => (e.ok ? [e] : []));
  await noteFingerprints(
    device.id,
    valid.filter((e, i) => e.byFingerprint && isTrusted(outcomes[i])).map((e) => e.punch),
  );

  const remaining = outcomes.values();
  const totals = { accepted: 0, duplicate: 0, rejected: 0 };
  const results = parsed.map((event, index) => {
    const base = { index, event_id: event.eventId };
    if (!event.ok) {
      totals.rejected += 1;
      return { ...base, status: "rejected", reason: event.reason };
    }
    const outcome = remaining.next().value!;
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
