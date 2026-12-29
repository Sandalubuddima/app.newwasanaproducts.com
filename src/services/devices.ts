export const DEVICE_ONLINE_MS = 10 * 60_000;

export function isDeviceOnline(lastSeenAt: Date | null, now: Date): boolean {
  return lastSeenAt !== null && now.getTime() - lastSeenAt.getTime() <= DEVICE_ONLINE_MS;
}
