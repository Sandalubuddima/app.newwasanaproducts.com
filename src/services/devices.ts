/** A machine clock further off than this gives wrong attendance times. */
export const MAX_CLOCK_OFFSET_SECONDS = 120;
/** Punches further ahead than this are flagged. Allows for a slightly fast clock. */
export const FUTURE_LIMIT_MS = 5 * 60_000;
/** Older punches are flagged: usually a machine clock that was reset. */
export const OLD_LIMIT_MS = 45 * 86_400_000;

export const DEVICE_ONLINE_MS = 10 * 60_000;

export function isDeviceOnline(lastSeenAt: Date | null, now: Date): boolean {
  return lastSeenAt !== null && now.getTime() - lastSeenAt.getTime() <= DEVICE_ONLINE_MS;
}

export function isClockOff(offsetSeconds: number | null): boolean {
  return offsetSeconds !== null && Math.abs(offsetSeconds) > MAX_CLOCK_OFFSET_SECONDS;
}

export function flagPunchTime(punchedAt: Date, now: Date): "FUTURE" | "OLD" | null {
  const age = now.getTime() - punchedAt.getTime();
  if (age < -FUTURE_LIMIT_MS) return "FUTURE";
  return age > OLD_LIMIT_MS ? "OLD" : null;
}
