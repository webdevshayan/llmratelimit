/**
 * Per-IP rate limit for GET /api/limits: 60 requests / minute.
 *
 * HONEST LIMITATION: this is an in-memory, per-instance bucket. It resets on
 * every deploy/restart and is NOT shared across serverless instances. It is a
 * politeness throttle for the public read API, not a security boundary. The
 * README documents this; a durable limiter is future work.
 */

const LIMIT = 60;
const WINDOW_MS = 60_000;

const buckets = new Map<string, { count: number; windowStart: number }>();

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSec: number;
}

export function checkRateLimit(ip: string, now: number = Date.now()): RateLimitResult {
  // Opportunistic cleanup so the map cannot grow without bound.
  if (buckets.size > 10_000) {
    for (const [key, bucket] of buckets) {
      if (now - bucket.windowStart >= WINDOW_MS) buckets.delete(key);
    }
  }
  const bucket = buckets.get(ip);
  if (!bucket || now - bucket.windowStart >= WINDOW_MS) {
    buckets.set(ip, { count: 1, windowStart: now });
    return { allowed: true, remaining: LIMIT - 1, retryAfterSec: 0 };
  }
  if (bucket.count >= LIMIT) {
    return { allowed: false, remaining: 0, retryAfterSec: Math.max(1, Math.ceil((bucket.windowStart + WINDOW_MS - now) / 1000)) };
  }
  bucket.count += 1;
  return { allowed: true, remaining: LIMIT - bucket.count, retryAfterSec: 0 };
}

export function clientIpFromRequest(req: Request): string {
  const fwd = req.headers.get("x-forwarded-for");
  if (fwd) {
    const first = fwd.split(",")[0]?.trim();
    if (first) return first;
  }
  return req.headers.get("x-real-ip")?.trim() || "unknown";
}

/** Test hook: wipe all buckets. */
export function resetRateLimiter(): void {
  buckets.clear();
}
