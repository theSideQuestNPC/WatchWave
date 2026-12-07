// =============================================================
// 4khdhub.ts — 4khdhub.one resolver.
//
// Verified chain (every hop live-checked, 2026-12-01):
//   /?s=<title>                    -> movie-card anchors (SLUG urls)
//   /<slug>-movie-<n>/             -> download-group sections, 2 gateways each
//   greenmotors.club/?id=<b64>     -> s('o',<b64>) + cookie xla=s4t
//   (decoded locally)              -> b64 -> b64 -> rot13 -> b64 -> JSON{ w, l, o }
//   greenmotors.cc/homelander/     -> mediator page for `l` (a WordPress blog,
//                                     not a file host: sorts last)
//   hubdrive/hubcloud.<tld> /file|/drive/<id>
//                                  -> var url = '.../hubcloud.php?host&id&token'
//   <generator>/hubcloud.php       -> signed r2 / pixel / hbplay anchors
//   <signed r2>                    -> final .mkv
//
// Host TLDs rotate (hubcloud.xyz -> .one -> .dad -> .mov, generator moves
// between gamerxyt.com and siblings). Nothing below pins a TLD; only the
// path shapes /drive/ /file/ and the hub name are matched.
//
// The gateway payload is 62-symbol base64: it never contains '+' or '/', and
// some slots arrive as bytes outside the alphabet entirely. Those slots are the
// quotes and colons between JSON keys, so a straight atob() desyncs and
// JSON.parse dies.
//
// Decoding therefore never drops an unknown slot: it is carried as a marker
// through every layer and solved by a printable-ASCII constrained search that
// stops the instant a keyed value decodes to a URL. The mangling is not
// uniform — one payload family on the same page still decodes through plain
// b64x2 — so both operation orders are tried at every layer and the pipeline
// itself is searched, not assumed.
//
// The JSON key is 'o' (host link) on the current build, 'l' on the older
// HubDrive one; both are read, plus a shape-independent inline regex. `w` is
// the mediator's wait in seconds and carries no link. `o` is always tried
// before `l`, because `l` resolves to a page with no anchors on it.
//
// Observed quirks, all handled below:
//   • `l` ships mangled as "homelandes,/" — misspelt AND with a stray comma
//     before the slash. A strict `homelander/` test misses it, so the mediator
//     match is loose and the comma is normalised away.
//   • Both anchors on a row usually decode to the SAME hubdrive id. The
//     "HubDrive" and "HubCloud" buttons are one target, so rows dedupe on the
//     resolved drive id, never on the gateway URL.
//   • hubdrive answers 200 with a "File not found !" body for a dead id.
//     That is a miss, not a page — short-circuit it.
//   • The xla cookie is stamped for 4 minutes (stck('xla',"s4t",4)), and the
//     payload for 180s, so a gateway URL is only worth following immediately.
//   • The FSL anchor carries id="fsl" and the page appends '1' + current
//     minute to it client-side unless it is an r2 URL. Without that suffix the
//     link 404s, so the buster is applied here too.
//   • The 10Gbps button points at pixel.<host>/?id=<blob>, but the generator
//     reads ?link= — with ?id= it alerts and leaves the button href null. It is
//     rewritten to ?link=<file url> and only walked when direct probes fail.
//
// Detail pages are SLUG based (/inception-movie-509/), never /movie/<id>.
//
// Failure contract:
//   no file blocks on the page  -> "no links yet" (422, cached briefly)
//   404 on the detail page      -> 404 (cached)
//   403 with a CF interstitial  -> 503 (never cached)
//   403 without one             -> 403 (never cached)
//   451 upstream                -> 451 (never cached)
//   transport / timeout         -> 502 (never cached)
//   any downstream hop chokes   -> last_hop + Retry
//
// Finals are proxied through /api/download-file, never handed to the browser
// raw. Query strings are NEVER stripped — the r2 links are SigV4 signed.
// =============================================================

import {
  createLimiter,
  expiryOf,
  mapPool,
  sleep,
  sortDirect,
  withDeadline,
  type DirectPayload,
  type DirectResult,
} from "@/lib/directLinks";
import { isProxyableUrl } from "@/lib/fileHosts";
import { parseReleaseLanguages } from "@/lib/releaseLanguages";
import { formatReleaseTags, parseReleaseTags } from "@/lib/releaseTags";

export const KHDHUB_BASE = "https://4khdhub.one";
export const KHDHUB_REFERER = `${KHDHUB_BASE}/`;

const DEBUG = false;
function log(...args: unknown[]): void {
  if (DEBUG) console.log("[4khdhub]", ...args);
}

const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 " +
  "Chrome/131.0.0.0 Safari/537.36";

const PAGE_HEADERS: Record<string, string> = {
  "user-agent": UA,
  accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
  "accept-language": "en-US,en;q=0.9",
  referer: KHDHUB_REFERER,
};

/** The gateway stamps this for 4 minutes; it is not a session token. */
const GATEWAY_COOKIE = "xla=s4t";

const TIMEOUT_MS = 4_500;
/** One post's mirrors stop being tried once this window is spent. */
const SCRAPE_BUDGET_MS = 8_000;
const WORKERS = 6;
/** Byte probes in flight at once — they hit different hosts, not one gateway. */
const PROBE_WORKERS = 4;
const MAX_ITEMS = 80;
/** Search + detail-page discovery budget, before the mirror stage starts. */
const SEARCH_BUDGET_MS = 5_000;
const MAX_PROBES = 6;
/** Unknown 6-bit slots searched per layer. */
const MAX_UNKNOWN = 8;
/** Node ceiling for one constrained search. */
const MAX_REPAIRS = 60_000;
/**
 * A third-party page is attacker-controlled input; reading it whole let a
 * hostile host exhaust the isolate's memory. Every parse below only looks at
 * the top of the document, so the rest is trimmed here once.
 */
const MAX_BODY_CHARS = 2_000_000;
/** A transient retry wait. Long sleeps were most of this scraper's latency. */
const RETRY_DELAY_MS = 300;

const CACHE_TTL_MS = 30 * 60 * 1000;
/** A post with nothing live is answered from cache instead of re-scraped. */
const MISS_TTL_MS = 60 * 1000;
const CACHE_MAX_ENTRIES = 200;

/**
 * The card markup has been served in three attribute orders. A single
 * hard-coded order silently returns zero cards the moment they shuffle, and a
 * zero-card search is indistinguishable from a dead host. Each pattern is tried
 * until one yields cards. The live order is the first one.
 */
const RE_CARD_PATTERNS = [
  /<a\s+href="([^"]+)"\s+class="movie-card"\s+aria-label="([^"]*)"/gi,
  /<a\s+class="movie-card"\s+href="([^"]+)"\s+aria-label="([^"]*)"/gi,
  /<a\s+[^>]*class="movie-card"[^>]*href="([^"]+)"[^>]*aria-label="([^"]*)"/gi,
];
const RE_SLUG = /-(movie|series)-(\d+)\/?$/i;
const RE_GROUP = /<section[^>]+class="[^"]*download-group[^"]*"[^>]*>([\s\S]*?)<\/section>/gi;
const RE_FORMAT =
  /<span[^>]+class="[^"]*format-label[^"]*"[^>]*>([^<]*)<\/span>\s*<span[^>]+class="[^"]*format-source[^"]*"[^>]*>([^<]*)<\/span>/i;
const RE_ITEM_SPLIT = /class="download-item/;
const RE_ITEM_TITLE = /download-title-text"[^>]*>([^<]*)</i;
// Older markup put the release name in the toggle header, not a
// download-title-text span.
const RE_HEADER_TITLE =
  /class="[^"]*download-header[^"]*"[^>]*>[\s\S]*?font-semibold"[^>]*>([\s\S]*?)<br/i;
const RE_ITEM_FILE = /class="file-title"[^>]*>([^<]*)</i;
const RE_ITEM_SIZE = />\s*(\d+(?:\.\d+)?\s*(?:GB|MB))\s*</i;
const RE_ANCHOR_ID =
  /<a[^>]+href="(https?:\/\/[^"]+[?&]id=[A-Za-z0-9+/=]+)"[^>]*>([\s\S]*?)<\/a>/gi;
const RE_ANY_ANCHOR = /<a[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
/** The FSL button, in either attribute order. */
const RE_FSL_TAG = /<a\b[^>]*\bid=["']fsl["'][^>]*>/gi;
const RE_HREF = /href=["']([^"']+)["']/i;
const RE_EPISODE = /Episode[-\s]?(\d{1,3})/i;
const RE_SXXEYY = /\bS(\d{1,2})\s*E(\d{1,3})\b/i;
const RE_PACK = /\bS(\d{1,2})\b/i;
const RE_QUALITY = /\b(2160|1440|1200|1080|720|576|480|360)\s*p\b/i;
const RE_TITLE_TAG = /<title>([\s\S]*?)<\/title>/i;
const RE_FILE_EXT = /\.(mkv|mp4|m4v|avi)(?:\?|$)/i;
const RE_ANY_URL = /https?:\/\/[^\s'"<>\\]+/g;
/** A hubcloud/hubdrive drive or file page, before the api hop. */
const RE_DRIVE = /\/drive\//;
const RE_FILE_PAGE = /\/file\//;
/** Hosts whose page is the browser-only hop to the file. */
/** The 10Gbps generator. It takes ?link=, never ?id=. */
const RE_PIXEL = /\/\/pixel\.[^/]+\//i;
/**
 * The mediator page: a real page with no file anchors of its own. Matched
 * loosely and without the trailing slash — the live payload misspells it
 * "homelandes,/" and a strict test would rank it as a normal host.
 */
const RE_MEDIATOR = /greenmotors\.[a-z.]+\/homelande/i;
/** hubdrive's own soft-404. It is a 200 with no anchors, not an error. */
const RE_HUB_MISS = /File not found|file you are trying to access cannot be found/i;
/** A Cloudflare interstitial body. */
const RE_CHALLENGE = /just a moment|cf-chl|challenge-platform|_cf_chl_opt/i;
/** A keyed JSON value in a decoded payload, whatever the key is called. */
const RE_VALUE = /"(?:o|url|link|l)"\s*[:;.]?\s*"([^"]*)"/g;

const ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
};

function decodeEntities(value: string): string {
  return value.replace(/&(#?\w+);/g, (whole, name: string) => ENTITIES[name] ?? whole);
}

/**
 * A captured href can carry a newline: the gateway ids are long base64 and get
 * hard-wrapped in the source. One split id is a 422 that looks like a parser
 * bug, so every captured href goes through this before anything else.
 */
function cleanHref(value: string): string {
  return value.replace(/\s+/g, "").trim();
}

function stripTags(value: string): string {
  return decodeEntities(value.replace(/<[^>]*>/g, " "))
    .replace(/\s+/g, " ")
    .trim();
}

// ---- status contract ---------------------------------------------------

type KhdhubStatus = 200 | 403 | 404 | 422 | 451 | 502 | 503;

/** 502 is transport only; a refusal must never be dressed up as one. */
function statusFor(error: unknown, upstream: number, hadBlocks: boolean): KhdhubStatus {
  if (error instanceof ChallengeError) return 503;
  if (upstream === 451) return 451;
  if (upstream === 404) return 404;
  if (upstream === 403) return 403;
  if (upstream === 502 || upstream === 0) return 502;
  if (upstream === 200 && !hadBlocks) return 422;
  return 502;
}

/**
 * Only answers that describe the catalogue are remembered. A 403, a 451 or a
 * dropped connection says nothing about whether the post has links, so caching
 * those serves a stale failure over a freshly deployed fix.
 */
function cacheable(status: KhdhubStatus): boolean {
  return status === 404 || status === 422;
}

/** A 403 that is actually Cloudflare, not the host refusing us. */
class ChallengeError extends Error {
  constructor(readonly url: string) {
    super(`cloudflare challenge at ${url}`);
    this.name = "ChallengeError";
  }
}

// ---- base64 / rot13 ----------------------------------------------------

const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
const B64_URL = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
/** Placeholder for a 6-bit slot the gateway mangled. Resolved by search. */
const UNKNOWN = "\u0001";

function sixBitValue(ch: string): number {
  const i = B64.indexOf(ch);
  if (i >= 0) return i;
  return B64_URL.indexOf(ch); // -1 when unknown, including UNKNOWN itself
}

function toValues(input: string): number[] {
  return Array.from(input.replace(/[\s=]/g, ""), sixBitValue);
}

function rot13(value: string): string {
  return value.replace(/[a-zA-Z]/g, (c) => {
    const base = c <= "Z" ? 90 : 122;
    let v = c.charCodeAt(0) + 13;
    if (v > base) v -= 26;
    return String.fromCharCode(v);
  });
}

interface PackOptions {
  /** Called with every partial result; return true to stop the search. */
  probe?: (partial: string) => boolean;
  maxNodes?: number;
  maxResults?: number;
  /** Allow non-printable bytes anywhere, for layers that decode to binary. */
  relaxed?: boolean;
}

/**
 * Pack 6-bit values to a string, branching over every unknown slot. Unknown
 * bytes are the quotes and colons between JSON keys, so the search is pruned
 * to printable ASCII — a handful of candidates survive per slot. The trailing
 * 16 slots are unconstrained because the payload ends in junk.
 */
function pack(values: number[], opts: PackOptions = {}): string[] {
  const maxNodes = opts.maxNodes ?? MAX_REPAIRS;
  const maxResults = opts.maxResults ?? 4;
  const tail = Math.max(0, values.length - 16);
  const results: string[] = [];
  let nodes = 0;
  let done = false;

  const walk = (i: number, buf: number, bits: number, out: string): void => {
    if (done) return;
    if (++nodes > maxNodes) {
      done = true;
      return;
    }
    if (i === values.length) {
      results.push(out);
      if (results.length >= maxResults) done = true;
      return;
    }

    const fixed = values[i];
    const span = fixed < 0 ? 64 : 1;

    for (let k = 0; k < span; k++) {
      const v = fixed < 0 ? k : fixed;
      const nb = ((buf << 6) | v) & 0xffff;
      const nbits = bits + 6;

      if (nbits >= 8) {
        const byte = (nb >> (nbits - 8)) & 0xff;
        if (!opts.relaxed && i < tail && (byte < 0x20 || byte === 0x7f)) continue;
        const next = out + String.fromCharCode(byte);
        if (opts.probe?.(next)) {
          done = true;
          return;
        }
        walk(i + 1, nb, nbits - 8, next);
      } else {
        walk(i + 1, nb, nbits, out);
      }
      if (done) return;
    }
  };

  walk(0, 0, 0, "");
  return results;
}

/** Decode one layer. Printable pass first, binary fallback if that dies. */
function decodeLayer(input: string, probe?: (partial: string) => boolean): string[] {
  if (!input) return [];
  const values = toValues(input);
  if (values.length === 0) return [];
  if (values.filter((v) => v < 0).length > MAX_UNKNOWN) return [];

  const strict = pack(values, probe ? { probe } : {});
  if (strict.length > 0) return strict;

  return pack(values, {
    ...(probe ? { probe } : {}),
    relaxed: true,
    maxResults: 2,
    maxNodes: Math.floor(MAX_REPAIRS / 4),
  });
}

function b64Loose(input: string): string {
  const [first] = pack(toValues(input), { maxResults: 1 });
  return first ?? "";
}

/**
 * A decoded value is either the URL itself or base64 of it. Unknown slots are
 * kept and searched, because the mangling lands inside the value too.
 */
function urlFromValue(value: string): string | null {
  const trimmed = cleanHref(value.replace(/\\\//g, "/")).replace(/,\//g, "/").replace(/\/,+/g, "/");
  if (/^https?:\/\//i.test(trimmed)) return trimmed;

  // \u0001 is this module's UNKNOWN sentinel (what `pack` returns for a slot
  // it could not resolve), so it must survive the character filter.
  // eslint-disable-next-line no-control-regex -- intentional sentinel, not a typo
  const cleaned = trimmed.replace(/[^A-Za-z0-9+/=_\-\u0001]/g, "");
  if (cleaned.length < 8) return null;

  for (const candidate of pack(toValues(cleaned), { maxResults: 2, maxNodes: 20_000 })) {
    const url = cleanHref(candidate.replace(/,\//g, "/").replace(/\/,+/g, "/"));
    if (/^https?:\/\//i.test(url)) return url;
  }
  return null;
}

// ---- helpers -----------------------------------------------------------

async function getText(
  url: string,
  attempts = 2,
  extra?: Record<string, string>,
): Promise<{ status: number; finalUrl: string; body: string }> {
  let last = { status: 0, finalUrl: url, body: "" };
  for (let attempt = 0; attempt < attempts; attempt++) {
    try {
      const res = await fetch(url, {
        headers: extra ? { ...PAGE_HEADERS, ...extra } : PAGE_HEADERS,
        redirect: "follow",
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      last = {
        status: res.status,
        finalUrl: res.url,
        body: (await res.text()).slice(0, MAX_BODY_CHARS),
      };
      // A 403 with an interstitial in it is a challenge, not a refusal — the
      // caller must be able to tell them apart instead of reporting "no result".
      if (res.status === 403 && RE_CHALLENGE.test(last.body)) {
        throw new ChallengeError(url);
      }
      if (res.status === 200 || res.status === 404 || res.status === 403 || res.status === 451) {
        return last;
      }
    } catch (error) {
      if (error instanceof ChallengeError) throw error;
      last = {
        status: 0,
        finalUrl: url,
        body: error instanceof Error ? error.message : String(error),
      };
    }
    if (attempt + 1 < attempts) {
      await sleep(RETRY_DELAY_MS + Math.random() * 200);
    }
  }
  return last;
}

function normalize(value: string): string {
  return value
    .toLowerCase()
    .replace(/&/g, "and")
    .replace(/[^a-z0-9]+/g, "");
}

function distance(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const curr: number[] = [i];
    for (let j = 1; j <= b.length; j++) {
      curr[j] = Math.min(
        prev[j] + 1,
        curr[j - 1] + 1,
        prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    }
    prev = curr;
  }
  return prev[b.length];
}

function titleScore(query: string, candidate: string): number {
  const q = normalize(query);
  const c = normalize(candidate);
  if (!q || !c) return 0;
  if (q === c) return 100;
  if (c.startsWith(q) || q.startsWith(c)) return 90;
  if (c.includes(q) || q.includes(c)) return 80;
  const ratio = 1 - distance(q, c) / Math.max(q.length, c.length);
  return ratio >= 0.65 ? Math.round(ratio * 70) : 0;
}

function encodeFileUrl(url: string): string {
  return url
    .replace(/ /g, "%20")
    .replace(/\[/g, "%5B")
    .replace(/\]/g, "%5D")
    .replace(/"/g, "%22")
    .replace(/\{/g, "%7B")
    .replace(/\}/g, "%7D")
    .replace(/\|/g, "%7C")
    .replace(/\^/g, "%5E");
}

function originOf(url: string): string {
  try {
    return new URL(url).origin + "/";
  } catch {
    return KHDHUB_REFERER;
  }
}

type FileExt = "mkv" | "mp4" | "m4v" | "avi";

function extOf(url: string): FileExt {
  const m = RE_FILE_EXT.exec(url);
  return m ? (m[1].toLowerCase() as FileExt) : "mkv";
}

function isFileUrl(url: string): boolean {
  return RE_FILE_EXT.test(url);
}

function r2Alive(url: string): boolean {
  if (!/r2\.cloudflarestorage\.com/i.test(url)) return true;
  try {
    const params = new URL(url).searchParams;
    const date = params.get("X-Amz-Date");
    const expires = params.get("X-Amz-Expires");
    if (!date || !expires) return true;
    const issued = Date.parse(
      `${date.slice(0, 4)}-${date.slice(4, 6)}-${date.slice(6, 8)}T` +
        `${date.slice(9, 11)}:${date.slice(11, 13)}:${date.slice(13, 15)}Z`,
    );
    if (!Number.isFinite(issued)) return true;
    return issued + Number(expires) * 1000 - Date.now() > 60_000;
  } catch {
    return true;
  }
}

// ---- search ------------------------------------------------------------

export interface KhdhubTarget {
  type: "movie" | "tv";
  id: string | number;
  title?: string | undefined;
  year?: number | undefined;
  season?: number | undefined;
  episode?: number | undefined;
}

interface Card {
  url: string;
  kind: "movie" | "tv";
  title: string;
  score: number;
}

async function fetchMeta(
  type: "movie" | "tv",
  id: string,
  base?: string,
): Promise<{ title?: string; year?: number }> {
  try {
    const relative = `/api/public/tmdb/${encodeURIComponent(type)}/${encodeURIComponent(id)}`;
    // A relative URL throws in a server handler — callers that run inside a
    // route pass their origin so this stays an absolute request there.
    const res = await fetch(base ? new URL(relative, base).toString() : relative);
    if (!res.ok) return {};
    const data = (await res.json()) as Record<string, unknown>;
    const title = (data.title ?? data.name) as string | undefined;
    const date = (data.release_date ?? data.first_air_date) as string | undefined;
    const year = date ? Number(date.slice(0, 4)) : NaN;
    return {
      title: title || undefined,
      year: Number.isFinite(year) ? year : undefined,
    };
  } catch {
    return {};
  }
}

async function searchCards(query: string): Promise<Card[]> {
  const { status, body } = await getText(`${KHDHUB_BASE}/?s=${encodeURIComponent(query)}`, 2);
  if (status !== 200) return [];

  for (const pattern of RE_CARD_PATTERNS) {
    const cards: Card[] = [];
    for (const m of body.matchAll(pattern)) {
      const href = cleanHref(m[1]);
      const slug = RE_SLUG.exec(href);
      if (!slug) continue;
      cards.push({
        url: href.startsWith("http") ? href : new URL(href, KHDHUB_BASE).toString(),
        kind: slug[1].toLowerCase() === "series" ? "tv" : "movie",
        title: decodeEntities(m[2])
          .replace(/\s+details$/i, "")
          .trim(),
        score: 0,
      });
    }
    // Break on the first order that yields cards; an empty result means this
    // build is not the one the pattern was written for.
    if (cards.length > 0) {
      log("search", query, "->", cards.length, "cards");
      return cards;
    }
  }
  log("search", query, "-> 0 cards");
  return [];
}

// ---- detail page -------------------------------------------------------

interface Mirror {
  url: string;
  label: string;
}

interface Item {
  title: string;
  filename: string;
  format: string;
  size: string;
  quality: string;
  season: number;
  episode: number;
  mirrors: Mirror[];
}

function qualityOf(value: string): string {
  const m = RE_QUALITY.exec(value);
  if (m) return `${m[1]}p`;
  if (/\b4k\b/i.test(value)) return "2160p";
  return "";
}

/** Read the mirrors out of one item block and build the item, or null. */
function itemFromBlock(block: string, format: string, fallbackTitle: string): Item | null {
  const title = stripTags(
    RE_ITEM_TITLE.exec(block)?.[1] ?? RE_HEADER_TITLE.exec(block)?.[1] ?? fallbackTitle,
  );
  const filename = stripTags(RE_ITEM_FILE.exec(block)?.[1] ?? "");
  if (!title && !filename) return null;

  const mirrors: Mirror[] = [];
  for (const a of block.matchAll(RE_ANCHOR_ID)) {
    const url = cleanHref(decodeEntities(a[1]));
    if (!url) continue;
    mirrors.push({
      url,
      label:
        stripTags(a[2])
          .replace(/&nbsp;/gi, "")
          // The button reads "Download HubCloud"; the row already says it is a
          // download, and the host is the part that identifies the mirror.
          .replace(/^download\s+/i, "")
          .trim() || "mirror",
    });
  }
  if (mirrors.length === 0) return null;

  const text = `${title} ${filename}`;
  const sxx = RE_SXXEYY.exec(text);
  const ep = RE_EPISODE.exec(text);
  const packMatch = RE_PACK.exec(text);

  return {
    title: title || filename,
    filename,
    format,
    size: (RE_ITEM_SIZE.exec(block)?.[1] ?? "").trim(),
    quality: qualityOf(text) || qualityOf(format),
    season: sxx ? Number(sxx[1]) : packMatch ? Number(packMatch[1]) : 0,
    episode: ep ? Number(ep[1]) : sxx ? Number(sxx[2]) : 0,
    mirrors,
  };
}

/**
 * The current series markup: one `episode-download-item` per file, with the
 * release name in `episode-file-title`, the episode and size in `badge-psa` /
 * `badge-size`, and the mirrors inside `episode-links`. It carries the season
 * in the file name (`…S27E01…`), not in the URL, so the block is the unit.
 */
function itemsFromEpisodeRows(html: string): Item[] {
  const out: Item[] = [];
  for (const raw of html.split('class="episode-download-item"').slice(1)) {
    const block = raw.slice(0, 8_000);
    const title = stripTags(
      /class="episode-file-title"[^>]*>([\s\S]*?)<\/div>/i.exec(block)?.[1] ?? "",
    );
    const linksHtml = /class="episode-links"[^>]*>([\s\S]*?)<\/div>/i.exec(block)?.[1] ?? "";

    const mirrors: Mirror[] = [];
    for (const a of linksHtml.matchAll(/<a[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi)) {
      const url = cleanHref(decodeEntities(a[1]));
      if (!url || !/^https?:\/\//i.test(url)) continue;
      if (mirrors.some((m) => m.url === url)) continue;
      const label =
        stripTags(a[2])
          .replace(/&nbsp;/gi, "")
          .replace(/^download\s+/i, "")
          .trim() || "mirror";
      mirrors.push({ url, label });
    }
    if (mirrors.length === 0) continue;

    const badge = stripTags(/class="badge-psa"[^>]*>([\s\S]*?)<\/span>/i.exec(block)?.[1] ?? "");
    const size = stripTags(/class="badge-size"[^>]*>([\s\S]*?)<\/span>/i.exec(block)?.[1] ?? "");
    const sxx = RE_SXXEYY.exec(title);
    const episodeNumber = sxx ? Number(sxx[2]) : Number(RE_EPISODE.exec(badge)?.[1] ?? 0);

    out.push({
      title,
      filename: title,
      format: qualityOf(title),
      size,
      quality: qualityOf(title),
      season: sxx ? Number(sxx[1]) : 0,
      episode: episodeNumber,
      mirrors,
    });
    if (out.length >= MAX_ITEMS) break;
  }
  return out;
}

function parseItems(html: string): Item[] {
  const items: Item[] = [];

  // 1. labelled download-group sections — the shape this site has used.
  const groups: { section: string; format: string }[] = [];
  for (const group of html.matchAll(RE_GROUP)) {
    const section = group[1];
    const fmt = RE_FORMAT.exec(section);
    groups.push({
      section,
      format: fmt ? `${decodeEntities(fmt[1]).trim()} ${decodeEntities(fmt[2]).trim()}`.trim() : "",
    });
  }

  for (const { section, format } of groups) {
    for (const block of section.split(RE_ITEM_SPLIT).slice(1)) {
      const item = itemFromBlock(block, format, "");
      if (item) items.push(item);
      if (items.length >= MAX_ITEMS) return items;
    }
  }
  if (items.length > 0) return items;

  // 2. per-file episode rows (`episode-download-item`), the series shape.
  items.push(...itemsFromEpisodeRows(html));
  if (items.length > 0) return items;

  // 3. the page no longer wraps items in `<section class="download-group">`:
  // they can sit directly under `<div class="space-y-4">`. Run the same parser
  // over the whole document as one unlabelled group.
  for (const block of html.split(RE_ITEM_SPLIT).slice(1)) {
    const item = itemFromBlock(block, "", "");
    if (item) items.push(item);
    if (items.length >= MAX_ITEMS) return items;
  }
  if (items.length > 0) return items;

  // 3. neither container present: take every id= anchor and give it the
  // quality from its own 400-char lead-in, so an unlabelled page still yields
  // rows instead of an empty catalogue.
  const seen = new Set<string>();
  for (const a of html.matchAll(RE_ANY_ANCHOR)) {
    const url = cleanHref(decodeEntities(a[1]));
    if (!url || !/[?&]id=/.test(url) || seen.has(url)) continue;
    const at = a.index ?? 0;
    const context = html.slice(Math.max(0, at - 400), at);
    const quality = qualityOf(context);
    const label =
      stripTags(a[2])
        .replace(/&nbsp;/gi, "")
        .trim() || "mirror";
    seen.add(url);
    items.push({
      title: label,
      filename: "",
      format: "",
      size: "",
      quality,
      season: 0,
      episode: 0,
      mirrors: [{ url, label }],
    });
    if (items.length >= MAX_ITEMS) break;
  }
  return items;
}

function postYear(html: string): number {
  const m = RE_TITLE_TAG.exec(html);
  if (!m) return 0;
  const y = /\((19|20)\d{2}\)/.exec(decodeEntities(m[1]));
  return y ? Number(y[0].replace(/[()]/g, "")) : 0;
}

async function findPost(target: KhdhubTarget): Promise<string> {
  const want: "movie" | "tv" = target.type === "tv" ? "tv" : "movie";
  const query = target.title?.trim();
  if (!query) throw new Error("no title for search");

  // Search plus candidate detail pages are bounded too: the mirror stage that
  // follows has its own budget, and together they stay inside one modal open.
  const deadline = Date.now() + SEARCH_BUDGET_MS;
  const cards = (await searchCards(query)).filter((c) => c.kind === want);
  if (cards.length === 0) throw new Error(`no ${want} result for "${query}"`);

  for (const c of cards) c.score = titleScore(query, c.title);
  cards.sort((a, b) => b.score - a.score);

  const strong = cards.filter((c) => c.score >= 95);
  const rest = cards.filter((c) => c.score < 95);
  const candidates = [...strong, ...rest].slice(0, 3);

  for (const candidate of candidates) {
    if (Date.now() > deadline) break;
    const page = await withDeadline(getText(candidate.url, 2), deadline, {
      status: 0,
      finalUrl: candidate.url,
      body: "",
    });
    if (page.status !== 200) continue;

    const year = postYear(page.body);
    if (target.year && year && Math.abs(target.year - year) > 1) {
      log("year mismatch", year, "vs", target.year, candidate.url);
      continue;
    }
    if (parseItems(page.body).length > 0) return candidate.url;
  }
  throw new Error(`no post with links for "${query}"`);
}

// ---- gateway unwrap ----------------------------------------------------

function gatewayPayload(html: string): string | null {
  const m =
    /s\('o','([^']+)'/.exec(html) ?? /localStorage\.setItem\(\s*'o'\s*,\s*'([^']+)'/.exec(html);
  return m ? cleanHref(m[1]) : null;
}

/** Host links first, the mediator last: it answers but carries no anchors. */
function gatewayRank(url: string): number {
  if (RE_MEDIATOR.test(url)) return 3;
  if (/hubdrive/i.test(url)) return 0;
  if (/hubcloud/i.test(url)) return 1;
  if (RE_DRIVE.test(url) || RE_FILE_PAGE.test(url) || isFileUrl(url)) return 0;
  return 2;
}

// payload -> (b64 | rot13)* -> JSON{ w, l, o } -> host url
export function decodeGateway(html: string): string[] {
  const payload = gatewayPayload(html);
  if (!payload) return [];

  const found: string[] = [];
  const seen = new Set<string>();

  const push = (value: string): void => {
    for (const m of value.matchAll(RE_ANY_URL)) {
      const url = cleanHref(m[0]).replace(/,\//g, "/").replace(/\/,+/g, "/");
      if (!/^https?:\/\//i.test(url) || seen.has(url)) continue;
      seen.add(url);
      found.push(url);
    }
  };

  // Stop the moment a keyed value decodes to a URL.
  const probe = (partial: string): boolean => {
    for (const m of partial.matchAll(RE_VALUE)) {
      const url = urlFromValue(m[1]);
      if (!url || seen.has(url)) continue;
      seen.add(url);
      found.push(url);
      return true;
    }
    return false;
  };

  const visit = (text: string, depth: number): void => {
    if (depth > 4 || !text || found.length >= 6) return;
    push(text);
    if (found.length >= 6) return;

    for (const candidate of decodeLayer(text, probe)) {
      push(candidate);
      visit(candidate, depth + 1);
      if (found.length >= 6) return;
    }
    visit(rot13(text), depth + 1);
  };

  visit(payload, 0);
  return [...new Set(found)].sort((a, b) => gatewayRank(a) - gatewayRank(b));
}

async function unwrapGateway(gatewayUrl: string): Promise<string[]> {
  const res = await getText(gatewayUrl, 2, {
    referer: KHDHUB_REFERER,
    cookie: GATEWAY_COOKIE,
  });
  if (!res.body) return [];

  const targets = decodeGateway(res.body);
  if (targets.length > 0) {
    log("gateway ->", targets.map((t) => t.slice(0, 60)).join(" "));
    return targets;
  }

  // A page that loaded but decoded to nothing is the gateway changing its
  // payload, not a dead mirror. Log what was actually there (the payload, or
  // the shape of the page when there is no payload) so the next format change
  // reads as "decoded nothing" instead of a generic 422.
  console.warn(
    "[4khdhub] gateway decoded nothing",
    JSON.stringify({
      url: gatewayUrl.slice(0, 120),
      status: res.status,
      final: res.finalUrl.slice(0, 120),
      payload: gatewayPayload(res.body)?.slice(0, 80) ?? null,
      body: res.body.slice(0, 300),
    }),
  );

  // last resort: the gateway itself bounces to the decoder page
  const hop = /location\.href\s*=\s*'([^']+)'/.exec(res.body);
  if (!hop) return [];
  const page = await getText(new URL(hop[1], gatewayUrl).toString(), 1, {
    referer: gatewayUrl,
    cookie: GATEWAY_COOKIE,
  });
  return [...page.body.matchAll(RE_ANY_URL)]
    .map((m) => cleanHref(m[0]))
    .filter((url) => !RE_MEDIATOR.test(url))
    .slice(0, 3);
}

// ---- drive / api pages -------------------------------------------------

function collectAnchors(html: string): string[] {
  const out: string[] = [];
  for (const m of html.matchAll(/<a[^>]+href="([^"]+)"/gi)) {
    const href = cleanHref(decodeEntities(m[1]));
    if (href) out.push(href);
  }
  return out;
}

/**
 * The FSL button, with the cache-buster the page applies client-side. Non-r2
 * FSL hrefs get '1' + current minute appended; without it they 404.
 */
function collectFsl(html: string): string[] {
  const out: string[] = [];
  for (const tag of html.matchAll(RE_FSL_TAG)) {
    const href = RE_HREF.exec(tag[0])?.[1];
    if (!href) continue;
    let url = cleanHref(decodeEntities(href));
    if (!/^https?:\/\//i.test(url)) continue;
    if (!/r2\.cloudflarestorage\.com/i.test(url)) url += `1${new Date().getMinutes()}`;
    if (!out.includes(url)) out.push(url);
  }
  return out;
}

function decodeApiUrl(html: string): string | null {
  const m =
    /var\s+url\s*=\s*'([^']+)'/.exec(html) ??
    /var\s+url\s*=\s*"([^"]+)"/.exec(html) ??
    /id="download"[^>]+href="([^"]+)"/.exec(html);
  return m ? cleanHref(decodeEntities(m[1])) : null;
}

function linkParam(url: string): string | null {
  // Only http(s): nothing downstream can serve ftp:, so such a row is a dead
  // download the user would click and lose.
  const m = /[?&]link=((?:https?)%3A[^&]+|https?:[^&]+)/i.exec(cleanHref(url));
  if (!m) return null;
  let value = m[1];
  try {
    value = decodeURIComponent(value);
  } catch {
    /* keep raw */
  }
  return /^https?:\/\//i.test(value) ? cleanHref(value) : null;
}

function pixeldrainApi(url: string): string | null {
  const m = /pixeldrain\.[a-z.]+\/u\/([A-Za-z0-9_-]+)/i.exec(url);
  return m ? `https://pixeldrain.dev/api/file/${m[1]}?download` : null;
}

interface Buckets {
  r2: string[];
  ext: string[];
  link: string[];
  gen: string[];
  pixel: string[];
}

function bucket(anchors: string[], finalUrl?: string): Buckets {
  const out: Buckets = { r2: [], ext: [], link: [], gen: [], pixel: [] };
  const seen = new Set<string>();

  for (const raw of [...anchors, ...(finalUrl ? [finalUrl] : [])]) {
    const url = cleanHref(raw);
    if (!url || seen.has(url)) continue;
    seen.add(url);
    if (/workers\.dev/i.test(url)) continue;

    // The 10Gbps generator: it takes ?link=, and its own ?id= form dead-ends.
    if (RE_PIXEL.test(url)) {
      out.pixel.push(url);
      continue;
    }
    if (/r2\.cloudflarestorage\.com/i.test(url)) {
      if (r2Alive(url)) out.r2.push(url);
      continue;
    }
    const pixel = pixeldrainApi(url);
    if (pixel) {
      out.ext.push(pixel);
      continue;
    }
    if (/gpdl\./i.test(url)) {
      out.gen.push(url);
      continue;
    }
    const linked = linkParam(url);
    if (linked) {
      out.link.push(linked);
      continue;
    }
    if (isFileUrl(url)) out.ext.push(url);
  }
  return out;
}

async function playable(url: string): Promise<boolean> {
  const google = /googleusercontent\.com/i.test(url);
  // Typed as a plain header bag: a conditional object would infer
  // `range?: undefined`, which RequestInit does not accept.
  const headers: Record<string, string> = {
    "user-agent": UA,
    referer: KHDHUB_REFERER,
  };
  if (!google) headers.range = "bytes=0-";

  const verdict = async (res: Response): Promise<boolean> => {
    if (res.status < 200 || res.status >= 400) return false;
    const type = (res.headers.get("content-type") || "").toLowerCase();
    if (/(json|text\/html)/.test(type)) return false;
    try {
      await res.body?.cancel();
    } catch {
      /* already consumed */
    }
    return true;
  };

  try {
    const res = await fetch(url, {
      method: google ? "HEAD" : "GET",
      headers,
      redirect: "follow",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    // A CDN that refuses HEAD is not a dead file; ask for one byte instead.
    if (google && (res.status === 405 || res.status === 501 || res.status === 403)) {
      const ranged = await fetch(url, {
        headers: { ...headers, range: "bytes=0-0" },
        redirect: "follow",
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      return verdict(ranged);
    }
    return verdict(res);
  } catch {
    return false;
  }
}

/**
 * Every URL in `list` that answered like a real file, in the given order. The
 * probes run together (they are separate hosts), so returning all of them is
 * no slower than returning the first one — and it no longer hides mirrors the
 * user could have used.
 */
async function playableAll(list: string[], gate: <T>(task: () => Promise<T>) => Promise<T>) {
  const unique = [...new Set(list)].slice(0, MAX_PROBES * 2);
  if (unique.length === 0) return [];
  const checks = await Promise.all(unique.map((url) => gate(() => playable(url))));
  const live = unique.filter((_, index) => checks[index]);
  for (const url of unique) {
    if (!live.includes(url)) log("unplayable", url.slice(0, 70));
  }
  return live;
}

/**
 * gpdl is a redirector, not a file: follow it to the ?link= payload first.
 * pixel.* is a generator that ignores its own ?id= and reads ?link=, so it is
 * rewritten onto the best known file URL instead of being fetched as-is.
 */
async function expandGenerators(list: string[], fallback?: string): Promise<string[]> {
  const out: string[] = [];
  for (const url of list.slice(0, MAX_PROBES)) {
    const target = RE_PIXEL.test(url)
      ? `${originOf(url)}?link=${encodeURIComponent(fallback ?? "")}`
      : url;
    if (RE_PIXEL.test(url) && !fallback) continue;

    const hop = await getText(target, 1, { referer: KHDHUB_REFERER });
    const linked =
      linkParam(hop.finalUrl) ??
      linkParam(hop.body) ??
      collectAnchors(hop.body)
        .map(linkParam)
        .find((v): v is string => !!v) ??
      null;
    if (linked) out.push(linked);
  }
  return out;
}

/** All live file URLs the buckets hold; generators are only walked when needed. */
async function resolveBuckets(b: Buckets): Promise<string[]> {
  const gate = createLimiter(PROBE_WORKERS);
  const direct = await playableAll([...b.r2, ...b.ext, ...b.link], gate);
  if (direct.length > 0) return direct;
  const fallback = b.r2[0] ?? b.ext[0];
  return playableAll(await expandGenerators([...b.gen, ...b.pixel], fallback), gate);
}

// ---- mirror resolve ----------------------------------------------------

const fileOnly = (urls: string[]) =>
  urls.filter((url) => !RE_DRIVE.test(url) && !RE_FILE_PAGE.test(url));

async function resolveDrive(driveUrl: string, postUrl: string): Promise<string[]> {
  const res = await getText(driveUrl, 2, {
    referer: postUrl,
    cookie: GATEWAY_COOKIE,
  });
  if (!res.body) return [];

  // hubdrive answers 200 with its own soft-404. There is nothing to parse, and
  // running the api-hop over it just burns the budget on a dead id.
  if (RE_HUB_MISS.test(res.body)) {
    log("hub miss", driveUrl.slice(0, 60));
    return [];
  }

  const fromDrive = bucket(collectAnchors(res.body), res.finalUrl);
  fromDrive.ext.unshift(...collectFsl(res.body));
  const direct = fileOnly(await resolveBuckets(fromDrive));
  if (direct.length > 0) return direct;

  const api = decodeApiUrl(res.body);
  if (!api) return [];

  const apiPage = await getText(api, 2, {
    referer: originOf(driveUrl),
    cookie: GATEWAY_COOKIE,
  });
  const fromApi = bucket(collectAnchors(apiPage.body), apiPage.finalUrl);
  fromApi.ext.unshift(...collectFsl(apiPage.body));
  const resolved = fileOnly(await resolveBuckets(fromApi));
  if (resolved.length > 0) return resolved;

  const pixel = collectAnchors(apiPage.body).find((a) => RE_PIXEL.test(a));
  if (!pixel) return [];

  const hop = await getText(pixel, 2, { referer: originOf(driveUrl) });
  return fileOnly(await resolveBuckets(bucket(collectAnchors(hop.body), hop.finalUrl)));
}

/**
 * A gateway yields several candidates, best first. Each is tried in turn: one
 * dead host no longer costs the whole mirror, and a mediator that answers with
 * no anchors falls through to the next candidate instead of ending the chain.
 */
async function resolveMirror(mirror: Mirror, postUrl: string): Promise<string[]> {
  // A mirror can already BE the file: a gateway can hand out a .mkv directly,
  // and running that through unwrapGateway fetches it as HTML and dies. Probe
  // it here, before the gateway stage, and never unwrap it.
  if (isFileUrl(mirror.url)) {
    return (await playable(mirror.url)) ? [mirror.url] : [];
  }

  const gateways = await unwrapGateway(mirror.url);

  // Both anchors on a row usually resolve to the same drive id; the "HubDrive"
  // and "HubCloud" buttons are one target. Collapse them before spending hops.
  const unique: string[] = [];
  for (const gateway of gateways) {
    if (!unique.some((u) => u === gateway)) unique.push(gateway);
  }

  for (const gateway of unique) {
    if (isFileUrl(gateway)) {
      if (await playable(gateway)) return [gateway];
      continue;
    }

    if (RE_DRIVE.test(gateway) || RE_FILE_PAGE.test(gateway)) {
      const rows = await resolveDrive(gateway, postUrl);
      if (rows.length > 0) return rows;
      continue;
    }

    if (/hubdrive|hubcloud/i.test(gateway)) {
      const hub = await getText(gateway, 2, { referer: postUrl });
      if (RE_HUB_MISS.test(hub.body)) continue;
      const drive = collectAnchors(hub.body).find((a) => RE_DRIVE.test(a) || RE_FILE_PAGE.test(a));
      if (drive) {
        const rows = await resolveDrive(drive, postUrl);
        if (rows.length > 0) return rows;
        continue;
      }
      const rows = await resolveBuckets(bucket(collectAnchors(hub.body), hub.finalUrl));
      if (rows.length > 0) return rows;
      continue;
    }

    const page = await getText(gateway, 2, { referer: postUrl });
    if (RE_HUB_MISS.test(page.body)) continue;
    const rows = await resolveBuckets(bucket(collectAnchors(page.body), page.finalUrl));
    if (rows.length > 0) return rows;
  }

  return [];
}

// ---- scraper -----------------------------------------------------------

interface ResolveOutcome {
  results: DirectResult[];
  lastHop: string;
  status: KhdhubStatus;
  reason?: string;
}

async function resolveOne(target: KhdhubTarget, postUrl: string): Promise<ResolveOutcome> {
  const page = await getText(postUrl, 2);
  const items = page.status === 200 ? parseItems(page.body) : [];

  if (page.status !== 200) {
    return {
      results: [],
      lastHop: postUrl,
      status: statusFor(null, page.status, false),
      reason: page.status === 404 ? "404" : `detail page ${page.status}`,
    };
  }

  if (items.length === 0) {
    return { results: [], lastHop: postUrl, status: 422, reason: "no links yet" };
  }

  // A TV request with no matching season/episode must yield nothing rather
  // than fall back to every row on the page — that is what made season 1 and
  // season 2 return identical (season 27's) files.
  let selected: Item[] = target.type === "tv" ? [] : items;
  if (target.type === "tv") {
    const season = target.season ?? 1;
    const episode = target.episode ?? 1;
    const exact = items.filter((i) => i.episode === episode && (!i.season || i.season === season));
    const seasonOnly = items.filter((i) => i.season === season && i.episode === 0);
    // Only fall back to "any season" when the page carries no season numbers
    // at all (movies / unlabeled pages). When items DO carry seasons, a
    // requested season that matches nothing must stay empty instead of
    // silently returning another season's files (SVU season 1 vs 2 both used
    // to return season 27's rows).
    const hasSeasons = items.some((i) => i.season > 0);
    const byEpisode = hasSeasons ? [] : items.filter((i) => i.episode === episode);
    if (exact.length > 0) selected = exact;
    else if (byEpisode.length > 0) selected = byEpisode;
    else if (seasonOnly.length > 0) selected = seasonOnly;
  }

  if (selected.length === 0) {
    return {
      results: [],
      lastHop: postUrl,
      status: 422,
      reason: "no links for that season/episode",
    };
  }

  let lastHop = postUrl;
  const seen = new Set<string>();
  const deadline = Date.now() + SCRAPE_BUDGET_MS;

  // Every (item, mirror) pair is one chain; they are resolved together so a
  // post returns each mirror it actually proves, not just the first one alive.
  const pairs = selected.flatMap((item) => item.mirrors.map((mirror) => ({ item, mirror })));

  const resolved = await mapPool(
    pairs,
    async ({ item, mirror }): Promise<DirectResult[]> => {
      // Dead gateways cost a full timeout each; past the budget a chain is
      // abandoned rather than holding the whole list open.
      if (Date.now() > deadline) return [];

      let finals: string[] = [];
      try {
        // Several sequential hops per mirror: bound the whole chain, not just
        // the last request, or one dead gateway eats the budget.
        finals = await withDeadline(resolveMirror(mirror, postUrl), deadline, []);
      } catch (error) {
        log("mirror threw", error);
      }
      if (finals.length === 0) {
        lastHop = mirror.url;
        // An undecodable gateway is dropped, never shown as a "LINK" row: it
        // duplicates the real file's size and cannot download.
        return [];
      }

      const name = (item.filename || item.title || "video").replace(/"/g, "");
      // The file name is the only place a release states its audio tracks and
      // subtitles ("…Hindi.Telugu…ESub.mkv"), so read them off it once here.
      const languages = parseReleaseLanguages(item.filename, item.title, item.quality, item.format);
      const tech = formatReleaseTags(
        parseReleaseTags(item.filename, item.title, item.quality, item.format),
      );
      const rows: DirectResult[] = [];
      for (const final of finals) {
        const key =
          /\/drive\/([A-Za-z0-9]+)/.exec(final)?.[1] ??
          /\/file\/([A-Za-z0-9]+)/.exec(final)?.[1] ??
          final;
        if (seen.has(key)) continue;
        seen.add(key);

        const clean = encodeFileUrl(cleanHref(final));
        // Every 4khdhub row is served through the download proxy, so a host it
        // cannot reach must not become a row the user clicks and loses.
        if (!isProxyableUrl(clean)) continue; // [[CHECK: proxy]]
        const expiry = expiryOf(clean);
        rows.push({
          kind: extOf(clean),
          url: `/api/download-file?${new URLSearchParams({ u: clean, name }).toString()}`,
          label: [item.format || item.quality, item.size, mirror.label].filter(Boolean).join(" | "),
          audio: languages.audio,
          subs: languages.subtitles,
          tech,
          expires_at: expiry.at,
          expires_soon: expiry.soon,
          referer: postUrl,
          headers: {},
          drm: false,
          variants: [],
        });
      }
      return rows;
    },
    WORKERS,
  );

  const results = sortDirect(resolved.flat());
  return {
    results,
    lastHop,
    status: results.length > 0 ? 200 : 422,
    reason: results.length ? undefined : "mirror resolve failed",
  };
}

// ---- cache -------------------------------------------------------------

interface CacheEntry {
  at: number;
  payload: DirectPayload;
  /** True for a "nothing live" answer, reused only for a few minutes. */
  miss?: boolean;
}

const cache = new Map<string, CacheEntry>();

function cacheKey(target: KhdhubTarget): string {
  return `${target.type}:${String(target.id)}:${target.season ?? 0}:${target.episode ?? 0}`;
}

function liveOnly(results: DirectResult[]): DirectResult[] {
  const now = Date.now();
  return results.filter(
    (r) => typeof r.expires_at !== "number" || r.expires_at * 1000 - now > 60_000,
  );
}

function fromCache(entry: CacheEntry, live: DirectResult[]) {
  return {
    status: 200 as const,
    payload: {
      source_page: entry.payload.source_page,
      count: live.length,
      results: live,
      failed: entry.payload.failed ?? 0,
    },
    cached: true,
  };
}

const RE_ID = /^(tt\d{5,9}|\d{1,9})$/i;

export async function resolveKhdhub(
  target: KhdhubTarget,
  opts: { base?: string } = {},
): Promise<{ status: KhdhubStatus; payload: DirectPayload; cached: boolean }> {
  const id = String(target.id ?? "")
    .trim()
    .toLowerCase();
  if (!id && !target.title) {
    return {
      status: 422,
      payload: { source_page: "", error: "404", last_hop: "" },
      cached: false,
    };
  }

  let title = target.title?.trim();
  let year = target.year;
  if (!title && RE_ID.test(id)) {
    const meta = await fetchMeta(target.type, id, opts.base);
    title = meta.title;
    year = year ?? meta.year;
  }
  if (!title) {
    return {
      status: 422,
      payload: { source_page: "", error: "no title to search", last_hop: "" },
      cached: false,
    };
  }

  const key = cacheKey(target);
  const hit = cache.get(key);
  if (hit?.miss && Date.now() - hit.at < MISS_TTL_MS) {
    return { status: 422, payload: hit.payload, cached: true };
  }
  const cachedLive = hit && !hit.miss ? liveOnly(hit.payload.results ?? []) : [];
  if (hit && Date.now() - hit.at < CACHE_TTL_MS && cachedLive.length > 0) {
    return fromCache(hit, cachedLive);
  }

  let postUrl: string;
  try {
    postUrl = await findPost({ ...target, title, year });
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    if (cachedLive.length > 0) return fromCache(hit!, cachedLive);
    const searchUrl = `${KHDHUB_BASE}/?s=${encodeURIComponent(title)}`;
    const status: KhdhubStatus =
      error instanceof ChallengeError ? 503 : /^no /.test(reason) ? 422 : 502;
    // A challenge or a dropped connection is not a statement about the
    // catalogue, so only a genuine "no such post" is remembered.
    const payload: DirectPayload = { source_page: searchUrl, error: reason, last_hop: searchUrl };
    if (cacheable(status)) cache.set(key, { at: Date.now(), payload, miss: true });
    return { status, payload, cached: false };
  }

  let outcome: ResolveOutcome;
  try {
    outcome = await resolveOne({ ...target, title, year }, postUrl);
  } catch (error) {
    if (cachedLive.length > 0) return fromCache(hit!, cachedLive);
    const status: KhdhubStatus = error instanceof ChallengeError ? 503 : 502;
    return {
      status,
      payload: {
        source_page: postUrl,
        error: error instanceof Error ? error.message : String(error),
        last_hop: postUrl,
      },
      cached: false,
    };
  }

  if (outcome.results.length > 0) {
    const payload: DirectPayload = {
      source_page: postUrl,
      count: outcome.results.length,
      results: outcome.results,
    };
    cache.set(key, { at: Date.now(), payload });
    if (cache.size > CACHE_MAX_ENTRIES) {
      const oldest = [...cache.entries()].sort((a, b) => a[1].at - b[1].at).slice(0, 50);
      for (const [k] of oldest) cache.delete(k);
    }
    return { status: 200, payload, cached: false };
  }

  if (cachedLive.length > 0) return fromCache(hit!, cachedLive);

  const payload: DirectPayload = {
    source_page: postUrl,
    error: outcome.reason ?? "no links yet",
    last_hop: outcome.lastHop,
  };
  if (cacheable(outcome.status)) {
    cache.set(key, { at: Date.now(), payload, miss: true });
  }
  return { status: outcome.status, payload, cached: false };
}
