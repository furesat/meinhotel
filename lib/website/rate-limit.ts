// Rate limiting for the PUBLIC booking endpoints.
//
// A fixed-window counter per key (client IP + action). It is deliberately
// in-memory and dependency-free: it throttles scripted price scraping and
// booking spam per server instance. It is a speed bump, not the security
// boundary — availability, pricing and tenant scoping are re-validated server
// side on every request regardless of this limiter.
//
// The clock is injected so the behaviour is unit-testable.

export type RateLimitResult = { allowed: boolean; remaining: number; resetAt: number };

export type RateLimiter = {
  check: (key: string, now?: number) => RateLimitResult;
  reset: (key?: string) => void;
};

export function createRateLimiter({
  limit,
  windowMs,
  maxKeys = 10_000,
}: {
  limit: number;
  windowMs: number;
  maxKeys?: number;
}): RateLimiter {
  const buckets = new Map<string, { count: number; resetAt: number }>();

  function check(key: string, now = Date.now()): RateLimitResult {
    const existing = buckets.get(key);
    if (!existing || existing.resetAt <= now) {
      // Opportunistic cleanup so a long-running instance cannot grow unbounded.
      if (buckets.size >= maxKeys) {
        for (const [bucketKey, bucket] of buckets) if (bucket.resetAt <= now) buckets.delete(bucketKey);
        if (buckets.size >= maxKeys) buckets.clear();
      }
      const bucket = { count: 1, resetAt: now + windowMs };
      buckets.set(key, bucket);
      return { allowed: true, remaining: Math.max(0, limit - 1), resetAt: bucket.resetAt };
    }
    existing.count += 1;
    return {
      allowed: existing.count <= limit,
      remaining: Math.max(0, limit - existing.count),
      resetAt: existing.resetAt,
    };
  }

  function reset(key?: string): void {
    if (key === undefined) buckets.clear();
    else buckets.delete(key);
  }

  return { check, reset };
}

/** Best-effort client identity from proxy headers (Vercel sets x-forwarded-for). */
export function clientKey(headers: { get(name: string): string | null }, scope: string): string {
  const forwarded = headers.get("x-forwarded-for") ?? "";
  const ip = forwarded.split(",")[0]?.trim() || headers.get("x-real-ip")?.trim() || "unknown";
  return `${scope}:${ip}`;
}
