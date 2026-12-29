type Bucket = { count: number; resetsAt: number };

/**
 * Fixed-window limit kept in memory. The app runs as one process; with more than one,
 * each would count separately.
 */
export function createRateLimiter(max: number, windowMs: number) {
  const buckets = new Map<string, Bucket>();
  let nextCleanup = 0;
  /** Returns 0 when allowed, otherwise the seconds to wait. */
  return function hit(key: string, now = Date.now()): number {
    if (now >= nextCleanup) {
      for (const [k, b] of buckets) if (now >= b.resetsAt) buckets.delete(k);
      nextCleanup = now + windowMs;
    }
    let bucket = buckets.get(key);
    if (!bucket || now >= bucket.resetsAt) {
      bucket = { count: 0, resetsAt: now + windowMs };
      buckets.set(key, bucket);
    }
    bucket.count += 1;
    return bucket.count > max ? Math.ceil((bucket.resetsAt - now) / 1000) : 0;
  };
}
