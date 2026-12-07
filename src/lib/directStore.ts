// =============================================================
// directStore.ts — client-side persistence for resolved results.
//
// A presigned URL is dead past its `expires_at`, so the store is deliberately
// short-lived: results older than 30 minutes are re-resolved, and nothing is
// ever kept longer than four hours. Entries are keyed by source + media id
// (plus season/episode for shows) so reopening the same title is instant and
// two sources never overwrite each other.
// =============================================================

import { isExpired, type DirectPayload, type DirectResult } from "@/lib/directLinks";
import { setItemSafe } from "@/lib/safeStorage";

const STORAGE_KEY = "ww.direct.v1";
const MISS_KEY = "ww.direct.miss.v1";
/** A source that just came back empty is not asked again for this long. */
export const DIRECT_MISS_MS = 5 * 60 * 1000;
const MAX_MISSES = 120;
/** Hard ceiling: never cache a URL longer than four hours. */
export const DIRECT_MAX_MS = 4 * 60 * 60 * 1000;
const MAX_ENTRIES = 60;

export type DirectSource =
  "streamrip" | "vidvault" | "khdhub" | "hdhub4u" | "animeflix" | "vidrift" | "vidsrcparty";

export interface DirectEntry {
  key: string;
  source: DirectSource;
  mediaId: string;
  type: string;
  fetchedAt: number;
  source_page: string;
  results: DirectResult[];
}

export function directKey(
  source: DirectSource,
  type: string,
  id: number | string,
  season?: number,
  episode?: number,
): string {
  return `${source}:${type}:${id}:${season ?? 0}:${episode ?? 0}`;
}

function readAll(): Record<string, DirectEntry> {
  if (typeof window === "undefined") return {};
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? "{}");
    return parsed && typeof parsed === "object" ? (parsed as Record<string, DirectEntry>) : {};
  } catch {
    return {};
  }
}

function writeAll(entries: Record<string, DirectEntry>) {
  if (typeof window === "undefined") return;
  const now = Date.now();
  const keep = Object.values(entries)
    .filter((entry) => entry && now - entry.fetchedAt < DIRECT_MAX_MS)
    .sort((a, b) => b.fetchedAt - a.fetchedAt)
    .slice(0, MAX_ENTRIES);
  const trimmed: Record<string, DirectEntry> = {};
  for (const entry of keep) trimmed[entry.key] = entry;
  setItemSafe(STORAGE_KEY, JSON.stringify(trimmed));
}

/**
 * A stored row is only rendered as an anchor, so its URL must be a real
 * download target: same-origin /api/… (the redeem and proxy routes) or plain
 * http(s). Anything else (`javascript:`, `data:`, an off-site page) is
 * dropped rather than handed to the DOM.
 */
function isSafeRowUrl(url: unknown): boolean {
  if (typeof url !== "string" || !url) return false;
  if (url.startsWith("/api/")) return true;
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

/** Stored results for a title, with anything past its signature already dropped. */
export function readDirect(key: string): DirectEntry | null {
  if (!key) return null;
  const entry = readAll()[key];
  if (!entry || !Array.isArray(entry.results)) return null;
  if (Date.now() - entry.fetchedAt > DIRECT_MAX_MS) return null;
  const results = entry.results.filter((result) => isSafeRowUrl(result?.url) && !isExpired(result));
  if (results.length === 0) return null;
  return { ...entry, results };
}

export function writeDirect(
  key: string,
  source: DirectSource,
  mediaId: string,
  type: string,
  payload: DirectPayload,
): DirectEntry | null {
  const results = (payload.results ?? []).filter(
    (result) => isSafeRowUrl(result?.url) && !isExpired(result),
  );
  if (!key || results.length === 0) return null;
  const entry: DirectEntry = {
    key,
    source,
    mediaId,
    type,
    fetchedAt: Date.now(),
    source_page: payload.source_page,
    results,
  };
  writeAll({ ...readAll(), [key]: entry });
  return entry;
}

function readMisses(): Record<string, number> {
  if (typeof window === "undefined") return {};
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(MISS_KEY) ?? "{}");
    return parsed && typeof parsed === "object" ? (parsed as Record<string, number>) : {};
  } catch {
    return {};
  }
}

/**
 * Whether this key came back with nothing recently. Sources are scraped
 * upstream, so re-asking a known-empty one on every modal open only costs a
 * round trip; the miss expires on its own.
 */
export function readMiss(key: string): boolean {
  if (!key) return false;
  const at = readMisses()[key];
  return typeof at === "number" && Date.now() - at < DIRECT_MISS_MS;
}

export function writeMiss(key: string) {
  if (!key || typeof window === "undefined") return;
  const now = Date.now();
  const keep = Object.entries({ ...readMisses(), [key]: now })
    .filter(([, at]) => typeof at === "number" && now - at < DIRECT_MISS_MS)
    .sort((a, b) => b[1] - a[1])
    .slice(0, MAX_MISSES);
  setItemSafe(MISS_KEY, JSON.stringify(Object.fromEntries(keep)));
}

export function clearMiss(key: string) {
  if (!key) return;
  const misses = readMisses();
  if (!Object.prototype.hasOwnProperty.call(misses, key)) return;
  delete misses[key];
  setItemSafe(MISS_KEY, JSON.stringify(misses));
}
