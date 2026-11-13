/**
 * Aggressive browser-side cache for read-only metadata APIs (TMDB proxy,
 * AniList/Jikan). Three layers:
 *   1. in-memory Map      — instant within a session
 *   2. in-flight dedupe   — identical parallel requests share one network call
 *   3. localStorage       — survives reloads, so repeat visits open instantly
 *
 * Metadata changes slowly, so a long TTL is safe. Entries are versioned and
 * evicted oldest-first when storage fills up.
 */
const PREFIX = "ww:cache:v1:";
const DEFAULT_TTL = 6 * 60 * 60 * 1000; // 6 hours
const MAX_ENTRY_BYTES = 400_000;
const MAX_MEMORY_ENTRIES = 300;

type Entry = { t: number; v: unknown };

const mem = new Map<string, Entry>();
const inflight = new Map<string, Promise<unknown>>();

const canStore = () => typeof window !== "undefined" && !!window.localStorage;

function storeMemory(key: string, entry: Entry) {
  mem.delete(key);
  mem.set(key, entry);
  while (mem.size > MAX_MEMORY_ENTRIES) {
    const oldest = mem.keys().next().value;
    if (oldest === undefined) break;
    mem.delete(oldest);
  }
}

function readPersisted(key: string): Entry | null {
  if (!canStore()) return null;
  try {
    const raw = window.localStorage.getItem(PREFIX + key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Entry;
    if (!parsed || typeof parsed.t !== "number") return null;
    return parsed;
  } catch {
    return null;
  }
}

function persist(key: string, entry: Entry) {
  if (!canStore()) return;
  try {
    const raw = JSON.stringify(entry);
    if (raw.length > MAX_ENTRY_BYTES) return;
    window.localStorage.setItem(PREFIX + key, raw);
  } catch {
    // Quota hit — drop the oldest half of our own entries and retry once.
    try {
      const keys = Object.keys(window.localStorage).filter((k) => k.startsWith(PREFIX));
      keys
        .map((k) => ({ k, t: readPersisted(k.slice(PREFIX.length))?.t ?? 0 }))
        .sort((a, b) => a.t - b.t)
        .slice(0, Math.ceil(keys.length / 2))
        .forEach(({ k }) => window.localStorage.removeItem(k));
      window.localStorage.setItem(PREFIX + key, JSON.stringify(entry));
    } catch {
      /* give up silently */
    }
  }
}

/** Read a cached value without touching the network. */
export function peekCache<T>(key: string, ttl = DEFAULT_TTL): T | undefined {
  const now = Date.now();
  const memoryHit = mem.get(key);
  const hit = memoryHit ?? readPersisted(key) ?? undefined;
  if (hit && now - hit.t < ttl) {
    storeMemory(key, hit);
    return hit.v as T;
  }
  if (memoryHit) mem.delete(key);
  return undefined;
}

/** Cache-first fetch wrapper with request dedupe. */
export function cachedRequest<T>(
  key: string,
  loader: () => Promise<T>,
  ttl = DEFAULT_TTL,
): Promise<T> {
  const cached = peekCache<T>(key, ttl);
  if (cached !== undefined) return Promise.resolve(cached);

  const pending = inflight.get(key);
  if (pending) return pending as Promise<T>;

  const promise = loader()
    .then((value) => {
      if (value !== undefined && value !== null) {
        const entry = { t: Date.now(), v: value };
        storeMemory(key, entry);
        persist(key, entry);
      }
      return value;
    })
    .finally(() => {
      inflight.delete(key);
    });

  inflight.set(key, promise as Promise<unknown>);
  return promise;
}
