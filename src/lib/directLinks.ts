// =============================================================
// directLinks.ts — the contract shared by every direct-file source.
//
// streamrip.fun and vidvault.to both resolve a title to plain .mkv/.mp4
// objects and hand the UI the same row: url, kind, label, expiry. The label
// format is "1080p | 1.3 GB | Host" everywhere; split it on `|` for display.
// Keeping the shape and its helpers here means the scrapers, the client store
// and the UI cannot drift apart.
// =============================================================

export interface DirectResult {
  kind: string;
  url: string;
  /**
   * File name to save as, when the URL alone cannot carry it. A row whose `url`
   * is a link back into this app (resolved on click) would otherwise download
   * as the route's name, without an extension.
   */
  filename?: string;
  /**
   * Audio tracks the release file name advertises, e.g. ["Hindi", "English"].
   * Empty when the name says nothing about languages.
   */
  audio?: string[];
  /** Subtitle languages the file name advertises, e.g. ["English"]. */
  subs?: string[];
  /**
   * Technical tags read off the file name, already display-ready and ordered:
   * ["Dolby Vision", "WEB-DL", "HEVC", "DDP 5.1", "18.4 Mbps"].
   */
  tech?: string[];
  /** "1080p | 1.5 GB | Beacon" — split on `|` for display. */
  label: string;
  expires_at: number | null;
  expires_soon: boolean;
  referer: string;
  /** Always empty unless the signature lives in a header (nothing so far). */
  headers: Record<string, string>;
  /** Always false: none of these hosts encrypt their files. */
  drm: boolean;
  variants: unknown[];
}

/**
 * What a source is actually saying. `empty` is a successful scrape that found
 * no files (a title that hasn't been released, or whose mirrors are all dead),
 * so it answers 200 instead of pretending the request was invalid. `error`
 * means the source itself could not be read (timeout, 5xx, throttle).
 */
export type DirectState = "ok" | "empty" | "error";

/**
 * HTTP status a source may answer with. 422 is reserved for a page that
 * loaded but carried no links, 404 for a post that is gone, 451 for a legal
 * takedown. 403 and 503 name *why* a source refused (a plain refusal or a
 * Cloudflare challenge); 502 means only that the source could not be reached
 * at all (DNS, TLS, timeout, upstream 5xx).
 */
export type DirectStatus = 200 | 403 | 404 | 422 | 451 | 502 | 503;

export interface DirectPayload {
  source_page: string;
  count?: number;
  results?: DirectResult[];
  failed?: number;
  error?: string;
  last_hop?: string;
  failures?: { _fail: string; _err: string }[];
  state?: DirectState;
}

/** Re-resolve this long before a URL's signature actually runs out. */
export const EXPIRY_WARN_S = 900;

/** A clean "the source has nothing for this title" answer. */
export function emptyPayload(
  sourcePage: string,
  error = "no files yet",
  extra: Partial<DirectPayload> = {},
): DirectPayload {
  return {
    source_page: sourcePage,
    count: 0,
    results: [],
    failed: 0,
    error,
    last_hop: sourcePage,
    state: "empty",
    ...extra,
  };
}

/** The source could not be read at all; the title says nothing either way. */
export function errorPayload(sourcePage: string, error: string): DirectPayload {
  return { source_page: sourcePage, error, last_hop: sourcePage, state: "error" };
}

/** A Cloudflare interstitial: a 403 page that is a challenge, not a refusal. */
const CHALLENGE_RE = /cloudflare|challenge|cf_clearance|just a moment|cf-browser-verification/i;
/** A plain refusal: the host answered, it just said no. */
const FORBIDDEN_RE = /forbidden|\b403\b/i;

/**
 * Status that names the layer a source failed at. Keeping the refusal and the
 * challenge apart matters: the download modal never caches a 502-looking
 * answer as a miss, and "forbidden" is a token/header bug while "unreachable"
 * is the network's.
 */
export function statusForError(message: string | undefined): DirectStatus {
  const text = message ?? "";
  if (CHALLENGE_RE.test(text)) return 503;
  if (FORBIDDEN_RE.test(text)) return 403;
  return 502;
}

/** HTTP status for a payload: only a broken source is not a 200. */
export function statusOf(payload: DirectPayload): DirectStatus {
  return payload.state === "error" ? statusForError(payload.error) : 200;
}

/** True when a scraper message describes transport, not the catalogue. */
export function isTransportError(message: string | undefined): boolean {
  return /network|timeout|timed out|fetch failed|ECONN|ENOTFOUND|429|rate limit|http 5\d\d/i.test(
    message ?? "",
  );
}

export const QUALITY_RANK: Record<string, number> = {
  "2160p": 2160,
  "4k": 2160,
  "1440p": 1440,
  "1080p": 1080,
  "720p": 720,
  "480p": 480,
  "360p": 360,
};

/** Display parts of a result label. All three are optional in practice. */
/** A whole label segment that is nothing but a byte size. */
const LABEL_SIZE_RE = /^[\d.,]+\s*(?:TB|TIB|GB|GIB|MB|MIB|KB|KIB)$/i;

/**
 * `"1080p | 1.5 GB | Beacon"` → the three slots. The size is located by its
 * shape, not by position: a source that leaves the size out (or puts a tech
 * tag before it) used to shift the host into slot 1, so the row silently
 * showed the host where the size belongs and the size nowhere at all.
 */
export function splitLabel(label: string): { quality: string; size: string; host: string } {
  const parts = label.split("|").map((part) => part.trim());
  const quality = parts[0] || "";
  const sizeIndex = parts.findIndex((part, index) => index > 0 && LABEL_SIZE_RE.test(part));
  const size = sizeIndex === -1 ? "" : parts[sizeIndex];
  const host = parts.filter((part, index) => index > 0 && index !== sizeIndex && part).join(" | ");
  return { quality, size, host };
}

/** Query params that make a URL unique per request, not per file. */
const VOLATILE_PARAMS = new Set([
  "x-amz-signature",
  "x-amz-date",
  "x-amz-credential",
  "x-amz-expires",
  "x-amz-security-token",
  "signature",
  "sig",
  "expires",
  "policy",
]);

/**
 * A URL with its per-request signature noise removed. The query is kept: a
 * redeem link names its file there (`/api/vidrift?row=…`), so comparing paths
 * alone used to fold every row of such a source into one.
 */
function objectKey(url: string): string {
  try {
    const parsed = new URL(url, "http://local.invalid");
    const params = [...parsed.searchParams.entries()]
      .filter(([key]) => !VOLATILE_PARAMS.has(key.toLowerCase()))
      .sort(([a], [b]) => a.localeCompare(b));
    const query = new URLSearchParams(params).toString();
    return `${parsed.host}${parsed.pathname}${query ? `?${query}` : ""}`;
  } catch {
    return url;
  }
}

/**
 * The same object behind two gateways. The release name identifies the file —
 * paths and signatures differ per mirror and per resolve — so a named row is
 * matched on name, container, quality and size. A row without a name falls
 * back to its whole URL, query included, because that is the only identity it
 * has left.
 */
function rowIdentity(row: DirectResult): string {
  const name = (row.filename ?? "").trim().toLowerCase();
  if (name) {
    const { quality, size } = splitLabel(row.label ?? "");
    return `n|${row.kind}|${quality}|${size}|${name}`;
  }
  return `u|${objectKey(row.url)}`;
}

/**
 * Drop rows that name the same file. Two mirrors resolving to one object give
 * the UI identical name/size/container and only a different signature, which
 * reads as a duplicated download.
 */
export function dedupeResults<T extends DirectResult>(results: readonly T[]): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const row of results) {
    if (!row || typeof row.url !== "string") continue;
    const key = rowIdentity(row);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(row);
  }
  return out;
}

export function parseSize(value: string): number {
  const match = /([\d.]+)\s*(TB|TIB|GB|GIB|MB|MIB|KB|KIB)/i.exec(value);
  if (!match) return 0;
  const amount = Number(match[1]);
  const unit = match[2].toUpperCase();
  // A 1.4 TB release used to parse as 0 bytes, which sorted it last and hid
  // it from the "10 GB+" filter.
  const factor =
    unit === "TB" || unit === "TIB"
      ? 1 << 40
      : unit === "GB" || unit === "GIB"
        ? 1 << 30
        : unit === "MB" || unit === "MIB"
          ? 1 << 20
          : 1 << 10;
  return Math.round(amount * factor);
}

export const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Resolve `work`, but give up at `deadline` (epoch ms) and return `fallback`.
 *
 * A scraper that follows a dead gateway can spend several timeouts in a row on
 * one mirror; this bounds that so a title the user opened still answers with
 * whatever the live mirrors produced.
 */
export async function withDeadline<T>(work: Promise<T>, deadline: number, fallback: T): Promise<T> {
  // The race below abandons `work` when the deadline wins, so its rejection
  // has to be handled here or it surfaces as an unhandled rejection.
  void work.catch(() => undefined);
  const remaining = deadline - Date.now();
  if (remaining <= 0) return fallback;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      work,
      new Promise<T>((resolve) => {
        timer = setTimeout(() => resolve(fallback), remaining);
      }),
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

export function isExpired(result: DirectResult): boolean {
  return typeof result.expires_at === "number" && result.expires_at * 1000 <= Date.now();
}

/** A stored URL is only served while it still has more than a minute left. */
export function isLive(result: DirectResult): boolean {
  return typeof result.expires_at !== "number" || result.expires_at * 1000 - Date.now() > 60_000;
}

/** Presigned-URL lifetime from the SigV4 query string, when the host signs at all. */
export function expiryOf(url: string): { at: number | null; soon: boolean } {
  const date = /X-Amz-Date=(\d{8}T\d{6}Z)/.exec(url);
  const window = /X-Amz-Expires=(\d+)/.exec(url);
  if (!date || !window) return { at: null, soon: false };
  const iso = date[1].replace(
    /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/,
    "$1-$2-$3T$4:$5:$6Z",
  );
  const signed = Date.parse(iso);
  if (!Number.isFinite(signed)) return { at: null, soon: false };
  const at = Math.floor((signed + Number(window[1]) * 1000) / 1000);
  return { at, soon: at - Date.now() / 1000 < EXPIRY_WARN_S };
}

/** Quality desc, size desc, and anything about to expire last. */
export function sortDirect<T extends DirectResult>(results: T[]): T[] {
  return [...results].sort(
    (a, b) =>
      Number(a.expires_soon) - Number(b.expires_soon) ||
      qualityRankOf(b.label) - qualityRankOf(a.label) ||
      sizeBytesOf(b.label) - sizeBytesOf(a.label),
  );
}

/**
 * Normalised quality of a label: "1080p", "2160p" (4K folds into it), or ""
 * when the label carries no quality at all. `splitLabel` is checked first so a
 * host or filename cannot outvote the quality slot.
 */
export function qualityKeyOf(label: string): string {
  const { quality } = splitLabel(label);
  const text = `${quality} ${label}`;
  const match = /(2160|1440|1080|720|576|480|360)\s*p\b/i.exec(text);
  if (match) return `${match[1]}p`;
  return /\b4k\b/i.test(text) ? "2160p" : "";
}

export function qualityRankOf(label: string): number {
  return QUALITY_RANK[qualityKeyOf(label)] ?? 0;
}

/** Bytes named by a label's size slot, 0 when there is no size. */
export function sizeBytesOf(label: string): number {
  return parseSize(splitLabel(label).size) || parseSize(label);
}

/** Display order for container types; unknown types sort last. */
export const KIND_ORDER = ["mkv", "mp4", "m4v", "webm", "avi"];

export type DirectSortMode = "best" | "quality" | "size" | "type";

/** Sort a result list by quality, size or container; `best` keeps the default. */
export function sortDirectBy<T extends DirectResult>(
  results: T[],
  mode: DirectSortMode,
  ascending = false,
): T[] {
  if (mode === "best") return sortDirect(results);
  const direction = ascending ? 1 : -1;
  const expiry = (row: T) => Number(row.expires_soon);
  const type = (row: T) => {
    const index = KIND_ORDER.indexOf(row.kind.toLowerCase());
    return index === -1 ? KIND_ORDER.length : index;
  };

  return [...results].sort((a, b) => {
    // Expiring links always sort to the end, regardless of direction, so a
    // user scanning by quality or size does not land on a link about to die.
    if (mode === "size") {
      return expiry(a) - expiry(b) || direction * (sizeBytesOf(a.label) - sizeBytesOf(b.label));
    }
    if (mode === "type") {
      return (
        expiry(a) - expiry(b) ||
        direction * (type(a) - type(b)) ||
        direction * (sizeBytesOf(a.label) - sizeBytesOf(b.label))
      );
    }
    // quality is the named axis here; size breaks ties in the same direction.
    return (
      expiry(a) - expiry(b) ||
      direction * (qualityRankOf(a.label) - qualityRankOf(b.label)) ||
      direction * (sizeBytesOf(a.label) - sizeBytesOf(b.label))
    );
  });
}

/**
 * A reusable concurrency gate. Unlike `mapPool` it accepts work at any time, so
 * a second stage (byte probes) can start as soon as the first stage (token
 * hops) produces a URL instead of waiting for every hop to finish.
 */
export function createLimiter(limit: number) {
  let active = 0;
  const queue: (() => void)[] = [];

  const drain = () => {
    while (active < limit) {
      const start = queue.shift();
      if (!start) return;
      active++;
      start();
    }
  };

  return <T>(task: () => Promise<T>): Promise<T> =>
    new Promise<T>((resolve, reject) => {
      queue.push(() => {
        task()
          .then(resolve, reject)
          .finally(() => {
            active--;
            drain();
          });
      });
      drain();
    });
}

/** Bounded-concurrency map, the same shape as the reference scripts' pools. */
export async function mapPool<T, R>(
  items: T[],
  worker: (item: T) => Promise<R>,
  limit: number,
): Promise<R[]> {
  const out = new Array<R>(items.length);
  let cursor = 0;
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const index = cursor++;
      out[index] = await worker(items[index]);
    }
  });
  await Promise.all(runners);
  return out;
}
