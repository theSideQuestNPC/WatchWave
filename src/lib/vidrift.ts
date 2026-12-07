// =============================================================
// vidrift.ts — embed.vidrift.net resolver (episode-aware)
//
// Two hops behind a short-lived playback token:
//   1. list : shell/boot (mints the token) → GET /api/downloads?type&id[…]
//   2. file : GET /api/downloads/file?t={rowToken}&token → signed URL
//
// VERIFIED AGAINST THE LIVE HOST (2026-12):
//   • The token is bound to the (tmdbId, type, season, episode) TUPLE. A token
//     minted for S1E1 answers 403 {"error":"forbidden"} for S4E4. Season and
//     episode must therefore be in every token cache key, every list query and
//     every file query — and the row token is NOT session-bound, so a re-mint
//     for the same tuple is enough to retry a row.
//   • /api/boot/{type}/{id}[/{s}/{e}] is a full fallback: its token answers 200
//     on BOTH /api/downloads and /api/downloads/file. It is cheap JSON, so it is
//     tried FIRST and the HTML shell only when boot fails.
//   • The shell carries the episode identity, which is the whole point of this
//     version: `var embedMeta = {…}` holds season, episode, labelSeason,
//     labelEpisode, year, unreleased, inCinemas, airsSoon, orionStreams[]; the
//     DOM holds `S4 · E4 · Oathkeeper`, `Fight Club` and alt="Fight Club".
//     Title + episode number are scraped from there and stamped on every row.
//   • Filenames carry `S04E04`. Rows are compared against the requested tuple
//     and marked exact / range / season-only / mismatch / unlabelled. Nothing
//     is dropped — a season pack is a valid answer, just a labelled one.
//   • orionStreams[] are direct m3u8/mp4 with no token at all; they are surfaced
//     as extra results ahead of the file rows.
//   • /api/downloads/file answers {"url":"https://video-downloads
//     .googleusercontent.com/…"}, a signed object, roughly a day.
//   • A dead row answers {"error":"gone"} — per object, not per token. A title
//     with nothing released answers 200 {"rows":[]}, not 404.
//   • The human page is /embed/{type}/{id}[/{s}/{e}]; bare /movie/{id} is 404.
//
// THE SHELL IS A DOCUMENT NAVIGATION AND CLOUDFLARE SCORES IT AS ONE. A bare
// fetch carrying only a UA is answered 403. NAV_HEADERS is the full Chrome
// navigation set and is what clears it. The API calls are same-origin fetches
// and are scored as those instead (apiHeaders), so the two shapes are kept
// apart and never mixed.
//
// If the header set alone still 403s, the remaining variable is the TLS
// fingerprint, which no header can change; shellHtml then falls back to real
// Chromium over the SAME egress IP. Because boot is tried first, that browser
// path is now rare — keep Playwright optional.
//
// THE REFERER IS THE SECOND GATE. Three states, all observed:
//   referer = the exact page, trailing slash  -> 200
//   referer = the page without the slash      -> 403
//   no referer at all                         -> 200
// `origin` must NOT be sent. The only referer ever sent is the exact page.
//
// The site caps one IP at roughly four non-boot requests a minute and a 429
// blocks every endpoint for about a minute, so rows are not resolved up front:
// each row's `url` points back at /api/vidrift?…&row={rowToken}, which redeems
// that one row on click. Requests are spaced, and a 429 is remembered.
//
// 200 → { source_page, count, results[], failed, state, cached }
// 422 → unusable input (handled by the route)
// 502 → { source_page, error, state: "error" } the source itself failed
// =============================================================

import {
  emptyPayload,
  errorPayload,
  isTransportError,
  sortDirect,
  sleep,
  statusOf,
  type DirectPayload,
  type DirectResult,
  type DirectStatus,
} from "@/lib/directLinks";
import { parseReleaseLanguages } from "@/lib/releaseLanguages";
import { formatReleaseTags, parseReleaseTags } from "@/lib/releaseTags";

const BASE = "https://embed.vidrift.net";

const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 " +
  "(KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";

const SEC_CH_UA = '"Chromium";v="126", "Not:A-Brand";v="24", "Google Chrome";v="126"';

/** Exactly what Chrome sends for a top-level load. The shell needs all of it. */
const NAV_HEADERS: Record<string, string> = {
  "user-agent": UA,
  accept:
    "text/html,application/xhtml+xml,application/xml;q=0.9," + "image/avif,image/webp,*/*;q=0.8",
  "accept-language": "en-US,en;q=0.9",
  "sec-ch-ua": SEC_CH_UA,
  "sec-ch-ua-mobile": "?0",
  "sec-ch-ua-platform": '"Windows"',
  "sec-fetch-dest": "document",
  "sec-fetch-mode": "navigate",
  "sec-fetch-site": "none",
  "sec-fetch-user": "?1",
  "upgrade-insecure-requests": "1",
  "cache-control": "no-cache",
  pragma: "no-cache",
};

/**
 * The API endpoints are same-origin fetches from that document, and are scored
 * as cors/empty, not as a navigation. Mixing the two shapes is what produces a
 * 403 that looks like a token problem.
 */
function apiHeaders(referer: string | null): Record<string, string> {
  const headers: Record<string, string> = {
    "user-agent": UA,
    accept: "application/json",
    "accept-language": "en-US,en;q=0.9",
    "sec-ch-ua": SEC_CH_UA,
    "sec-ch-ua-mobile": "?0",
    "sec-ch-ua-platform": '"Windows"',
    "sec-fetch-dest": "empty",
    "sec-fetch-mode": "cors",
    "sec-fetch-site": "same-origin",
  };
  if (referer) headers.referer = referer;
  return headers;
}

function embedUrl(
  type: VidriftMediaType,
  id: string | number,
  season: number,
  episode: number,
): string {
  return type === "tv"
    ? `${BASE}/embed/tv/${id}/${season}/${episode}`
    : `${BASE}/embed/movie/${id}`;
}

function bootUrl(
  type: VidriftMediaType,
  id: string | number,
  season: number,
  episode: number,
): string {
  return type === "tv"
    ? `${BASE}/api/boot/tv/${id}/${season}/${episode}`
    : `${BASE}/api/boot/movie/${id}`;
}

/** The referer that works: the page itself, with the slash. */
const pageReferer = (url: string) => `${url.replace(/\/+$/, "")}/`;

/** A list answers in ~1–3s, a row hop in ~2–8s when it answers at all. */
const TIMEOUT_MS = 12_000;
/** One retry, network/5xx only: a 403 means the token, a 404 the file. */
const ATTEMPTS = 2;
const RETRY_DELAY_MS = 400;
/** Requests are spaced: four a minute is the whole budget. */
const REQUEST_GAP_MS = 1_200;
/** How long a 429 keeps this process from asking again. */
const RATE_LIMIT_COOLDOWN_MS = 60_000;
const MAX_SLOT_WAIT_MS = 6_000;
const LIST_TTL_MS = 10 * 60 * 1000;
const MISS_TTL_MS = 60 * 1000;
const URL_TTL_MS = 20 * 60 * 1000;
/** The shell is one request per title and carries the episode identity. */
const META_TTL_MS = 30 * 60 * 1000;
const CACHE_MAX_ENTRIES = 200;
const ROW_CACHE_MAX = 1500;
const TOKEN_REFRESH_AT = 0.9;
const PROBE_TIMEOUT_MS = 5_000;
/** A browser fallback costs ~1s; only pay it when the header path failed. */
const BROWSER_TIMEOUT_MS = 20_000;

export type VidriftMediaType = "movie" | "tv";

export interface VidriftTarget {
  type: VidriftMediaType;
  id: string | number;
  season?: number;
  episode?: number;
}

interface DownloadRow {
  file: string;
  quality: string;
  size: string;
  bytes: number;
  languages: string[];
  tags: string[];
  source: string;
  token: string;
}

/** Everything the shell tells us about what this URL actually is. */
interface VidriftMeta {
  token: string;
  expiresAt: number;
  title: string;
  year: number | null;
  season: number | null;
  episode: number | null;
  episodeTitle: string;
  labelSeason: string | null;
  labelEpisode: string | null;
  unreleased: string | null;
  airsSoon: string | null;
  inCinemas: string | null;
  at: number;
}

class VidriftError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = "VidriftError";
  }
}

class GoneError extends VidriftError {
  constructor() {
    super("file no longer available", 404);
    this.name = "GoneError";
  }
}

class RateLimitError extends VidriftError {
  constructor() {
    super("rate limited", 429);
    this.name = "RateLimitError";
  }
}

/**
 * The body is kept. Without it a 403 is opaque, and a Cloudflare interstitial
 * and the site's own `{"error":"forbidden"}` need different handling.
 */
class ForbiddenError extends VidriftError {
  constructor(readonly detail = "") {
    super(detail ? `forbidden: ${detail}` : "forbidden", 403);
    this.name = "ForbiddenError";
  }
}

/** A CF interstitial, as opposed to the site refusing the token. */
const isChallenge = (detail: string) =>
  /just a moment|cf-chl|challenge-platform|_cf_chl_opt/i.test(detail);

/* ------------------------------------------------------------- pacing gate */

let nextSlotAt = 0;
let blockedUntil = 0;

async function waitForSlot() {
  const now = Date.now();
  const at = Math.max(now, nextSlotAt);
  if (at - now > MAX_SLOT_WAIT_MS) throw new RateLimitError();
  nextSlotAt = at + REQUEST_GAP_MS;
  if (at > now) await sleep(at - now);
}

function decodeExp(token: string): number {
  try {
    const part = token.split(".")[0].replace(/-/g, "+").replace(/_/g, "/");
    const padded = part + "=".repeat((4 - (part.length % 4)) % 4);
    const bytes = Uint8Array.from(atob(padded), (char) => char.charCodeAt(0));
    const json = JSON.parse(new TextDecoder().decode(bytes)) as { exp?: number };
    return typeof json.exp === "number" ? json.exp * 1000 : 0;
  } catch {
    return 0;
  }
}

/* --------------------------------------------------------- episode identity */

const pad2 = (n: number) => String(n).padStart(2, "0");

/**
 * The stamp that goes on every row. This is the fix for "s1e1 and s4e4 look the
 * same": the requested episode is written on the result, not inferred by the
 * caller from the filename.
 */
function episodeTag(meta: VidriftMeta | null, target: { season: number; episode: number }): string {
  if (meta?.labelSeason || meta?.labelEpisode) {
    return [meta.labelSeason, meta.labelEpisode].filter(Boolean).join(" · ");
  }
  return `S${pad2(target.season)}E${pad2(target.episode)}`;
}

interface ParsedTag {
  season: number | null;
  episode: number | null;
  end: number | null;
  seasonOnly: boolean;
}

const NO_TAG: ParsedTag = { season: null, episode: null, end: null, seasonOnly: false };

/**
 * Read `S04E04`, `S04E04-E05`, `S04E04E05`, `4x04`, or a bare `S04 Complete`
 * out of a filename. Boundaries matter: `2160p` must not read as season 2.
 */
function parseEpisodeTag(name: string): ParsedTag {
  const sxe =
    /(?:^|[\s._([-])s(\d{1,2})[\s._-]?e(\d{1,4})(?:[\s._-]*(?:-|e|to|&)[\s._-]*e?(\d{1,4}))?(?=$|[\s._)\]-])/i.exec(
      name,
    );
  if (sxe) {
    const season = Number(sxe[1]);
    const episode = Number(sxe[2]);
    const end = sxe[3] ? Number(sxe[3]) : null;
    if (Number.isFinite(season) && Number.isFinite(episode)) {
      return { season, episode, end, seasonOnly: false };
    }
  }

  const nxm = /(?:^|[\s._([-])(\d{1,2})x(\d{1,3})(?=$|[\s._)\]-])/i.exec(name);
  if (nxm) {
    const season = Number(nxm[1]);
    const episode = Number(nxm[2]);
    if (Number.isFinite(season) && Number.isFinite(episode)) {
      return { season, episode, end: null, seasonOnly: false };
    }
  }

  const seasonPack =
    /(?:^|[\s._([-])s(?:eason)?[\s._-]?(\d{1,2})[\s._-]*(?:complete|full|pack)(?=$|[\s._)\]-])/i.exec(
      name,
    );
  if (seasonPack) {
    return { season: Number(seasonPack[1]), episode: null, end: null, seasonOnly: true };
  }

  return NO_TAG;
}

export type EpisodeMatch = "movie" | "exact" | "range" | "season" | "mismatch" | "unlabelled";

/** Compare a filename's tag against the requested tuple. Never drops a row. */
function compareEpisode(
  tag: ParsedTag,
  season: number,
  episode: number,
  type: VidriftMediaType,
): EpisodeMatch {
  if (type === "movie") return "movie";
  if (tag.season === null) return "unlabelled";
  if (tag.season !== season) return "mismatch";
  if (tag.episode === null) return "season";
  if (tag.episode === episode) return "exact";
  if (tag.end !== null && episode >= tag.episode && episode <= tag.end) return "range";
  return "mismatch";
}

const MATCH_RANK: Record<EpisodeMatch, number> = {
  movie: 0,
  exact: 0,
  range: 1,
  unlabelled: 2,
  season: 3,
  mismatch: 4,
};

/* ------------------------------------------------------------- shell fetch */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let browserPromise: Promise<any> | null = null;

async function getBrowser() {
  if (!browserPromise) {
    browserPromise = (async () => {
      // playwright is optional: keep the specifier out of rollup's static
      // analysis so a missing dependency does not break the build.
      const playwrightModule = "playwright";
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const pw: any = await import(playwrightModule);
      const { chromium } = pw;
      return chromium.launch({ args: ["--no-sandbox"] });
    })();
  }
  try {
    return await browserPromise;
  } catch (error) {
    browserPromise = null;
    throw error;
  }
}

/**
 * The embed page, with the token and the episode identity in it.
 *
 * Header attempt first. A 403 here is either a header-shape miss or a TLS
 * fingerprint miss, and they are not distinguishable from the response — so the
 * fallback is unconditional on 403/503, and only then, because boot usually
 * answers first and never gets here.
 */
async function shellHtml(url: string): Promise<string> {
  let detail = "";

  try {
    const res = await fetch(url, {
      headers: NAV_HEADERS,
      redirect: "follow",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const body = await res.text();
    if (res.ok && body.includes("embedMeta")) return body;
    if (res.status === 429) throw new RateLimitError();
    if (res.status !== 403 && res.status !== 503) {
      throw new VidriftError(`shell ${res.status}: ${body.slice(0, 200)}`);
    }
    detail = body.slice(0, 300);
  } catch (error) {
    if (error instanceof RateLimitError) throw error;
    if (error instanceof VidriftError && !error.message.startsWith("shell 4")) throw error;
    if (error instanceof ForbiddenError) detail = error.detail;
  }

  let browser: Awaited<ReturnType<typeof getBrowser>>;
  try {
    browser = await getBrowser();
  } catch (error) {
    throw new VidriftError(
      `shell 403 and playwright unavailable (${(error as Error).message}); ${detail.slice(0, 120)}`,
    );
  }

  const context = await browser.newContext({
    userAgent: UA,
    locale: "en-US",
    viewport: { width: 1280, height: 800 },
  });
  try {
    const page = await context.newPage();
    const res = await page.goto(url, {
      waitUntil: "domcontentloaded",
      timeout: BROWSER_TIMEOUT_MS,
    });
    const status = res?.status() ?? 0;
    const html = await page.content();
    if (!html.includes("embedMeta")) {
      throw new VidriftError(`shell ${status} via browser, no embedMeta`);
    }
    return html;
  } finally {
    await context.close();
  }
}

/* ------------------------------------------------------------- api requests */

async function request(
  path: string,
  options: { paced?: boolean; timeout?: number; referer?: string | null } = {},
): Promise<string> {
  const { paced = true, timeout = TIMEOUT_MS, referer = null } = options;
  const headers = apiHeaders(referer);
  const url = path.startsWith("http") ? path : BASE + path;
  let last: unknown;

  if (paced && Date.now() < blockedUntil) throw new RateLimitError();

  for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
    if (paced) {
      if (Date.now() < blockedUntil) throw new RateLimitError();
      await waitForSlot();
    }

    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeout);

    try {
      const res = await fetch(url, { headers, signal: ctrl.signal });
      const body = await res.text();

      if (res.status === 404) throw new GoneError();
      if (res.status === 403) throw new ForbiddenError(body.slice(0, 300));
      if (res.status === 429) {
        blockedUntil = Date.now() + RATE_LIMIT_COOLDOWN_MS;
        throw new RateLimitError();
      }
      if (res.status >= 500) throw new VidriftError(`retryable ${res.status}`, res.status);
      if (!res.ok) throw new VidriftError(`HTTP ${res.status}: ${path}`, res.status);

      return body;
    } catch (error) {
      last = error;
      const fatal =
        error instanceof GoneError ||
        error instanceof RateLimitError ||
        error instanceof ForbiddenError ||
        (error instanceof VidriftError && error.status === undefined);
      if (fatal || attempt === ATTEMPTS) break;
      await sleep(RETRY_DELAY_MS + Math.random() * 150);
    } finally {
      clearTimeout(timer);
    }
  }

  throw last instanceof Error ? last : new VidriftError(`failed: ${String(last)}`);
}

async function fetchJson<T>(
  path: string,
  options: { paced?: boolean; timeout?: number; referer?: string | null } = {},
): Promise<T> {
  const body = await request(path, options);
  try {
    return JSON.parse(body) as T;
  } catch {
    throw new VidriftError(`non-JSON payload from ${path}`);
  }
}

/* ------------------------------------------------------------ shell parsing */

const ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  "#39": "'",
  "#x27": "'",
};

function decodeEntities(input: string): string {
  return input.replace(
    /&(#?x?[0-9a-z]+);/gi,
    (whole, name: string) => ENTITIES[name.toLowerCase()] ?? whole,
  );
}

function stripTags(input: string): string {
  return input.replace(/<[^>]*>/g, " ");
}

/** First capture of `re`, de-tagged, de-entity'd, whitespace-collapsed. */
function grab(html: string, re: RegExp): string {
  const m = re.exec(html);
  if (!m?.[1]) return "";
  return decodeEntities(stripTags(m[1])).replace(/\s+/g, " ").trim();
}

/**
 * Brace counting with string awareness rather than a regex: the JSON nests and
 * a lazy `[\s\S]*?};` is one stray brace away from truncating mid-object.
 */
function parseEmbedMeta(html: string): Record<string, unknown> | null {
  const at = html.indexOf("var embedMeta");
  if (at < 0) return null;
  const open = html.indexOf("{", at);
  if (open < 0) return null;

  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let i = open; i < html.length; i++) {
    const ch = html[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === "{") depth++;
    else if (ch === "}") {
      depth--;
      if (depth === 0) {
        try {
          return JSON.parse(html.slice(open, i + 1)) as Record<string, unknown>;
        } catch {
          return null;
        }
      }
    }
  }
  return null;
}

const str = (input: unknown): string =>
  typeof input === "string" && input.trim() ? decodeEntities(input).trim() : "";

const numOrNull = (input: unknown): number | null => {
  const n = Number(input);
  return Number.isFinite(n) && n > 0 ? n : null;
};

/** The show/movie title, in descending order of reliability. */
function parseTitle(html: string, meta: Record<string, unknown> | null): string {
  const direct =
    grab(html, /class="pause-title-text"[^>]*>([\s\S]*?)<\/span>/) ||
    grab(html, /id="lbName"[^>]*>([\s\S]*?)<\/div>/) ||
    str(meta?.title);
  if (direct) return direct;

  const logo = /<img[^>]*class="pause-logo"[^>]*>/i.exec(html)?.[0] ?? "";
  const alt = /alt="([^"]*)"/i.exec(logo)?.[1];
  if (alt) return decodeEntities(alt).trim();

  const main = grab(html, /class="title-main"[^>]*>([\s\S]*?)<\/div>/);
  return main.replace(/\s*·\s*S\d+\s*·\s*E\d+\s*$/i, "").trim();
}

/** `S4 · E4 · Oathkeeper` → season 4, episode 4, "Oathkeeper". */
function parseEpisodeLine(html: string): {
  season: number | null;
  episode: number | null;
  title: string;
} {
  const line = grab(html, /class="pause-episode"[^>]*>([\s\S]*?)<\/p>/);
  if (!line) return { season: null, episode: null, title: "" };

  const m = /^S(\d{1,3})\s*·\s*E(\d{1,4})\s*(?:·\s*(.*))?$/i.exec(line);
  if (m) {
    return {
      season: numOrNull(m[1]),
      episode: numOrNull(m[2]),
      title: (m[3] ?? "").trim(),
    };
  }
  return { season: null, episode: null, title: line };
}

function metaFromShell(html: string): VidriftMeta | null {
  const raw = parseEmbedMeta(html);
  const token = str(raw?.playbackToken);
  if (!token) return null;

  const episodeLine = parseEpisodeLine(html);
  const meta: VidriftMeta = {
    token,
    expiresAt: decodeExp(token),
    title: parseTitle(html, raw),
    year: numOrNull(raw?.year),
    season: episodeLine.season ?? numOrNull(raw?.season),
    episode: episodeLine.episode ?? numOrNull(raw?.episode),
    episodeTitle: episodeLine.title,
    labelSeason: str(raw?.labelSeason) || null,
    labelEpisode: str(raw?.labelEpisode) || null,
    unreleased: str(raw?.unreleased) || null,
    airsSoon: str(raw?.airsSoon) || null,
    inCinemas: str(raw?.inCinemas) || null,
    at: Date.now(),
  };
  return meta;
}

/** Boot answers meta.playbackToken but no title and no DOM. */
function metaFromBoot(json: {
  playbackToken?: string;
  meta?: Record<string, unknown>;
}): VidriftMeta | null {
  const raw = json.meta ?? {};
  const token = str(json.playbackToken) || str(raw.playbackToken);
  if (!token) return null;
  return {
    token,
    expiresAt: decodeExp(token),
    title: str(raw.title),
    year: numOrNull(raw.year),
    season: numOrNull(raw.season),
    episode: numOrNull(raw.episode),
    episodeTitle: "",
    labelSeason: str(raw.labelSeason) || null,
    labelEpisode: str(raw.labelEpisode) || null,
    unreleased: str(raw.unreleased) || null,
    airsSoon: str(raw.airsSoon) || null,
    inCinemas: str(raw.inCinemas) || null,
    at: Date.now(),
  };
}

/* ------------------------------------------------------------- token store */

interface MetaEntry {
  meta: VidriftMeta;
}

class MetaStore {
  private cache = new Map<string, MetaEntry>();
  private inflight = new Map<string, Promise<VidriftMeta>>();

  key(type: VidriftMediaType, id: string | number, season: number, episode: number) {
    return type === "tv" ? `tv:${id}:${season}:${episode}` : `movie:${id}`;
  }

  /**
   * Token and episode identity arrive together, so they are cached together and
   * refreshed together. Boot first (cheap JSON); the shell only on a failure,
   * because only the shell carries the title.
   */
  async get(
    type: VidriftMediaType,
    id: string | number,
    season: number,
    episode: number,
    force = false,
  ): Promise<VidriftMeta> {
    const key = this.key(type, id, season, episode);
    const hit = this.cache.get(key);

    if (!force && hit && Date.now() - hit.meta.at < META_TTL_MS) {
      const ttl = hit.meta.expiresAt - Date.now();
      const total = Math.max(1, hit.meta.expiresAt - hit.meta.at);
      // A token past the refresh line is re-minted even while the title is fresh.
      if (!hit.meta.expiresAt || ttl <= 0 || ttl / total > 1 - TOKEN_REFRESH_AT) {
        if (hit.meta.token && ttl > 0) return hit.meta;
      }
    }

    const running = this.inflight.get(key);
    if (running && !force) return running;

    const task = this.mint(type, id, season, episode, key).finally(() => {
      this.inflight.delete(key);
    });
    this.inflight.set(key, task);
    return task;
  }

  /** The title only, for labelling, without forcing a re-mint. */
  async title(
    type: VidriftMediaType,
    id: string | number,
    season: number,
    episode: number,
  ): Promise<string> {
    const hit = this.cache.get(this.key(type, id, season, episode));
    return hit?.meta.title ?? "";
  }

  /**
   * A mint failure is a transport-shaped problem, not a refusal, so it is raised
   * as a plain VidriftError and reaches the UI as 502 — never as a 403.
   */
  private async mint(
    type: VidriftMediaType,
    id: string | number,
    season: number,
    episode: number,
    key: string,
  ): Promise<VidriftMeta> {
    let meta: VidriftMeta | null = null;
    let firstError: unknown = null;

    try {
      const json = await fetchJson<{ playbackToken?: string; meta?: Record<string, unknown> }>(
        bootUrl(type, id, season, episode),
        { paced: false, referer: null },
      );
      meta = metaFromBoot(json);
    } catch (error) {
      firstError = error;
      if (error instanceof RateLimitError) throw error;
    }

    if (!meta) {
      try {
        meta = metaFromShell(await shellHtml(embedUrl(type, id, season, episode)));
      } catch (error) {
        firstError = firstError ?? error;
        if (error instanceof RateLimitError) throw error;
      }
    }

    if (!meta) {
      const detail = firstError instanceof Error ? firstError.message : "no token";
      throw new VidriftError(`token mint failed: ${detail}`);
    }

    const issuedAt = Date.now();
    if (meta.expiresAt && meta.expiresAt <= issuedAt)
      throw new VidriftError("minted an expired token");
    meta.expiresAt = meta.expiresAt || issuedAt + 3_600_000;
    meta.at = issuedAt;

    this.cache.set(key, { meta });
    return meta;
  }

  /** The title is worth a second look even when the token is still good. */
  async enrich(
    type: VidriftMediaType,
    id: string | number,
    season: number,
    episode: number,
    current: VidriftMeta,
  ): Promise<VidriftMeta> {
    if (current.title) return current;
    const key = this.key(type, id, season, episode);
    try {
      const html = await shellHtml(embedUrl(type, id, season, episode));
      const shell = metaFromShell(html);
      if (!shell) return current;
      const merged: VidriftMeta = {
        ...current,
        title: shell.title || current.title,
        season: shell.season ?? current.season,
        episode: shell.episode ?? current.episode,
        episodeTitle: shell.episodeTitle || current.episodeTitle,
        year: shell.year ?? current.year,
        labelSeason: shell.labelSeason ?? current.labelSeason,
        labelEpisode: shell.labelEpisode ?? current.labelEpisode,
        unreleased: shell.unreleased ?? current.unreleased,
        airsSoon: shell.airsSoon ?? current.airsSoon,
      };
      this.cache.set(key, { meta: merged });
      return merged;
    } catch {
      return current;
    }
  }

  invalidate(type: VidriftMediaType, id: string | number, season: number, episode: number) {
    this.cache.delete(this.key(type, id, season, episode));
  }
}

const metas = new MetaStore();

/* ------------------------------------------------------------------- hops */

const rowsByToken = new Map<
  string,
  { row: DownloadRow; at: number; season: number; episode: number; type: VidriftMediaType }
>();

function rememberRows(
  rows: DownloadRow[],
  type: VidriftMediaType,
  season: number,
  episode: number,
) {
  const now = Date.now();
  for (const row of rows) rowsByToken.set(row.token, { row, at: now, season, episode, type });
  if (rowsByToken.size <= ROW_CACHE_MAX) return;
  const stale = [...rowsByToken.entries()]
    .sort((a, b) => a[1].at - b[1].at)
    .slice(0, rowsByToken.size - ROW_CACHE_MAX);
  for (const [token] of stale) rowsByToken.delete(token);
}

function stringList(input: unknown): string[] {
  return Array.isArray(input)
    ? input.filter((item): item is string => typeof item === "string" && item.length > 0)
    : [];
}

function coerceRows(input: unknown): DownloadRow[] {
  const rows = (input as { rows?: unknown })?.rows;
  if (!Array.isArray(rows)) return [];
  return rows
    .filter(
      (row): row is Record<string, unknown> =>
        !!row && typeof (row as { token?: unknown }).token === "string",
    )
    .map((row) => ({
      file: String(row.file ?? ""),
      quality: String(row.quality ?? ""),
      size: String(row.size ?? ""),
      bytes: Number(row.bytes) || 0,
      languages: stringList(row.languages),
      tags: stringList(row.tags),
      source: String(row.source ?? ""),
      token: String(row.token),
    }));
}

type RefererMode = string | null;

/** Exact page first, then nothing. A referer without the slash is a 403. */
function refererLadder(page: string): RefererMode[] {
  return [pageReferer(page), null];
}

async function listFiles(
  type: VidriftMediaType,
  id: string | number,
  season: number,
  episode: number,
): Promise<DownloadRow[]> {
  const page = embedUrl(type, id, season, episode);

  const run = async (force: boolean, referer: RefererMode) => {
    const meta = await metas.get(type, id, season, episode, force);
    const query = new URLSearchParams({ type, id: String(id), token: meta.token });
    // The token is tuple-bound, so the tuple must always travel with it.
    if (type === "tv") {
      query.set("season", String(season));
      query.set("episode", String(episode));
    }
    return fetchJson<unknown>(`/api/downloads?${query}`, { referer });
  };

  try {
    const rows = coerceRows(await run(false, pageReferer(page)));
    rememberRows(rows, type, season, episode);
    return rows;
  } catch (error) {
    // A 404 here is a title TMDB knows and Vidrift does not; treat it as empty.
    if (error instanceof GoneError) return [];
    if (!(error instanceof ForbiddenError)) throw error;
  }

  // A 403 is a dead or tuple-mismatched token: walk the ladder with a fresh one.
  metas.invalidate(type, id, season, episode);
  let lastError: unknown = null;

  for (const referer of refererLadder(page)) {
    try {
      const rows = coerceRows(await run(true, referer));
      rememberRows(rows, type, season, episode);
      return rows;
    } catch (error) {
      lastError = error;
      if (error instanceof GoneError) return [];
      if (!(error instanceof ForbiddenError)) throw error;
    }
  }

  throw lastError instanceof Error ? lastError : new ForbiddenError();
}

async function hop(
  type: VidriftMediaType,
  id: string | number,
  rowToken: string,
  season: number,
  episode: number,
  force: boolean,
  referer: RefererMode,
): Promise<string> {
  const meta = await metas.get(type, id, season, episode, force);
  const query = new URLSearchParams({ t: rowToken, token: meta.token });
  const json = await fetchJson<{ url?: string }>(`/api/downloads/file?${query}`, { referer });
  if (!json.url) throw new VidriftError("resolve returned no url");
  const parsed = new URL(json.url);
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new VidriftError(`bad protocol ${parsed.protocol}`);
  }
  return parsed.toString();
}

/**
 * Redeem one row. Four passes at most:
 *   1. as listed, current token, page referer
 *   2. fresh token for the SAME tuple, page referer
 *   3. the same, no referer at all
 *   4. re-list and follow the replacement row for the same file name
 *
 * Pass 4 covers a row token minted under a session that has since rotated; the
 * replacement row is matched by file name so the same object is still targeted.
 */
async function resolveRow(
  type: VidriftMediaType,
  id: string | number,
  row: DownloadRow,
  season: number,
  episode: number,
): Promise<string> {
  const page = embedUrl(type, id, season, episode);

  try {
    return await hop(type, id, row.token, season, episode, false, pageReferer(page));
  } catch (error) {
    const retryable = error instanceof GoneError || error instanceof ForbiddenError;
    if (!retryable) throw error;

    if (error instanceof ForbiddenError) {
      metas.invalidate(type, id, season, episode);
      for (const referer of refererLadder(page)) {
        try {
          return await hop(type, id, row.token, season, episode, true, referer);
        } catch (again) {
          const stillRetryable = again instanceof GoneError || again instanceof ForbiddenError;
          if (!stillRetryable) throw again;
        }
      }
    }

    if (!row.file) throw error;
    const fresh = await listFiles(type, id, season, episode);
    const replacement = fresh.find(
      (candidate) => candidate.file === row.file && candidate.token !== row.token,
    );
    if (!replacement) throw error;
    return hop(type, id, replacement.token, season, episode, false, pageReferer(page));
  }
}

type ProbeVerdict = "ok" | "gone" | "unknown";

async function probe(url: string): Promise<ProbeVerdict> {
  const headers = { "user-agent": UA };
  const verdictOf = (status: number, ok: boolean): ProbeVerdict =>
    ok || status === 206 ? "ok" : status === 404 || status === 410 ? "gone" : "unknown";

  try {
    const res = await fetch(url, {
      method: "HEAD",
      headers,
      signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
    });
    const verdict = verdictOf(res.status, res.ok);
    if (verdict !== "unknown" || (res.status !== 405 && res.status !== 403)) return verdict;

    const ranged = await fetch(url, {
      headers: { ...headers, range: "bytes=0-0" },
      signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
    });
    return verdictOf(ranged.status, ranged.ok);
  } catch {
    return "unknown";
  }
}

const KINDS = ["mkv", "mp4", "m4v", "webm", "avi"] as const;

function kindOf(file: string): string {
  for (const kind of KINDS) {
    if (new RegExp(`\\.${kind}(\\b|$)`, "i").test(file)) return kind;
  }
  return "mkv";
}

function redeemUrl(
  row: DownloadRow,
  type: VidriftMediaType,
  id: string | number,
  season: number,
  episode: number,
): string {
  const query = new URLSearchParams({ type, id: String(id) });
  if (type === "tv") {
    query.set("season", String(season));
    query.set("episode", String(episode));
  }
  query.set("row", row.token);
  return `/api/vidrift?${query.toString()}`;
}

/** Extra fields beyond the shared shape, for the UI's episode column. */
export interface VidriftResult extends DirectResult {
  season?: number;
  episode?: number;
  episode_title?: string;
  show_title?: string;
  episode_match?: EpisodeMatch;
  file_season?: number | null;
  file_episode?: number | null;
  provider?: string;
}

function toResult(
  row: DownloadRow,
  meta: VidriftMeta | null,
  type: VidriftMediaType,
  id: string | number,
  season: number,
  episode: number,
): VidriftResult {
  const quality = row.quality || "HD";
  const parsed = parseReleaseLanguages(row.file);
  const techTags = row.tags.length ? row.tags : formatReleaseTags(parseReleaseTags(row.file));
  const tech = techTags.join(" · ");
  const tag = parseEpisodeTag(row.file);
  const match = compareEpisode(tag, season, episode, type);
  // A movie has no episode to stamp; labelling it "S01E01" was noise.
  const stamp = type === "tv" ? episodeTag(meta, { season, episode }) : "";

  // The stamp is always on the label; a disagreeing file says so explicitly.
  const identity =
    match === "mismatch" && tag.season !== null
      ? `${stamp} (file S${pad2(tag.season)}E${pad2(tag.episode ?? 0)})`
      : stamp;

  return {
    kind: kindOf(row.file),
    url: redeemUrl(row, type, id, season, episode),
    filename: row.file || undefined,
    // Quality must lead the label: the modal reads the first slot as the
    // quality chip and the episode stamp there made every row read "S01E01".
    label: [quality, tech, row.size, identity, "Vidrift"].filter(Boolean).join(" | "),
    audio: row.languages.length ? row.languages : parsed.audio,
    subs: parsed.subtitles,
    tech: techTags,
    expires_at: null,
    expires_soon: false,
    referer: pageReferer(embedUrl(type, id, season, episode)),
    headers: {},
    drm: false,
    variants: [],
    season: meta?.season ?? season,
    episode: meta?.episode ?? episode,
    episode_title: meta?.episodeTitle || undefined,
    show_title: meta?.title || undefined,
    episode_match: match,
    file_season: tag.season,
    file_episode: tag.episode,
  };
}

/* ------------------------------------------------------------------ cache */

interface CacheEntry {
  at: number;
  payload: DirectPayload;
  miss?: boolean;
}

const cache = new Map<string, CacheEntry>();
const urlCache = new Map<string, { url: string; at: number }>();

function trimCache() {
  if (cache.size <= CACHE_MAX_ENTRIES) return;
  const oldest = [...cache.entries()].sort((a, b) => a[1].at - b[1].at).slice(0, 50);
  for (const [key] of oldest) cache.delete(key);
}

function trimUrlCache() {
  if (urlCache.size <= CACHE_MAX_ENTRIES) return;
  const oldest = [...urlCache.entries()].sort((a, b) => a[1].at - b[1].at).slice(0, 50);
  for (const [key] of oldest) urlCache.delete(key);
}

function targetOf(target: VidriftTarget) {
  const id = String(target.id ?? "").trim();
  const tmdbId = Number.parseInt(id, 10);
  const season = target.season ?? 1;
  const episode = target.episode ?? 1;
  const type: VidriftMediaType = target.type === "tv" ? "tv" : "movie";
  const sourcePage =
    type === "tv"
      ? `${BASE}/embed/tv/${tmdbId}/${season}/${episode}`
      : `${BASE}/embed/movie/${tmdbId}`;
  return { id, tmdbId, season, episode, type, sourcePage };
}

/* -------------------------------------------------------------------- api */

export async function resolveVidrift(
  target: VidriftTarget,
): Promise<{ status: DirectStatus; payload: DirectPayload; cached: boolean }> {
  const { id, tmdbId, season, episode, type, sourcePage } = targetOf(target);

  if (!id || !Number.isFinite(tmdbId) || tmdbId <= 0) {
    return { status: 422, payload: { source_page: "", error: "404", last_hop: "" }, cached: false };
  }

  // Season and episode are part of the key: they are part of the token.
  const key = `vidrift:${type}:${tmdbId}:${type === "tv" ? `${season}:${episode}` : "0"}`;

  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < (hit.miss ? MISS_TTL_MS : LIST_TTL_MS)) {
    return { status: statusOf(hit.payload), payload: hit.payload, cached: true };
  }

  let rows: DownloadRow[];
  let meta: VidriftMeta | null = null;
  try {
    rows = await listFiles(type, tmdbId, season, episode);
    meta = await metas.get(type, tmdbId, season, episode);
    // Boot answers the token but never the title or episode title. Fetch the
    // shell once to fill them in; never loop it.
    if (meta && !meta.title) {
      meta = await metas.enrich(type, tmdbId, season, episode, meta);
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const payload = errorPayload(
      sourcePage,
      error instanceof RateLimitError
        ? "rate limited"
        : isTransportError(message)
          ? "network error"
          : message,
    );
    if (!(error instanceof RateLimitError) && !isTransportError(message)) {
      cache.set(key, { at: Date.now(), payload, miss: true });
      trimCache();
    }
    return { status: statusOf(payload), payload, cached: false };
  }

  // A title the site knows but has not released should say so, not just "empty".
  if (rows.length === 0 && meta && (meta.unreleased || meta.airsSoon)) {
    const payload = emptyPayload(sourcePage, meta.unreleased ?? "not aired yet");
    cache.set(key, { at: Date.now(), payload, miss: true });
    trimCache();
    return { status: 200, payload, cached: false };
  }

  if (rows.length === 0) {
    const payload = emptyPayload(sourcePage, "no files yet");
    cache.set(key, { at: Date.now(), payload, miss: true });
    trimCache();
    return { status: 200, payload, cached: false };
  }

  const seen = new Set<string>();
  const results: VidriftResult[] = [];

  for (const row of rows) {
    const fingerprint = `${row.file}|${row.quality}|${row.size}`;
    if (seen.has(fingerprint)) continue;
    seen.add(fingerprint);
    results.push(toResult(row, meta, type, tmdbId, season, episode));
  }

  // Best identity match first, then the shared quality/size ordering.
  results.sort(
    (a, b) =>
      MATCH_RANK[a.episode_match ?? "unlabelled"] - MATCH_RANK[b.episode_match ?? "unlabelled"],
  );

  const payload: DirectPayload = {
    source_page: sourcePage,
    count: results.length,
    results: sortDirect(results),
    failed: 0,
    state: "ok",
  };
  cache.set(key, { at: Date.now(), payload });
  trimCache();
  return { status: 200, payload, cached: false };
}

export interface VidriftFileResult {
  status: 200 | 403 | 404 | 422 | 429 | 502;
  url?: string;
  error?: string;
}

export async function resolveVidriftFile(
  target: VidriftTarget,
  rowToken: string,
): Promise<VidriftFileResult> {
  const { tmdbId, season, episode, type } = targetOf(target);
  const token = String(rowToken ?? "").trim();

  if (!Number.isFinite(tmdbId) || tmdbId <= 0 || !/^[A-Za-z0-9_-]{16,4096}$/.test(token)) {
    return { status: 422, error: "invalid row" };
  }

  const cached = urlCache.get(token);
  if (cached && Date.now() - cached.at < URL_TTL_MS) return { status: 200, url: cached.url };

  const known = rowsByToken.get(token)?.row ?? {
    file: "",
    quality: "",
    size: "",
    bytes: 0,
    languages: [],
    tags: [],
    source: "",
    token,
  };

  let url: string;
  try {
    url = await resolveRow(type, tmdbId, known, season, episode);
  } catch (error) {
    if (error instanceof RateLimitError) return { status: 429, error: "rate limited" };
    if (error instanceof GoneError) return { status: 404, error: "file no longer available" };
    if (error instanceof ForbiddenError) return { status: 403, error: error.message };
    const message = error instanceof Error ? error.message : String(error);
    return { status: 502, error: isTransportError(message) ? "network error" : message };
  }

  const verdict = await probe(url);
  if (verdict === "gone") return { status: 404, error: "file no longer available" };

  urlCache.set(token, { url, at: Date.now() });
  trimUrlCache();
  return { status: 200, url };
}
