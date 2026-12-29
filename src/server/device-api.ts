import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";
import type { Device } from "@/generated/prisma/client";
import { DEVICE_PROBLEMS } from "@/services/devices";
import type { PunchInput } from "./attendance";
import { db } from "./db";
import { createRateLimiter } from "./rate-limit";
import { deviceUserId } from "./schemas";

export const MAX_EVENTS = 500;
export const MAX_BODY_BYTES = 256 * 1024;
export const REQUESTS_PER_MINUTE = 120;

const limitDevice = createRateLimiter(REQUESTS_PER_MINUTE, 60_000);
/** Before the key is known. Higher, because several devices can share one address. */
const limitAddress = createRateLimiter(300, 60_000);

/** The key is 256 random bits, so a plain SHA-256 is enough: it cannot be guessed from the hash. */
export const hashDeviceKey = (key: string) => createHash("sha256").update(key).digest("hex");
export const newDeviceKey = () => `nwp_${randomBytes(32).toString("base64url")}`;

export const isoTime = z.iso
  .datetime({ offset: true })
  .transform((value) => new Date(value))
  .refine((date) => date.getTime() >= 0);

const eventSchema = z.strictObject({
  event_id: z.string().regex(/^[A-Za-z0-9._:-]{1,100}$/),
  device_user_id: deviceUserId,
  punched_at: isoTime,
  /** How the person was recognised. Says that a fingerprint exists, not what it is. */
  method: z.enum(["fingerprint", "other"]).optional(),
});

export const batchSchema = z.strictObject({ events: z.array(z.unknown()).min(1).max(MAX_EVENTS) });
export const heartbeatSchema = z.strictObject({
  device_time: isoTime,
  problems: z.array(z.enum(DEVICE_PROBLEMS)).max(DEVICE_PROBLEMS.length).default([]),
});

type ParsedEvent =
  | { ok: true; eventId: string; punch: PunchInput; byFingerprint: boolean }
  | { ok: false; eventId: string | null; reason: string };

/** Unknown fields are refused, so names, cards, pictures or fingerprints are never stored or repeated back. */
export function parseEvent(value: unknown): ParsedEvent {
  const parsed = eventSchema.safeParse(value);
  if (parsed.success) {
    const { event_id, device_user_id, punched_at, method } = parsed.data;
    return {
      ok: true,
      eventId: event_id,
      punch: { eventId: event_id, deviceUserId: device_user_id, punchedAt: punched_at },
      byFingerprint: method === "fingerprint",
    };
  }
  const id = eventSchema.shape.event_id.safeParse((value as { event_id?: unknown } | null)?.event_id);
  const issues = parsed.error.issues;
  const reason = issues.some((i) => i.code === "unrecognized_keys")
    ? "unexpected_field"
    : `invalid_${String(issues[0].path[0] ?? "event")}`;
  return { ok: false, eventId: id.success ? id.data : null, reason };
}

export const deviceError = (status: number, error: string, headers?: HeadersInit) =>
  Response.json({ error }, { status, headers: { "Cache-Control": "no-store", ...headers } });

/** Reads at most MAX_BODY_BYTES, whatever Content-Length says. Returns null when it is larger. */
async function readBody(request: Request): Promise<string | null> {
  if (Number(request.headers.get("content-length") ?? 0) > MAX_BODY_BYTES) return null;
  if (!request.body) return "";
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of request.body as unknown as AsyncIterable<Uint8Array>) {
    size += chunk.byteLength;
    if (size > MAX_BODY_BYTES) return null;
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
}

const tooMany = (seconds: number) => deviceError(429, "rate_limited", { "Retry-After": String(seconds) });

type Context = { params: Promise<Record<string, string> | undefined> };
type DeviceHandler = (device: Device, body: unknown, extra: { request: Request; id: string }) => Promise<Response>;

/** Wraps device routes: rate limits, key check, body size and JSON, in that order. */
export function deviceRoute(handler: DeviceHandler) {
  return async (request: Request, context?: Context): Promise<Response> => {
    try {
      // The last address is the one our own proxy added; earlier ones can be faked.
      const address = request.headers.get("x-forwarded-for")?.split(",").at(-1)?.trim() || "unknown";
      const waitAddress = limitAddress(address);
      if (waitAddress) return tooMany(waitAddress);

      const key = /^Bearer (nwp_[\w-]{43})$/i.exec(request.headers.get("authorization") ?? "")?.[1];
      const device = key ? await db.device.findUnique({ where: { keyHash: hashDeviceKey(key) } }) : null;
      if (!device?.active) return deviceError(401, "invalid_key", { "WWW-Authenticate": "Bearer" });

      const waitDevice = limitDevice(device.id);
      if (waitDevice) return tooMany(waitDevice);

      await db.device.update({ where: { id: device.id }, data: { piSeenAt: new Date() } });
      const { id = "" } = (await context?.params) ?? {};
      if (request.method === "GET") return await handler(device, null, { request, id });

      const text = await readBody(request);
      if (text === null) return deviceError(413, "body_too_large");
      let body: unknown;
      try {
        body = JSON.parse(text);
      } catch {
        return deviceError(400, "invalid_json");
      }
      return await handler(device, body, { request, id });
    } catch (error) {
      console.error(error);
      return deviceError(500, "server_error");
    }
  };
}
