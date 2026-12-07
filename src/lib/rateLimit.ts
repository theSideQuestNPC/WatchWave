// =============================================================
// rateLimit.ts — tiny in-memory request throttle.
//
// This is a per-isolate guard, not a distributed quota: it exists so one
// client cannot turn the resolver endpoints into an unbounded scraping or
// bandwidth proxy. Long-lived, cross-isolate limits belong at the edge
// (a Durable Object or the platform rate-limiting binding); this keeps the
// common abuse case cheap to stop without adding infrastructure.
// =============================================================

interface Bucket {
  count: number;
  resetAt: number;
}

const buckets = new Map<string, Bucket>();
/** Give up trimming below this; a traffic spike must not grow the map forever. */
const MAX_BUCKETS = 5_000;

/** Trust only the client-IP header set by Cloudflare; unknown callers share a bucket. */
export function clientKey(request: Request): string {
  const direct = request.headers.get("cf-connecting-ip");
  if (direct?.trim()) return direct.trim();
  return "unknown";
}

export interface RateVerdict {
  ok: boolean;
  /** Whole seconds until the current window resets. */
  retryAfter: number;
}

/** Consume one slot for `key`; the window resets on its own. */
export function consumeRateLimit(key: string, limit: number, windowMs: number): RateVerdict {
  const now = Date.now();
  let bucket = buckets.get(key);
  if (!bucket || bucket.resetAt <= now) {
    bucket = { count: 0, resetAt: now + windowMs };
    buckets.set(key, bucket);
  }
  bucket.count += 1;

  if (buckets.size > MAX_BUCKETS) {
    for (const [entryKey, entry] of buckets) {
      if (entry.resetAt <= now) buckets.delete(entryKey);
    }
    if (buckets.size > MAX_BUCKETS) {
      let overflow = buckets.size - MAX_BUCKETS;
      for (const entryKey of buckets.keys()) {
        if (overflow-- <= 0) break;
        buckets.delete(entryKey);
      }
    }
  }

  if (bucket.count > limit) {
    return {
      ok: false,
      retryAfter: Math.max(1, Math.ceil((bucket.resetAt - now) / 1000)),
    };
  }
  return { ok: true, retryAfter: 0 };
}
