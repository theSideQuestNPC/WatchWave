// Quota-safe localStorage writes.
//
// localStorage is a hard ~5 MB per origin and everything in this app shares it:
// profiles, watch lists, per-episode resume positions, title states — plus a
// pile of disposable caches (metadata responses, provider health/reliability,
// genre lookups). Once the quota fills, a plain `setItem` throws
// `QuotaExceededError`, and a throw in the middle of a progress write or a
// cloud hydrate aborts the entire operation — a full metadata cache used to
// break resume/continue-watching and spam the console.
//
// `setItemSafe` never throws. On overflow it evicts disposable caches, oldest
// first, and retries. Profile/list/progress data is never evicted.

/** Whole namespaces that exist purely to make repeat visits faster. */
const EVICTABLE_PREFIXES = ["ww:cache:v1:", "ww_genres_"];

/** Individual expendable keys (single-object caches). */
const EVICTABLE_KEYS = ["pf_error_log", "pf_provider_health_v1", "pf_provider_reliability_v1"];

export function isQuotaError(e: unknown): boolean {
  if (!e || typeof e !== "object") return false;
  const err = e as { name?: string; code?: number; message?: string };
  return (
    err.name === "QuotaExceededError" ||
    err.name === "NS_ERROR_DOM_QUOTA_REACHED" ||
    err.code === 22 ||
    err.code === 1014 ||
    /quota|exceeded the quota/i.test(err.message ?? "")
  );
}

/** Drop a slice of the disposable caches: the oldest `fraction` of the
 *  metadata entries, plus the small single-key caches on the first round.
 *  Escalating instead of wiping everything keeps most of the warm cache.
 *  Returns true when something was actually removed. */
function evictDisposable(fraction: number, includeSingletons: boolean): boolean {
  if (typeof window === "undefined") return false;
  let removed = 0;
  try {
    const cacheKeys: { k: string; t: number }[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k) continue;
      if (!EVICTABLE_PREFIXES.some((p) => k.startsWith(p))) continue;
      // `ww:cache:v1:` entries are `{ t, v }`; `ww_genres_*` are plain maps.
      let t = 0;
      try {
        const parsed = JSON.parse(localStorage.getItem(k) || "{}") as { t?: number };
        if (typeof parsed?.t === "number") t = parsed.t;
      } catch {
        /* unparseable — treat as oldest */
      }
      cacheKeys.push({ k, t });
    }
    const drop = Math.max(1, Math.ceil(cacheKeys.length * fraction));
    cacheKeys
      .sort((a, b) => a.t - b.t)
      .slice(0, drop)
      .forEach(({ k }) => {
        localStorage.removeItem(k);
        removed++;
      });

    if (includeSingletons) {
      for (const k of EVICTABLE_KEYS) {
        if (localStorage.getItem(k) !== null) {
          localStorage.removeItem(k);
          removed++;
        }
      }
    }
  } catch {
    /* storage unavailable — nothing else we can do */
  }
  return removed > 0;
}

/**
 * `localStorage.setItem` that cannot throw. Returns false when the value had
 * to be dropped (storage unavailable, or full of data we refuse to evict).
 */
export function setItemSafe(key: string, value: string): boolean {
  if (typeof window === "undefined") return false;
  try {
    window.localStorage.setItem(key, value);
    return true;
  } catch (e) {
    if (!isQuotaError(e)) return false;
  }
  // Full: shed disposable caches, retrying after each round that freed
  // something. Escalates 25% → 50% → everything so a single overflow doesn't
  // throw away the whole warm cache. Bounded so it can't spin.
  const rounds = [0.25, 0.5, 1];
  for (let attempt = 0; attempt < rounds.length; attempt++) {
    if (!evictDisposable(rounds[attempt], attempt === 0)) break;
    try {
      window.localStorage.setItem(key, value);
      return true;
    } catch (e) {
      if (!isQuotaError(e)) return false;
    }
  }
  console.warn("[storage] quota exceeded — write dropped", key);
  return false;
}

export function removeItemSafe(key: string | null): void {
  if (!key || typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(key);
  } catch {
    /* ignore */
  }
}
