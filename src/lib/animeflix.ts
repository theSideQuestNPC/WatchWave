// =============================================================
// animeflix.ts — animeflix.my resolver (Hostess chain).
//
//   /?s=<q>                              a.card              -> slug, title, type
//   /download-<slug>/                    .dl-card .q + a.btn -> quality -> archive
//   episodes.animeflix.my/archives/<id>  a[href*=/getlink/]  -> Episode N -> getlink
//   episodes.animeflix.my/getlink/<key>  script redirect     -> driveseed /file/<id>?key=<id>
//   driveseed.org/file/<id>?key=<id>     a.btn-danger        -> cdn.video-gen.xyz
//   cdn.video-gen.xyz/<token>::<sig>     ?url= / 302        -> googleusercontent
//
// The instant link is an interstitial, not a redirect: the getlink page answers
// with a script hop to DriveSeed, which only renders its buttons when asked for
// ?key=<id>. The CDN page keeps the real file in its ?url= query (its
// #downloadBtn href is a script placeholder). googleusercontent URLs expire
// after ~3h, so they are resolved at request time, and that page sets
// referrer:no-referrer, so the browser download must send no Referer.
//
// Set ANIMEFLIX_DEBUG=1 to log every hop (status, content-type, length).
// =============================================================

import {
  QUALITY_RANK,
  emptyPayload,
  errorPayload,
  expiryOf,
  isLive,
  isTransportError,
  mapPool,
  sortDirect,
  withDeadline,
  type DirectPayload,
  type DirectResult,
  type DirectStatus,
} from "@/lib/directLinks";

const BASE = "https://animeflix.my";
const EPISODES = "https://episodes.animeflix.my";

const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

const DEBUG =
  typeof process !== "undefined" &&
  (process.env?.ANIMEFLIX_DEBUG === "1" || process.env?.ANIMEFLIX_DEBUG === "true");

const HEADERS = {
  "user-agent": UA,
  accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
  "accept-language": "en-US,en;q=0.9",
  "cache-control": "no-cache",
  "upgrade-insecure-requests": "1",
};

/** Same, plus the navigation hints DriveSeed expects from a top-level document. */
const NAV_HEADERS = {
  ...HEADERS,
  "sec-fetch-dest": "document",
  "sec-fetch-mode": "navigate",
  "sec-fetch-site": "cross-site",
};

const FILE_HOSTS = [
  "video-downloads.googleusercontent.com",
  "drive.google.com",
  "docs.google.com",
  "r2.dev",
];

const PAGE_TTL_MS = 5 * 60_000;
const CACHE_TTL_MS = 30 * 60 * 1000;
const GOOGLE_TTL_S = 3 * 60 * 60;
const CACHE_MAX_ENTRIES = 120;
const MAX_CANDIDATES = 4;
const MAX_ROWS = 10;
const LIST_LIMIT = 4;
const TIMEOUT_MS = 12_000;
/** Episode links resolve inside this window; a chain past it is dropped. */
const HARVEST_BUDGET_MS = 10_000;
const MAX_HOPS = 4;
const MAX_COOKIE_HOSTS = 20;

const STOP_WORDS = new Set(["the", "and", "of", "a", "an", "to", "in", "on", "for", "with", "at"]);

export type AnimeflixMediaType = "movie" | "tv" | "anime";

export interface AnimeflixTarget {
  type: AnimeflixMediaType;
  id: string | number;
  title?: string | undefined;
  season?: number | undefined;
  episode?: number | undefined;
}

class HttpError extends Error {
  status: number;
  url: string;
  retryAfter: number | null;

  constructor(status: number, url: string, retryAfter: number | null = null) {
    super(`HTTP ${status} — ${url}`);
    this.name = "HttpError";
    this.status = status;
    this.url = url;
    this.retryAfter = retryAfter;
  }
}

function statusForSearchError(error: unknown): DirectStatus {
  if (!(error instanceof HttpError)) return 502;

  switch (error.status) {
    case 403:
      return 403;
    case 404:
      return 404;
    case 451:
      return 451;
    case 429:
    case 503:
      return 503;
    default:
      return 502;
  }
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/* --------------------------------------------------------------- cookies */

/** host -> "a=1; b=2". Cloudflare's edge hands out a clearance cookie per hop. */
const cookieJar = new Map<string, string>();

function cookieHeader(host: string): string {
  return [...cookieJar.entries()]
    .filter(([entryHost]) => entryHost === host)
    .map(([, value]) => value)
    .join("; ");
}

function absorbCookies(res: Response, url: string) {
  const headers = res.headers as Headers & { getSetCookie?: () => string[] };
  const raw =
    headers.getSetCookie?.() ??
    (res.headers.get("set-cookie") ? [res.headers.get("set-cookie")!] : []);
  if (raw.length === 0) return;

  const host = new URL(url).hostname;
  const existing = cookieJar.get(host) ?? "";
  cookieJar.set(
    host,
    [existing, ...raw.map((cookie) => cookie.split(";")[0])].filter(Boolean).join("; "),
  );

  if (cookieJar.size > MAX_COOKIE_HOSTS) {
    for (const [staleHost] of [...cookieJar.entries()].slice(
      0,
      cookieJar.size - MAX_COOKIE_HOSTS,
    )) {
      cookieJar.delete(staleHost);
    }
  }
}

/* ------------------------------------------------------------------ fetch */

const trace = (label: string, url: string, res: Response, body: string | null) => {
  if (!DEBUG) return;
  const type = res.headers.get("content-type") ?? "-";
  console.error(
    `[hop] ${label} ${res.status} ${type} len=${body?.length ?? 0} -> ${res.url || url}`,
  );
  if (body && !/text\/html/i.test(type))
    console.error(`[hop] non-html body: ${body.slice(0, 200)}`);
};

const pageCache = new Map<string, { at: number; body: string; url: string }>();

/** Fetch a page and keep the URL we actually landed on (hop chains cross hosts). */
async function getPage(
  url: string,
  {
    referer,
    retries = 1,
    timeout = TIMEOUT_MS,
  }: { referer?: string; retries?: number; timeout?: number } = {},
): Promise<{ at: number; body: string; url: string }> {
  const cached = pageCache.get(url);
  if (cached && Date.now() - cached.at < PAGE_TTL_MS) return cached;

  const host = new URL(url).hostname;
  let lastError: unknown;

  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const cookie = cookieHeader(host);
      const res = await fetch(url, {
        headers: { ...NAV_HEADERS, ...(referer ? { referer } : {}), ...(cookie ? { cookie } : {}) },
        redirect: "follow",
        signal: AbortSignal.timeout(timeout),
      });

      absorbCookies(res, url);

      if (!res.ok) {
        const wait = Number(res.headers.get("retry-after"));
        if (res.status === 429 || res.status === 503) {
          throw new HttpError(res.status, url, Number.isFinite(wait) ? wait * 1000 : null);
        }
        throw new HttpError(res.status, url);
      }

      const body = await res.text();
      trace("get", url, res, body);
      const entry = { at: Date.now(), body, url: res.url };
      pageCache.set(url, entry);
      return entry;
    } catch (error) {
      lastError = error;
      if (error instanceof HttpError && error.status === 404) break;
      if (attempt < retries) {
        const retryAfter = error instanceof HttpError ? error.retryAfter : null;
        await sleep(retryAfter ?? 250 * 2 ** attempt + Math.random() * 150);
      }
    }
  }
  throw lastError instanceof Error ? lastError : new Error(String(lastError));
}

async function get(
  url: string,
  opts?: { referer?: string; retries?: number; timeout?: number },
): Promise<string> {
  return (await getPage(url, opts)).body;
}

/* ---------------------------------------------------------------- helpers */

const abs = (href: string, from = BASE) => new URL(href, from).toString();
const clean = (value = "") =>
  value
    .replace(/\s+/g, " ")
    .replace(/^[\s·|]+|[\s·|]+$/g, "")
    .trim();
const num = (value: unknown): number | null => {
  const parsed = Number(String(value ?? "").replace(/[^\d]/g, ""));
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
};

function decodeEntities(value: string): string {
  return value
    .replace(/&amp;/g, "&")
    .replace(/&#0?38;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&#8217;/g, "'");
}

function stripTags(value: string): string {
  return clean(value.replace(/<[^>]+>/g, " "));
}

function attr(tag: string, name: string): string | null {
  return decodeEntities(new RegExp(`\\b${name}="([^"]*)"`, "i").exec(tag)?.[1] ?? "") || null;
}

function usableHref(value: string | null | undefined): string | null {
  const href = decodeEntities(value ?? "").trim();
  if (!href || href === "#" || /^javascript:/i.test(href)) return null;
  return href;
}

function isFileHost(url: string): boolean {
  try {
    const host = new URL(url).hostname;
    return FILE_HOSTS.some((item) => host === item || host.endsWith(`.${item}`));
  } catch {
    return false;
  }
}

const RE_JS_REDIRECT =
  /(?:window\.)?location(?:\.href)?\s*(?:=|\.replace\s*\()\s*["']([^"']+)["']/i;
const RE_META_REFRESH =
  /<meta[^>]+http-equiv=["']?refresh["']?[^>]+content=["'][^"']*url=([^"']+)["']/i;
const RE_FILE_URL = /https:\/\/video-downloads\.googleusercontent\.com\/[^"'\s<]+/;

const slugFromUrl = (url: string) => {
  const parsed = new URL(url);
  if (parsed.origin !== BASE) return null;
  return (
    parsed.pathname.match(/^\/download-(.+?)\/?$/)?.[1] ??
    parsed.pathname.match(/^\/([^/]+)\/?$/)?.[1] ??
    null
  );
};
const downloadUrl = (slug: string) =>
  `${BASE}/download-${slug.replace(/^\/?download-/, "").replace(/^\/|\/$/g, "")}/`;

function tokens(value: string): string[] {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .split(" ")
    .filter((word) => word.length > 1 && !STOP_WORDS.has(word));
}

/* ----------------------------------------------------------------- search */

interface SearchHit {
  slug: string;
  title: string;
  url: string;
  type: "batch" | "movie" | "series";
  latestEpisode: number | null;
}

function parseSearch(html: string): SearchHit[] {
  const seen = new Set<string>();
  const results: SearchHit[] = [];

  for (const match of html.matchAll(
    /<a\b([^>]*\bclass="[^"]*\bcard\b[^"]*"[^>]*)>([\s\S]*?)<\/a>/gi,
  )) {
    const href = attr(match[1], "href");
    if (!href) continue;
    const full = abs(href);
    const slug = slugFromUrl(full);
    if (!slug || seen.has(slug)) continue;
    seen.add(slug);

    const inner = match[2];
    const meta = stripTags(
      /class="[^"]*\bcard-m\b[^"]*"[^>]*>([\s\S]*?)<\/(?:div|span|p)>/i.exec(inner)?.[1] ?? "",
    );
    const flags = stripTags(
      /class="[^"]*\bbadge-light\b[^"]*"[^>]*>([\s\S]*?)<\/(?:div|span)>/i.exec(inner)?.[1] ?? "",
    ).toLowerCase();
    const title =
      stripTags(
        /class="[^"]*\bcard-t\b[^"]*"[^>]*>([\s\S]*?)<\/(?:div|span|h\d)>/i.exec(inner)?.[1] ?? "",
      ) || clean(attr(match[1], "title") ?? "");
    if (!title) continue;

    results.push({
      slug,
      title,
      url: full,
      latestEpisode: num(attr(match[1], "data-ep")),
      type: /movie/i.test(meta)
        ? "movie"
        : flags.includes("batch") || flags.includes("full")
          ? "batch"
          : "series",
    });
  }

  return results;
}

async function search(query: string): Promise<SearchHit[]> {
  const url = `${BASE}/?s=${encodeURIComponent(query)}`;
  return parseSearch(await get(url, { referer: BASE }));
}

function rankHits(hits: SearchHit[], target: AnimeflixTarget): SearchHit[] {
  const wanted = tokens(target.title ?? "");
  const compactWanted = wanted.join("");
  const season = target.season ?? 1;

  return hits
    .map((hit) => {
      const haystack = `${hit.title} ${hit.slug}`.toLowerCase();
      const have = new Set(tokens(haystack));
      const covered = wanted.filter((word) => have.has(word)).length;
      let score = wanted.length > 0 ? (covered / wanted.length) * 10 : 5;
      if (covered < wanted.length) score -= 8;
      if (hit.title.toLowerCase() === (target.title ?? "").trim().toLowerCase()) score += 8;
      if (compactWanted && tokens(hit.title).join("") === compactWanted) score += 12;
      if (hit.type === "series" || hit.type === "batch") score += 5;
      if (hit.type === "batch") score -= 1;
      if (hit.latestEpisode) score += 2;

      const slug = hit.slug.replace(/[-/]+/g, " ");
      const episodic = /all episodes|season \d|episode|series/.test(slug) || hit.type === "series";
      if (target.type === "movie") {
        if (episodic && hit.type !== "movie") score -= 12;
      } else {
        if (hit.type === "movie") score -= 12;
        const marked = /season (\d+)/.exec(slug);
        if (marked && Number(marked[1]) === season) score += 8;
        else if (marked) score -= 6;
        else if (/all episodes/.test(slug) || hit.type === "series") score += 4;
      }

      return { hit, score };
    })
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, MAX_CANDIDATES)
    .map((entry) => entry.hit);
}

/* --------------------------------------------------------------- episodes */

interface QualityCard {
  quality: string;
  size: string;
  archive: string;
  season: number | null;
}

function cardsFromChunk(html: string, pageUrl: string, season: number | null): QualityCard[] {
  const cards: QualityCard[] = [];
  for (const chunk of html.split(/<div class="dl-card\b/i).slice(1)) {
    const quality = clean(/<span class="q">([^<]+)<\/span>/i.exec(chunk)?.[1] ?? "").toLowerCase();
    const href =
      /<a[^>]*class="[^"]*\bbtn\b[^"]*"[^>]*href="([^"]+)"/i.exec(chunk)?.[1] ??
      /href="([^"]*\/archives\/\d+[^"]*)"/i.exec(chunk)?.[1];
    if (!quality || !href) continue;
    cards.push({
      quality,
      size: clean(/<span class="dl-sub">([^<]+)<\/span>/i.exec(chunk)?.[1] ?? ""),
      archive: abs(decodeEntities(href), pageUrl),
      season,
    });
  }
  return cards;
}

function parseQualityCards(html: string, pageUrl: string): QualityCard[] {
  const blocks = [
    ...html.matchAll(
      /<details class="dl-season"[^>]*>[\s\S]*?<summary class="dl-group">([\s\S]*?)<\/summary>([\s\S]*?)<\/details>/gi,
    ),
  ];
  if (blocks.length) {
    return blocks.flatMap((block) => {
      const season = num(/season\s+(\d+)/i.exec(stripTags(block[1]))?.[1]);
      return cardsFromChunk(block[2], pageUrl, season);
    });
  }
  return cardsFromChunk(html, pageUrl, null);
}

interface EpisodeRow {
  number: number;
  title: string;
  links: Record<string, string>;
}

function parseGetlinks(
  html: string,
  pageUrl: string,
  quality: string,
): { number: number; title: string; quality: string; link: string }[] {
  const found: { number: number; title: string; quality: string; link: string }[] = [];
  for (const match of html.matchAll(
    /<a\b[^>]*href="([^"]*\/getlink\/[^"]+)"[^>]*>([\s\S]{0,400}?)<\/a>/gi,
  )) {
    const link = abs(decodeEntities(match[1]), pageUrl);
    const label = stripTags(match[2]);
    const number = num(/(?:episode|ep|e)\s*(\d+)/i.exec(label)?.[1]) ?? num(label);
    if (!number) continue;
    found.push({ number, title: label, quality, link });
  }
  return found;
}

interface Plan {
  at: number;
  qualities: QualityCard[];
  episodes: EpisodeRow[];
}

const planCache = new Map<string, Plan>();

async function plan(
  slug: string,
  opts: { qualities?: string[]; season?: number } = {},
  pageUrl = downloadUrl(slug),
): Promise<Plan> {
  const key = `${pageUrl}:${opts.season ?? "all"}`;
  const hit = planCache.get(key);
  if (hit && Date.now() - hit.at < PAGE_TTL_MS) return hit;

  const all = parseQualityCards(await get(pageUrl, { referer: BASE }), pageUrl);
  if (!all.length) throw new Error(`No quality blocks for ${slug}`);

  const bySeason =
    opts.season != null && all.some((card) => card.season != null)
      ? all.filter((card) => card.season === opts.season)
      : all;
  const use = opts.qualities?.length
    ? bySeason.filter((card) => opts.qualities!.includes(card.quality))
    : bySeason;
  const rows = (
    await mapPool(
      use.length ? use : bySeason,
      async (card) => {
        const html = await get(card.archive, { referer: pageUrl });
        return parseGetlinks(html, card.archive, card.quality);
      },
      Math.min(4, (use.length ? use : bySeason).length),
    )
  ).flat();

  const merged = new Map<number, EpisodeRow>();
  for (const row of rows) {
    const existing = merged.get(row.number);
    if (existing) existing.links[row.quality] = row.link;
    else
      merged.set(row.number, {
        number: row.number,
        title: row.title,
        links: { [row.quality]: row.link },
      });
  }

  const entry: Plan = {
    at: Date.now(),
    qualities: all,
    episodes: [...merged.values()].sort((a, b) => a.number - b.number),
  };
  planCache.set(key, entry);
  return entry;
}

function pickEpisode(episodes: EpisodeRow[], wanted: number): EpisodeRow | undefined {
  const exact = episodes.find((entry) => entry.number === wanted);
  if (exact) return exact;
  if (episodes.length === 0) return undefined;
  const offset = Math.min(...episodes.map((entry) => entry.number)) - 1;
  return episodes.find((entry) => entry.number === offset + wanted);
}

/* ---------------------------------------------------------------- sources */

function driveDirect(url: string): string | null {
  const match =
    /^https?:\/\/(?:drive|docs)\.google\.com\/(?:file\/d\/|open\?id=)([A-Za-z0-9_-]{10,})/.exec(
      url,
    );
  return match ? `https://drive.google.com/uc?export=download&id=${match[1]}` : null;
}

/**
 * Walk interstitials until a real file host is reached. Only candidates that are
 * themselves file hosts count, so a CDN page cannot send us in circles.
 */
async function expand(url: string, hops = 0): Promise<string> {
  const driven = driveDirect(url);
  if (driven) return driven;
  if (isFileHost(url)) return url;
  if (hops > MAX_HOPS) throw new Error(`Too many hops resolving ${url.slice(0, 64)}`);

  const host = new URL(url).hostname;
  const cookie = cookieHeader(host);
  const res = await fetch(url, {
    headers: { ...NAV_HEADERS, referer: "https://driveseed.org/", ...(cookie ? { cookie } : {}) },
    redirect: "follow",
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  absorbCookies(res, url);
  if (!res.ok) throw new HttpError(res.status, url);

  const body = await res.text();
  trace("expand", url, res, body);

  if (isFileHost(res.url)) return res.url;
  const drivenFinal = driveDirect(res.url);
  if (drivenFinal) return drivenFinal;

  const fromQuery = usableHref(new URL(res.url).searchParams.get("url"));
  const fromBody = usableHref(body.match(RE_FILE_URL)?.[0]);
  const candidates = [
    fromQuery,
    fromBody,
    usableHref(/<a[^>]*id="downloadBtn"[^>]*href="([^"]+)"/i.exec(body)?.[1]),
    usableHref(/<a[^>]*href="([^"]+)"[^>]*id="downloadBtn"/i.exec(body)?.[1]),
    usableHref(/<input[^>]*id="dlLink"[^>]*value="([^"]+)"/i.exec(body)?.[1]),
    usableHref(/<a[^>]*href="([^"]+)"[^>]*class="[^"]*btn-danger/i.exec(body)?.[1]),
    usableHref(/<a[^>]*class="[^"]*btn-danger[^"]*"[^>]*href="([^"]+)"/i.exec(body)?.[1]),
  ]
    .filter((candidate): candidate is string => Boolean(candidate))
    .map((candidate) => abs(decodeEntities(candidate), res.url))
    .filter((candidate) => candidate !== url && isFileHost(candidate));

  for (const candidate of candidates) {
    try {
      return await expand(candidate, hops + 1);
    } catch (error) {
      if (DEBUG)
        console.error(`[hop] candidate failed: ${candidate.slice(0, 70)} ${String(error)}`);
    }
  }

  const redirect = RE_JS_REDIRECT.exec(body)?.[1] ?? RE_META_REFRESH.exec(body)?.[1];
  if (redirect) return expand(abs(decodeEntities(redirect), res.url), hops + 1);

  throw new Error(`No file-host link in ${url.slice(0, 64)} (len=${body.length})`);
}

/**
 * getlink either proxies DriveSeed's HTML or script-redirects to /file/<id>,
 * which needs ?key=<id> before it renders its buttons.
 */
async function fetchFilePage(link: string): Promise<{ at: number; body: string; url: string }> {
  let page = await getPage(link, { referer: `${EPISODES}/` });

  for (let hop = 0; hop < 3; hop++) {
    if (/btn-danger/i.test(page.body)) return page;

    const target = RE_JS_REDIRECT.exec(page.body)?.[1] ?? RE_META_REFRESH.exec(page.body)?.[1];
    if (target) {
      let next = abs(decodeEntities(target), page.url);
      const key = /\/file\/([^/?#]+)/.exec(next)?.[1];
      if (key && !/[?&]key=/.test(next)) next += `?key=${key}`;
      page = await getPage(next, { referer: "https://driveseed.org/" });
      continue;
    }

    const key = /driveseed\.org\/file\/([^/?#]+)/.exec(page.url)?.[1];
    if (key && !/[?&]key=/.test(page.url)) {
      page = await getPage(`${page.url}?key=${key}`, { referer: "https://driveseed.org/" });
      continue;
    }

    break;
  }

  return page;
}

interface ResolvedFile {
  url: string;
  via: string;
  name: string;
  size: string;
  quality: string;
}

async function resolveSource(getlink: string, quality: string): Promise<ResolvedFile> {
  const page = await fetchFilePage(getlink);
  const body = page.body;

  const href =
    usableHref(/<a href="([^"]+)"[^>]*class="[^"]*btn-danger/i.exec(body)?.[1]) ??
    usableHref(/<a[^>]*class="[^"]*btn-danger[^"]*"[^>]*href="([^"]+)"/i.exec(body)?.[1]);
  if (!href) throw new Error(`No instant link (len=${body.length}, url=${page.url})`);

  const via = abs(decodeEntities(href), page.url);
  const fileUrl = await expand(via);

  // Rows are Name / Format / Size, and the order is not fixed — match by label.
  const items = [
    ...body.matchAll(/class="[^"]*\blist-group-item\b[^"]*"[^>]*>([\s\S]*?)<\/(?:div|li|span)>/gi),
  ].map((match) => stripTags(match[1]));
  const field = (label: string) => {
    const matcher = new RegExp(`^${label}\\s*:`, "i");
    const row = items.find((text) => matcher.test(text));
    return clean((row ?? "").replace(matcher, ""));
  };

  const name = field("name") || clean(/Name\s*:\s*([^<\r\n]+)/i.exec(body)?.[1] ?? "");
  const size = field("size") || clean(/Size\s*:\s*([\d.]+\s*[KMG]B)/i.exec(body)?.[1] ?? "");
  const detected = name.match(/(\d{3,4})p/i)?.[1];

  return {
    url: fileUrl,
    via,
    name,
    size,
    quality: detected ? `${detected}p` : quality,
  };
}

function qualityRank(quality: string): number {
  return QUALITY_RANK[quality.trim().toLowerCase()] ?? 0;
}

function toResult(file: ResolvedFile, page: string): DirectResult {
  const host = new URL(file.url).hostname;
  const isDrive = /(^|\.)google\.com$/.test(host) || /(^|\.)googleusercontent\.com$/.test(host);
  const isPublicR2 = /(^|\.)r2\.dev$/i.test(host) || /cloudflarestorage\.com$/i.test(host);
  const kind = /\.mkv(?:$|[?#])/i.test(file.url) || /\.mkv$/i.test(file.name) ? "mkv" : "mp4";
  const name = file.name || `animeflix.${kind}`;

  const url =
    isPublicR2 && !isDrive
      ? `/api/download-file?${new URLSearchParams({ u: file.url, name }).toString()}`
      : file.url;

  const google = /googleusercontent\.com$/i.test(host);
  const expiry = google
    ? { at: Math.floor(Date.now() / 1000) + GOOGLE_TTL_S, soon: false }
    : expiryOf(file.url);

  return {
    kind,
    url,
    // Without the name every animeflix row reads "1080p | MKV" and the list
    // looks full of duplicates; it is also the name the file saves as.
    filename: name,
    label: [file.quality || "HD", file.size || "", isDrive ? "GDrive" : host].join(" | "),
    expires_at: expiry.at,
    expires_soon: expiry.soon,
    referer: page,
    headers: {},
    drm: false,
    variants: [],
  };
}

/**
 * No usable file for this candidate. A site that simply has nothing is an
 * empty 200; only an unreadable site is a 502.
 */
function fail(
  sourcePage: string,
  error: string,
  lastHop = sourcePage,
): {
  status: DirectStatus;
  payload: DirectPayload;
} {
  if (isTransportError(error)) {
    return { status: 502, payload: errorPayload(sourcePage, error) };
  }
  return { status: 200, payload: emptyPayload(sourcePage, error, { last_hop: lastHop }) };
}

async function harvest(
  hit: SearchHit,
  target: AnimeflixTarget,
): Promise<{ status: DirectStatus; payload: DirectPayload }> {
  const page = hit.url.startsWith("http") ? hit.url : downloadUrl(hit.slug);
  let prepared: Plan;
  try {
    prepared = await plan(hit.slug, { season: target.season }, page);
  } catch (error) {
    return fail(page, error instanceof Error ? error.message : "no links yet");
  }

  if (prepared.episodes.length === 0) return fail(page, "no episode links");

  const wanted =
    target.type !== "movie" && target.episode != null
      ? Number(target.episode)
      : target.type === "movie"
        ? 1
        : null;

  const rows: DirectResult[] = [];
  const failures: { _fail: string; _err: string }[] = [];

  const take =
    wanted != null
      ? [pickEpisode(prepared.episodes, wanted)].filter(
          (entry): entry is EpisodeRow => entry != null,
        )
      : prepared.episodes.slice(0, LIST_LIMIT);

  if (take.length === 0) return fail(page, `no episode ${wanted}`);

  const deadline = Date.now() + HARVEST_BUDGET_MS;

  for (const episode of take) {
    // Every quality the episode lists is resolved: picking just the top one
    // used to hide the only link that happened to be alive.
    const qualities = Object.keys(episode.links).sort((a, b) => qualityRank(b) - qualityRank(a));

    const resolved = await Promise.all(
      qualities.map((quality) =>
        withDeadline(
          resolveSource(episode.links[quality], quality)
            .then((file) => ({ quality, file }))
            .catch((error: unknown) => {
              const message = error instanceof Error ? error.message : "chain did not resolve";
              if (DEBUG) console.error(`[resolve] ${quality} failed: ${message}`);
              failures.push({ _fail: episode.links[quality], _err: message });
              return null;
            }),
          deadline,
          null,
        ),
      ),
    );

    for (const item of resolved) {
      if (!item || rows.length >= MAX_ROWS) continue;
      if (!rows.some((row) => row.url === item.file.url)) {
        rows.push(toResult(item.file, page));
      }
    }
    if (rows.length >= MAX_ROWS) break;
  }

  const good = sortDirect(rows);
  if (good.length === 0) {
    return {
      status: 200,
      payload: emptyPayload(page, "no links yet", {
        failures: failures.slice(0, 5),
        last_hop: failures[0]?._fail ?? page,
      }),
    };
  }

  return {
    status: 200,
    payload: {
      source_page: page,
      count: good.length,
      results: good,
      failed: failures.length,
      state: "ok",
    },
  };
}

interface CacheEntry {
  at: number;
  payload: DirectPayload;
}

const cache = new Map<string, CacheEntry>();
const inflight = new Map<string, Promise<Resolved>>();

interface Resolved {
  status: DirectStatus;
  payload: DirectPayload;
  cached: boolean;
}

export async function resolveAnimeflix(target: AnimeflixTarget): Promise<Resolved> {
  const title = (target.title ?? "").trim();
  if (!title) {
    return { status: 422, payload: { source_page: "", error: "404", last_hop: "" }, cached: false };
  }

  const key = [
    "animeflix",
    target.type,
    String(target.id ?? ""),
    target.season ?? 0,
    target.episode ?? 0,
    title.toLowerCase(),
  ].join(":");

  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) {
    const live = (hit.payload.results ?? []).filter(isLive);
    if (live.length > 0) {
      return {
        status: 200,
        payload: { ...hit.payload, count: live.length, results: live, state: "ok" },
        cached: true,
      };
    }
  }

  const running = inflight.get(key);
  if (running) return running;

  const run = (async (): Promise<Resolved> => {
    const searchPage = `${BASE}/?s=${encodeURIComponent(title)}`;
    let hits: SearchHit[];
    try {
      hits = rankHits(await search(title), target);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return {
        status: statusForSearchError(error),
        payload: errorPayload(searchPage, message),
        cached: false,
      };
    }
    if (hits.length === 0) {
      return {
        status: 200,
        payload: emptyPayload("", "not in the catalogue", {
          last_hop: searchPage,
        }),
        cached: false,
      };
    }

    let last: { status: DirectStatus; payload: DirectPayload } | null = null;
    for (const candidate of hits) {
      const result = await harvest(candidate, target);
      if (result.status === 200 && (result.payload.results ?? []).length > 0) {
        cache.set(key, { at: Date.now(), payload: result.payload });
        if (cache.size > CACHE_MAX_ENTRIES) {
          const oldest = [...cache.entries()].sort((a, b) => a[1].at - b[1].at).slice(0, 40);
          for (const [staleKey] of oldest) cache.delete(staleKey);
        }
        return { status: 200, payload: result.payload, cached: false };
      }
      last = result;
      if (result.payload.error !== "no links yet") break;
    }

    return {
      status: last?.status ?? 200,
      payload: last?.payload ?? emptyPayload("", "no files yet"),
      cached: false,
    };
  })();

  inflight.set(key, run);
  try {
    return await run;
  } finally {
    inflight.delete(key);
  }
}
