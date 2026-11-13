type CacheEntry = {
  body: string;
  status: number;
  contentType: string;
  expiresAt: number;
};

const entries = new Map<string, CacheEntry>();
const pending = new Map<string, Promise<Response>>();
const MAX_ENTRIES = 500;
const BASE_TTL_MS = 60 * 1000;
const JITTER_MS = 15 * 1000;

function evictExpired(now: number) {
  for (const [key, entry] of entries) {
    if (entry.expiresAt <= now) entries.delete(key);
  }
  while (entries.size > MAX_ENTRIES) {
    const oldestKey = entries.keys().next().value;
    if (!oldestKey) break;
    entries.delete(oldestKey);
  }
}

function toResponse(entry: CacheEntry, cacheStatus: "HIT" | "STALE") {
  return new Response(entry.body, {
    status: entry.status,
    headers: {
      "content-type": entry.contentType,
      "cache-control": "public, max-age=300, s-maxage=3600, stale-while-revalidate=86400",
      "x-cache": cacheStatus,
    },
  });
}

export async function cachedPublicJson(
  key: string,
  loader: () => Promise<Response>,
  // Callers with slow-moving data (provider catalogs, etc.) can ask for a
  // longer window than the default minute.
  ttlMs: number = BASE_TTL_MS,
): Promise<Response> {
  const now = Date.now();
  const cached = entries.get(key);
  if (cached && cached.expiresAt > now) return toResponse(cached, "HIT");

  if (cached) {
    // Serve stale data while one request refreshes it, preventing a stampede.
    const refresh = refreshEntry(key, loader, ttlMs);
    void refresh.catch(() => undefined);
    return toResponse(cached, "STALE");
  }

  evictExpired(now);
  return refreshEntry(key, loader, ttlMs);
}

function refreshEntry(
  key: string,
  loader: () => Promise<Response>,
  ttlMs: number = BASE_TTL_MS,
): Promise<Response> {
  const existing = pending.get(key);
  if (existing) return existing;

  const request = loader()
    .then(async (response) => {
      if (!response.ok) return response;
      const body = await response.text();
      const entry: CacheEntry = {
        body,
        status: response.status,
        contentType: response.headers.get("content-type") || "application/json",
        expiresAt: Date.now() + ttlMs + Math.floor(Math.random() * JITTER_MS),
      };
      entries.set(key, entry);
      evictExpired(Date.now());
      return toResponse(entry, "HIT");
    })
    .finally(() => pending.delete(key));

  pending.set(key, request);
  return request;
}
