// =============================================================
// streamrip.ts — streamrip.fun resolver.
//
// Page → mirror tokens (/get?t=…) → 302 → presigned Cloudflare R2 object.
// There is no headless browser, no embed and no HLS anywhere in this chain:
// the output is a direct .mkv/.mp4 object URL.
//
// This is a faithful port of scripts/streamrip.py (the deployed runtime is a
// Cloudflare Worker, which cannot spawn a Python process). Same anchors, same
// single /get hop, same magic-byte probe, same sort order, same payload —
// keep the two in sync if the site changes.
//
// Nothing here fetches the media itself: mirrors are probed with a 16-byte
// Range request so a dead or non-video object is dropped before we hand a
// link to the user.
// =============================================================

import {
  createLimiter,
  emptyPayload,
  errorPayload,
  expiryOf,
  isExpired,
  isLive,
  isTransportError,
  mapPool,
  parseSize,
  QUALITY_RANK,
  sleep,
  sortDirect,
  splitLabel,
  statusForError,
  statusOf,
  withDeadline,
  type DirectPayload,
  type DirectResult,
  type DirectStatus,
} from "@/lib/directLinks";
import { parseReleaseLanguages } from "@/lib/releaseLanguages";
import { formatReleaseTags, parseReleaseTags } from "@/lib/releaseTags";

export { isExpired, isLive, splitLabel };

export const STREAMRIP_BASE = "https://streamrip.fun";

const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 " +
  "(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

const PAGE_HEADERS: Record<string, string> = {
  "user-agent": UA,
  "accept-language": "en-US,en;q=0.9",
  accept: "text/html,application/xhtml+xml,*/*;q=0.8",
};

/**
 * The title page is a Next.js render that is usually ~0.5 s but regularly
 * takes 3–6 s on a cold upstream. A 5 s cap turned those into "network
 * error" answers, so the cap sits above the slow tail.
 */
const PAGE_TIMEOUT_MS = 9_000;
/** A third-party page is untrusted input; never read one whole into memory. */
const MAX_BODY_CHARS = 2_000_000;
const HOP_TIMEOUT_MS = 4_000;
/** A probe that hasn't answered by now is a dead link, not a slow one. */
const PROBE_TIMEOUT_MS = 4_000;
/**
 * Stage budgets, in the order the stages run. Measured upstream: the title
 * page answers in ~0.5s, a /get hop in ~200ms, a Google CDN probe in ~2.2s.
 * The whole scrape therefore lands in ~4–5s and can never outlive these.
 */
/**
 * The page stage is allowed two attempts inside this budget. Upstream is
 * regularly 0.5 s, occasionally 6–12 s; the modal gives a source 25 s, and the
 * hops below still fit (11 + 4 + 4.5 s).
 */
const PAGE_BUDGET_MS = 11_000;
const HOP_BUDGET_MS = 4_000;
const PROBE_BUDGET_MS = 4_500;
/**
 * /get hops in flight at once. The token endpoint throttles bursts — measured
 * at 4 it answers reliably, at 6+ it starts returning 200-with-no-Location —
 * so this stays put and dead mirrors are retried in a second pass instead.
 */
const WORKERS = 4;
/** Range probes in flight at once: separate CDN hosts, so no shared throttle. */
const PROBE_WORKERS = 10;
/** Mirrors that came back empty are retried at this concurrency. */
const RETRY_WORKERS = 3;
const RETRY_DELAY_MS = 300;
/**
 * Mirrors per page (quality then size, best first). Kept far above the ~21 a
 * real page carries so no listed file is dropped, but bounded so a runaway
 * page cannot spawn thousands of subrequests.
 */
const MAX_MIRRORS = 40;
/** Resolved sets are reused for 30 minutes so repeat views don't re-scrape. */
const CACHE_TTL_MS = 30 * 60 * 1000;
/** A title with nothing live is not re-scraped on every modal open. */
const MISS_TTL_MS = 60 * 1000;
const CACHE_MAX_ENTRIES = 200;

const ANCHOR = /<a href="(\/get\?t=[^"]+)"[^>]*class="[^"]*group[^"]*"[^>]*>([\s\S]*?)<\/a>/g;
const TEXTS = />([^<>]+)</g;
const NO_LINKS = ["no links yet", "couldn't find download links"];

export type StreamripMediaType = "movie" | "tv" | "anime" | "tmdb";

export interface StreamripTarget {
  type: StreamripMediaType;
  id: number | string;
  season?: number;
  episode?: number;
}

/** Same row shape as every other direct-file source. */
export type StreamripResult = DirectResult;
export type StreamripPayload = DirectPayload;

interface Mirror {
  href: string;
  quality: string;
  host: string;
  language: string;
  size: string;
  rank: number;
  bytes: number;
  /** The anchor's whole text, the only place the release tags appear. */
  text: string;
}

/** Only anchors inside the #downloads section carry mirror groups. */
function parseMirrors(html: string): Mirror[] {
  const cut = html.indexOf('id="downloads"');
  if (cut === -1) return [];
  const body = html.slice(cut);
  const out: Mirror[] = [];
  const seen = new Set<string>();

  for (const match of body.matchAll(ANCHOR)) {
    const href = match[1];
    if (seen.has(href)) continue;
    seen.add(href);

    const texts = [...match[2].matchAll(TEXTS)].map((text) => text[1].trim()).filter(Boolean);
    // Read each field from the whole anchor rather than fixed slots: a release
    // name can add a span, and a shift used to drop an otherwise live file.
    const text = texts.join(" ");
    const quality = /\b(\d{3,4}p|4k)\b/i.exec(text)?.[1] ?? "";
    if (!quality) continue;
    const size = /\d+(?:\.\d+)?\s*(?:GB|MB|TB)/i.exec(text)?.[0] ?? "";
    const host = texts[1] || new URL(href, STREAMRIP_BASE).hostname;

    out.push({
      href: new URL(href, STREAMRIP_BASE).toString(),
      quality,
      host,
      language: texts[2] ?? "",
      size,
      rank: QUALITY_RANK[quality.toLowerCase()] ?? 0,
      bytes: parseSize(size),
      text,
    });
  }
  return out;
}

function pageIsEmpty(html: string): boolean {
  const low = html.toLowerCase();
  return NO_LINKS.some((needle) => low.includes(needle));
}

async function fetchPage(url: string): Promise<{ html: string | null; error?: string }> {
  let lastError = "retries exhausted";
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(url, {
        headers: PAGE_HEADERS,
        redirect: "follow",
        signal: AbortSignal.timeout(PAGE_TIMEOUT_MS),
      });
      if (res.status === 404) return { html: null, error: "404" };
      if (res.status === 403 || res.status === 429 || res.status >= 500) {
        if (attempt < 1) {
          await sleep(400);
          continue;
        }
      }
      if (res.status !== 200) return { html: null, error: `http ${res.status}` };
      return { html: (await res.text()).slice(0, MAX_BODY_CHARS) };
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error);
      if (attempt < 1) await sleep(400);
    }
  }
  return { html: null, error: lastError };
}

function classifyUrl(url: string): string | null {
  const path = url.split("?")[0];
  const ext = path.slice(path.lastIndexOf(".") + 1).toLowerCase();
  return ["m3u8", "mpd", "mp4", "mkv", "webm"].includes(ext) ? ext : null;
}

const EBML = [0x1a, 0x45, 0xdf, 0xa3];

/**
 * 16-byte Range GET: EBML (matroska), `ftyp` at offset 4 (mp4), or a zero-led
 * header. Returns the container that was actually found, so a host that serves
 * files without an extension in the URL (Google's video CDN) still yields a
 * usable row.
 */
interface Probe {
  kind: string;
  /** Total object length when the response reports one, else 0. */
  bytes: number;
}

/** Total size of a ranged response: Content-Range carries it, else Content-Length. */
function lengthOf(headers: Headers): number {
  const total = Number(/\/(\d+)\s*$/.exec(headers.get("content-range") ?? "")?.[1]);
  const length =
    Number.isFinite(total) && total > 0 ? total : Number(headers.get("content-length") ?? 0);
  return Number.isFinite(length) && length > 0 ? length : 0;
}

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return "";
  const gb = bytes / 1e9;
  return gb >= 1 ? `${gb.toFixed(gb >= 10 ? 1 : 2)} GB` : `${Math.round(bytes / 1e6)} MB`;
}

async function probeMedia(url: string): Promise<Probe | null> {
  try {
    const res = await fetch(url, {
      headers: { "user-agent": UA, range: "bytes=0-15" },
      signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
    });
    if (res.status !== 200 && res.status !== 206) return null;

    const bytes = lengthOf(res.headers);

    // Read one chunk and drop the connection: a server that ignores Range
    // must not stream the whole object into the Worker.
    const reader = res.body?.getReader();
    if (!reader) return null;
    const chunk = await reader.read();
    void reader.cancel().catch(() => undefined);

    const head = chunk.value ?? new Uint8Array();
    if (head.length === 0) return null;
    const ebml = EBML.every((byte, index) => head[index] === byte);
    const zeroLed = head[0] === 0 && head[1] === 0 && head[2] === 0;
    const ftyp =
      head.length > 8 && String.fromCharCode(head[4], head[5], head[6], head[7]) === "ftyp";
    if (ebml || zeroLed) return { kind: "mkv", bytes };
    if (ftyp) return { kind: "mp4", bytes };

    // A container this probe doesn't know, but a video MIME type is still a
    // better signal than the dead-link verdict it would otherwise get.
    const type = (res.headers.get("content-type") || "").toLowerCase();
    if (type.startsWith("video/")) {
      const kind = type.includes("mp4") ? "mp4" : type.includes("webm") ? "webm" : "mkv";
      return { kind, bytes };
    }
    return null;
  } catch {
    return null;
  }
}

type Hop = { url: string } | { fail: { _fail: string; _err: string } };

/**
 * One /get hop. `attempts` is 1 in the first pass; the caller retries the
 * failures together afterwards so a throttled endpoint cannot hold the whole
 * queue behind its sleeps.
 */
async function resolveMirror(mirror: Mirror, attempts = 1): Promise<Hop> {
  let last: Hop = { fail: { _fail: mirror.href, _err: "retries exhausted" } };
  for (let attempt = 0; attempt < attempts; attempt++) {
    try {
      // One hop only. Never follow into the file: that would download it.
      const res = await fetch(mirror.href, {
        headers: { "user-agent": UA },
        redirect: "manual",
        signal: AbortSignal.timeout(HOP_TIMEOUT_MS),
      });
      const location = res.headers.get("location");
      if (location) {
        // The token endpoint has moved between R2 and Google's video CDN over
        // time. Any absolute file location is kept and the byte probe decides
        // whether it is real, so a host change cannot empty the result set.
        return { url: new URL(location, mirror.href).toString() };
      }
      last = { fail: { _fail: mirror.href, _err: `no location (${res.status})` } };
      if (res.status === 404) return last;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      last = { fail: { _fail: mirror.href, _err: message } };
    }
    if (attempt + 1 < attempts) await sleep(RETRY_DELAY_MS);
  }
  return last;
}

/**
 * The anchor's third cell is the language ("English"), and on a row with no
 * size the site puts "Size unknown" there instead.
 */
function languageOf(mirror: Mirror): string {
  const text = mirror.language.trim();
  if (!text || /size\s*unknown|^unknown$/i.test(text) || /\d/.test(text)) return "";
  return text;
}

/**
 * Google's video CDN links carry no file name at all, so a download would save
 * as an opaque hash. The container plus the release's own quality/host is the
 * most a name can say.
 */
function fileNameFor(url: string, mirror: Mirror, kind: string): string {
  const last = decodeURIComponent(new URL(url).pathname.split("/").pop() ?? "");
  if (/\.(?:mkv|mp4|m4v|webm|avi)$/i.test(last)) return last;
  const base = `${mirror.quality} ${mirror.size || ""} ${mirror.host}`.trim();
  const safe = base
    .replace(/[^\w.]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .toLowerCase();
  return `${safe || "streamrip"}.${kind}`;
}

function hopFail(mirror: Mirror, error = "scrape budget spent"): Hop {
  return { fail: { _fail: mirror.href, _err: error } };
}

function candidateUrls(target: StreamripTarget, id: number): string[] {
  const season = target.season ?? 1;
  const episode = target.episode ?? 1;
  if (target.type === "movie") return [`${STREAMRIP_BASE}/movie/${id}`];
  if (target.type === "tv") return [`${STREAMRIP_BASE}/tv/${id}/${season}/${episode}`];
  if (target.type === "anime") return [`${STREAMRIP_BASE}/anime/${id}/${episode}`];
  // Unknown type: movie first, then the first episode of season 1.
  return [`${STREAMRIP_BASE}/movie/${id}`, `${STREAMRIP_BASE}/tv/${id}/1/1`];
}

/**
 * Scrape one page and resolve every usable mirror on it.
 *
 * Three stages, each with its own budget: fetch the page, resolve every /get
 * token to a file location, then probe the locations that don't name their
 * container. Stage 1 failures are retried as one batch (a throttled endpoint
 * fails bursts, not single requests), so a live mirror is never skipped just
 * because it sat behind a retry sleep.
 */
async function scrape(
  pageUrl: string,
): Promise<{ status: DirectStatus; payload: StreamripPayload }> {
  const started = Date.now();
  const page = await withDeadline(fetchPage(pageUrl), started + PAGE_BUDGET_MS, {
    html: null,
    error: "page timeout",
  });
  if (!page.html) {
    const error = page.error ?? "no mirrors parsed";
    // A 404 page means the title isn't in the catalogue: an empty answer, not
    // a failed request. Everything else is the source failing to answer.
    if (error === "404") {
      return { status: 200, payload: emptyPayload(pageUrl, "not in the catalogue") };
    }
    const reason = isTransportError(error) ? "network error" : error;
    return {
      // 403 stays a refusal and a challenge becomes a 503; 502 is only for the
      // host being unreachable.
      status: statusForError(reason),
      payload: errorPayload(pageUrl, reason),
    };
  }

  const mirrors = parseMirrors(page.html);
  if (mirrors.length === 0) {
    if (pageIsEmpty(page.html)) {
      return { status: 200, payload: emptyPayload(pageUrl, "no links yet") };
    }
    return { status: 502, payload: errorPayload(pageUrl, "no mirrors parsed") };
  }

  const best = [...mirrors]
    .sort((a, b) => b.rank - a.rank || b.bytes - a.bytes)
    .slice(0, MAX_MIRRORS);
  const hopDeadline = Date.now() + HOP_BUDGET_MS;
  // Probes start as soon as a hop lands; they share one gate so the CDN never
  // sees a burst, and one deadline so a slow tail cannot hold the response.
  const probeDeadline = hopDeadline + PROBE_BUDGET_MS;
  const probeGate = createLimiter(PROBE_WORKERS);
  const pending: Promise<StreamripResult | { _fail: string; _err: string }>[] = [];
  const seenUrls = new Set<string>();

  const enqueue = (mirror: Mirror, url: string) => {
    if (seenUrls.has(url)) return;
    seenUrls.add(url);
    pending.push(
      probeGate(async () => {
        const known = classifyUrl(url);
        // The probe is what knows the container of an extension-less CDN link;
        // it also reports the object's length, which is the only size a row
        // whose page says "Size unknown" will ever have.
        const probe =
          !known || !mirror.size ? await withDeadline(probeMedia(url), probeDeadline, null) : null;
        const kind = known ?? probe?.kind;
        if (!kind) return { _fail: url, _err: "bytes not a media container" };

        const name = fileNameFor(url, mirror, kind);
        const tags = formatReleaseTags(parseReleaseTags(name, mirror.text));
        const languages = parseReleaseLanguages(name, mirror.text);
        const language = languageOf(mirror);
        const audio =
          languages.audio.length > 0 ? languages.audio : language ? [language] : undefined;
        const size = mirror.size || formatBytes(probe?.bytes ?? 0);
        const expiry = expiryOf(url);
        return {
          kind,
          url,
          filename: name,
          // The old fixed slots left an empty `quality |  | host` segment when a
          // row had no size, which read as a broken label.
          label: [mirror.quality, size, mirror.host].filter(Boolean).join(" | "),
          audio,
          subs: languages.subtitles.length > 0 ? languages.subtitles : undefined,
          tech: tags.length > 0 ? tags : undefined,
          expires_at: expiry.at,
          expires_soon: expiry.soon,
          referer: pageUrl,
          headers: {},
          drm: false,
          variants: [],
        };
      }),
    );
  };

  // One attempt per mirror, all in flight at the measured-safe rate.
  const firstPass = await mapPool(
    best,
    async (mirror) => {
      const hop = await withDeadline(resolveMirror(mirror, 1), hopDeadline, hopFail(mirror));
      if ("url" in hop) enqueue(mirror, hop.url);
      return hop;
    },
    WORKERS,
  );

  // The throttled ones get a second chance once the burst settles, and their
  // probes join the same queue.
  const retry = best.filter((_, index) => !("url" in firstPass[index]));
  if (retry.length > 0 && Date.now() < hopDeadline - RETRY_DELAY_MS) {
    await sleep(RETRY_DELAY_MS);
    await mapPool(
      retry,
      async (mirror) => {
        const hop = await withDeadline(resolveMirror(mirror, 1), hopDeadline, hopFail(mirror));
        if ("url" in hop) enqueue(mirror, hop.url);
      },
      RETRY_WORKERS,
    );
  }

  const rows = await Promise.all(pending);

  const good = sortDirect(rows.filter((row): row is StreamripResult => !("_fail" in row)));

  const failed = rows.filter((row): row is { _fail: string; _err: string } => "_fail" in row);
  if (good.length === 0) {
    return {
      status: 200,
      payload: emptyPayload(pageUrl, "no mirror resolved", { failures: failed.slice(0, 5) }),
    };
  }

  return {
    status: 200,
    payload: {
      source_page: pageUrl,
      count: good.length,
      results: good,
      failed: failed.length,
      state: "ok",
    },
  };
}

interface CacheEntry {
  at: number;
  payload: StreamripPayload;
  /** True for a "nothing live" answer, which is only reused for a few minutes. */
  miss?: boolean;
}

// Per-isolate cache. Paired with `cache-control: no-store` on the route so a
// CDN never replays a presigned URL, and with a 30-minute TTL so repeat views
// don't re-scrape.
const cache = new Map<string, CacheEntry>();

function cacheKeyFor(target: StreamripTarget, id: number): string {
  return `${target.type}:${id}:${target.season ?? 0}:${target.episode ?? 0}`;
}

/**
 * Resolve a title to direct file URLs.
 *
 * A cached set is only served while every URL is comfortably inside its
 * signature window; anything expired or about to expire triggers a re-scrape.
 * If that re-scrape fails, still-live cached URLs are served rather than
 * nothing.
 */
export async function resolveStreamrip(
  target: StreamripTarget,
): Promise<{ status: DirectStatus; payload: StreamripPayload; cached: boolean }> {
  const id = Math.trunc(Number(target.id));
  if (!Number.isFinite(id) || id <= 0) {
    return { status: 422, payload: { source_page: "", error: "404", last_hop: "" }, cached: false };
  }

  const key = cacheKeyFor(target, id);
  const hit = cache.get(key);
  // A title that just came back empty is answered from that miss rather than
  // scraped again on the next modal open.
  if (hit && Date.now() - hit.at < MISS_TTL_MS) {
    return { status: statusOf(hit.payload), payload: hit.payload, cached: true };
  }
  const cachedLive =
    hit && !hit.miss && Date.now() - hit.at < CACHE_TTL_MS
      ? (hit.payload.results ?? []).filter((result) => isLive(result) && !result.expires_soon)
      : [];
  if (hit && cachedLive.length > 0) {
    return {
      status: 200,
      payload: {
        source_page: hit.payload.source_page,
        count: cachedLive.length,
        results: cachedLive,
        failed: hit.payload.failed ?? 0,
        state: "ok",
      },
      cached: true,
    };
  }

  let last: { status: DirectStatus; payload: StreamripPayload } | null = null;
  for (const pageUrl of candidateUrls(target, id)) {
    last = await scrape(pageUrl);
    if (last.status === 200 && (last.payload.results ?? []).length > 0) {
      cache.set(key, { at: Date.now(), payload: last.payload });
      if (cache.size > CACHE_MAX_ENTRIES) {
        const oldest = [...cache.entries()].sort((a, b) => a[1].at - b[1].at).slice(0, 50);
        for (const [staleKey] of oldest) cache.delete(staleKey);
      }
      return { status: 200, payload: last.payload, cached: false };
    }
  }

  // A failed refresh can still fall back to the previous live set.
  const previous = hit && !hit.miss ? (hit.payload.results ?? []).filter(isLive) : [];
  if (previous.length > 0) {
    return {
      status: 200,
      payload: {
        source_page: hit!.payload.source_page,
        count: previous.length,
        results: previous,
        failed: hit!.payload.failed ?? 0,
        state: "ok",
      },
      cached: true,
    };
  }

  const payload = last?.payload ?? emptyPayload("", "no files yet");
  // A transport failure says nothing about the catalogue: retry it next open.
  if (!isTransportError(payload.error)) {
    cache.set(key, { at: Date.now(), payload, miss: true });
  }
  return { status: statusOf(payload), payload, cached: false };
}
