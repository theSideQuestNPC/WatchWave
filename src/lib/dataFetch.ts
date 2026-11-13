// Tiny drop-in replacement for the subset of @tanstack/react-query the app
// actually uses (useQuery / useQueries). Zero external deps.
import { useCallback, useEffect, useRef, useState } from "react";

type Entry<T = unknown> = {
  data?: T;
  error?: unknown;
  promise?: Promise<void>;
  ts: number;
};

const cache = new Map<string, Entry>();
const subscribers = new Map<string, Set<() => void>>();
const DEFAULT_TTL = 15 * 60 * 1000; // Increased from 5 to 15 minutes
const MAX_CACHE_ENTRIES = 300;
const MAX_CACHE_AGE = 24 * 60 * 60 * 1000;

// Rate limiting for prefetch to prevent hammering when switching tabs/apps
let lastPrefetchTime = 0;
const PREFETCH_COOLDOWN = 300; // ms - minimum time between prefetch requests

//
// Persist only mapped media lists so reloads can restore shelves without
// synchronously serializing large detail, image, or episode payloads.
//
// Bump the version whenever a response's *shape or mapping* changes: these
// entries hold fully mapped objects (resolved poster/backdrop URLs included),
// not raw API payloads, so a mapping edit is otherwise invisible until the
// cached copy expires.
const SESSION_KEY = "ww_query_cache_v6";
const MAX_PERSISTED_CHARS = 1_400_000;
const MAX_PERSISTED_ENTRIES = 80;

function isMediaList(data: unknown): data is unknown[] {
  return (
    Array.isArray(data) &&
    data.length > 0 &&
    data
      .slice(0, 5)
      .every(
        (item) =>
          !!item && typeof item === "object" && "id" in item && "title" in item && "type" in item,
      )
  );
}

function loadPersistedCache() {
  if (typeof window === "undefined") return;
  try {
    const raw = window.sessionStorage.getItem(SESSION_KEY);
    if (!raw) return;
    const parsed: Record<string, { data: unknown; ts: number }> = JSON.parse(raw);
    const now = Date.now();
    for (const [key, entry] of Object.entries(parsed)) {
      if (key.startsWith('["row"') && isMediaList(entry.data) && now - entry.ts < DEFAULT_TTL) {
        cache.set(key, { data: entry.data, ts: entry.ts });
      }
    }
  } catch {
    /* corrupt cache, ignore */
  }
}
loadPersistedCache();

let persistScheduled = false;
function schedulePersist() {
  if (typeof window === "undefined" || persistScheduled) return;
  persistScheduled = true;
  const persist = () => {
    persistScheduled = false;
    try {
      const rows: string[] = [];
      let size = 2;
      for (const [key, entry] of [...cache.entries()].reverse()) {
        if (!key.startsWith('["row"') || !isMediaList(entry.data)) continue;
        const serialized = `${JSON.stringify(key)}:${JSON.stringify({ data: entry.data, ts: entry.ts })}`;
        const nextSize = serialized.length + (rows.length ? 1 : 0);
        if (rows.length >= MAX_PERSISTED_ENTRIES || size + nextSize > MAX_PERSISTED_CHARS) continue;
        rows.push(serialized);
        size += nextSize;
      }
      window.sessionStorage.setItem(SESSION_KEY, `{${rows.join(",")}}`);
    } catch {
      /* storage full or unavailable, skip persisting this round */
    }
  };
  if ("requestIdleCallback" in window) {
    window.requestIdleCallback(persist, { timeout: 2000 });
  } else {
    setTimeout(persist, 300);
  }
}

function subscribe(key: string, fn: () => void) {
  let set = subscribers.get(key);
  if (!set) {
    set = new Set();
    subscribers.set(key, set);
  }
  set.add(fn);
  return () => {
    set!.delete(fn);
    if (set!.size === 0) {
      subscribers.delete(key);
      pruneCache();
    }
  };
}

function emit(key: string) {
  subscribers.get(key)?.forEach((fn) => fn());
}

let lastPrunedAt = 0;
function pruneCache() {
  const now = Date.now();
  if (cache.size <= MAX_CACHE_ENTRIES && now - lastPrunedAt < 60_000) return;
  lastPrunedAt = now;
  for (const [key, entry] of cache) {
    if (!entry.promise && !subscribers.has(key) && now - entry.ts > MAX_CACHE_AGE) {
      cache.delete(key);
    }
  }

  if ([...cache.values()].some((entry) => entry.promise)) return;
  for (const [key] of cache) {
    if (cache.size <= MAX_CACHE_ENTRIES) break;
    if (!subscribers.has(key)) cache.delete(key);
  }
}

function storeEntry<T>(key: string, entry: Entry<T>) {
  cache.delete(key);
  cache.set(key, entry);
  if (cache.size > MAX_CACHE_ENTRIES || Date.now() - lastPrunedAt >= 60_000) pruneCache();
}

function touchEntry(key: string) {
  const entry = cache.get(key);
  if (!entry) return;
  cache.delete(key);
  cache.set(key, entry);
  return entry;
}

/**
 * Switching profiles changes what content is allowed (Kids gate), so drop every
 * cached list and let consumers refetch through the new profile's rules.
 */
if (typeof window !== "undefined") {
  // Track the active profile ID so we only nuke the cache when it truly changes.
  // The pf-active-profile event can fire during cloud-sync hydration even when
  // the profile is the same — blindly clearing the cache there shows loaders on
  // every page and can kick the user out of the player.
  let lastActiveProfileId: string | null = null;
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.endsWith("_active")) {
        lastActiveProfileId = localStorage.getItem(k);
        break;
      }
    }
  } catch {
    /* storage blocked */
  }

  window.addEventListener("pf-active-profile", () => {
    let newId: string | null = null;
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && k.endsWith("_active")) {
          newId = localStorage.getItem(k);
          break;
        }
      }
    } catch {
      /* storage blocked */
    }

    if (newId === lastActiveProfileId) return; // no real change — keep the cache
    lastActiveProfileId = newId;

    const keys = [...cache.keys()];
    cache.clear();
    try {
      window.sessionStorage.removeItem(SESSION_KEY);
    } catch {
      /* ignore */
    }
    keys.forEach((k) => emit(k));
  });
}

export interface QueryOptions<T> {
  queryKey: readonly unknown[];
  queryFn: () => Promise<T>;
  enabled?: boolean;
  staleTime?: number;
  /** Auto-retry failed fetches this many times with backoff. Default 0. */
  retry?: number;
}

export interface QueryResult<T> {
  data: T | undefined;
  error: unknown;
  isLoading: boolean;
  isFetching: boolean;
  isError: boolean;
  isSuccess: boolean;
  refetch: () => Promise<void>;
}

const RETRY_DELAYS = [1000, 2000, 4000];

async function attempt<T>(fn: () => Promise<T>, retries: number): Promise<T> {
  let lastErr: unknown;
  for (let i = 0; i <= retries; i++) {
    try {
      return await fn();
    } catch (e) {
      lastErr = e;
      if (i < retries) {
        await new Promise((r) => setTimeout(r, RETRY_DELAYS[Math.min(i, RETRY_DELAYS.length - 1)]));
      }
    }
  }
  throw lastErr;
}

function runQuery<T>(key: string, fn: () => Promise<T>, retries: number, force = false) {
  const existing = cache.get(key) as Entry<T> | undefined;
  if (existing?.promise) return existing.promise as Promise<void>;
  const promise = attempt(fn, retries)
    .then((data) => {
      storeEntry(key, { data, ts: Date.now() });
      emit(key);
      schedulePersist();
    })
    .catch((error) => {
      console.error("[ww] query failed", key, error);
      storeEntry(key, {
        ...(existing?.data !== undefined ? { data: existing.data } : {}),
        error,
        ts: Date.now(),
      });
      emit(key);
    });
  // Start the in-flight entry WITHOUT the previous error: while the retry is
  // running the UI should read as loading, not as a stale failure. Any data we
  // already had is kept so the page doesn't flash empty.
  storeEntry(key, { data: existing?.data, promise, ts: Date.now() });
  return promise;
}

/**
 * Warm a cache entry without mounting a component (hover intent), so the page
 * the user is about to open renders populated instead of showing a skeleton.
 * No-ops while a request for the same key is already in flight, or when the
 * cached copy is still fresh.
 *
 * Rate-limited to prevent hammering the server when switching tabs/apps in Electron.
 */
export function prefetchQuery<T>(
  queryKey: readonly unknown[],
  fn: () => Promise<T>,
  staleTime = DEFAULT_TTL,
  retry = 0,
): Promise<void> | undefined {
  if (typeof window === "undefined") return undefined;

  // Skip prefetch if tab is hidden (prevents hammering when switching apps)
  if (document.hidden) return undefined;

  const key = JSON.stringify(queryKey);
  const existing = touchEntry(key);
  if (existing?.promise) return existing.promise as Promise<void>;
  if (existing?.data !== undefined && Date.now() - existing.ts <= staleTime) return undefined;

  // Rate limiting: enforce minimum time between prefetches
  const now = Date.now();
  if (now - lastPrefetchTime < PREFETCH_COOLDOWN) {
    return undefined;
  }

  lastPrefetchTime = now;
  return runQuery(key, fn, retry) as Promise<void>;
}

/**
 * Read a cache entry synchronously, without starting a request. Used by the
 * idle preloader ("is the data already here?") and by hover handlers that must
 * never trigger a fetch of their own.
 */
export function readQuery<T>(
  queryKey: readonly unknown[],
  staleTime = DEFAULT_TTL,
): { data: T | undefined; error: unknown; fresh: boolean } | undefined {
  const entry = cache.get(JSON.stringify(queryKey)) as Entry<T> | undefined;
  if (!entry) return undefined;
  return {
    data: entry.data,
    error: entry.error,
    fresh: entry.data !== undefined && Date.now() - entry.ts <= staleTime,
  };
}

export function setQueryData<T>(queryKey: readonly unknown[], data: T): void {
  const key = JSON.stringify(queryKey);
  storeEntry(key, { data, ts: Date.now() });
  emit(key);
  schedulePersist();
}

export function useQuery<T>(opts: QueryOptions<T>): QueryResult<T> {
  const { queryKey, queryFn, enabled = true, staleTime = DEFAULT_TTL, retry = 0 } = opts;
  const key = JSON.stringify(queryKey);
  const [, setTick] = useState(0);
  const fnRef = useRef(queryFn);
  fnRef.current = queryFn;
  useEffect(() => {
    if (!enabled) return;
    const existing = touchEntry(key);
    // A cached *error* is never a settled result. Treat it as stale so mounting
    // the query retries it — otherwise a single failed prefetch (those run with
    // retry 0) would pin the failure in the cache for the whole staleTime and
    // the title modal would keep showing "Couldn't load details" long after the
    // network recovered.
    const stale = !existing || existing.error !== undefined || Date.now() - existing.ts > staleTime;
    if (stale && !existing?.promise) runQuery(key, () => fnRef.current(), retry);
    return subscribe(key, () => setTick((t) => t + 1));
  }, [key, enabled, staleTime, retry]);
  const entry = cache.get(key) as Entry<T> | undefined;
  const refetch = useCallback(async () => {
    runQuery(key, () => fnRef.current(), retry, true);
  }, [key, retry]);
  const hasData = entry?.data !== undefined;
  const hasErr = entry?.error !== undefined;
  return {
    data: entry?.data as T | undefined,
    error: entry?.error,
    isLoading: enabled && !hasData && !hasErr,
    isFetching: !!entry?.promise,
    isError: hasErr,
    isSuccess: hasData,
    refetch,
  };
}

// Fixed-length arrays only (rules of hooks). All callers in this codebase
// pass a static-length array.
export function useQueries<T>({ queries }: { queries: QueryOptions<T>[] }): QueryResult<T>[] {
  const results: QueryResult<T>[] = [];
  for (const q of queries) {
    // eslint-disable-next-line react-hooks/rules-of-hooks
    results.push(useQuery(q));
  }
  return results;
}

/** SSR-safe convenience for query consumers that only care about reduced-motion. */
export function prefersReducedMotion() {
  if (typeof window === "undefined" || !window.matchMedia) return false;
  try {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
}
