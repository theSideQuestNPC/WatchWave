/**
 * dl.vidsrc.party provider — HTML scraper + resolver + handler.
 * The documented JSON shape is not served; pages are HTML and files live on
 * dl.braflix.dev. JSON is still tried first in case an id does return it.
 */

/* ------------------------------------------------------------------ types */

export type MediaType = "movie" | "tv";
export type StreamFormat = "mp4" | "mkv";

export interface VidsrcMedia {
  tmdbId: number;
  imdbId?: string | null;
  type: MediaType;
  title: string;
  year?: string | null;
}

export interface Variant {
  quality: string;
  height: number;
  format: StreamFormat;
  url: string;
  size?: number;
  sizeLabel?: string;
}

export interface ResolvedSubtitle {
  label: string;
  lang: string;
  url: string;
  format: "vtt";
}

export interface ResolvedSource {
  provider: "vidsrc.party";
  url: string;
  quality: string;
  format: StreamFormat;
  height: number;
  size?: number;
  sizeLabel?: string;
  filename: string;
  contentType?: string;
  subtitles: ResolvedSubtitle[];
  expiresAt: number | null;
  media: VidsrcMedia;
}

export interface ResolveOptions {
  quality?: string;
  format?: StreamFormat | "auto";
  subtitleLang?: string | null;
  verify?: boolean;
  signal?: AbortSignal;
}

export class ProviderError extends Error {
  constructor(
    message: string,
    readonly status?: number,
    readonly url?: string,
  ) {
    super(message);
    this.name = "ProviderError";
  }
}

/* ----------------------------------------------------------------- config */

const BASE = (process.env.VIDSRC_PARTY_BASE ?? "https://dl.vidsrc.party").replace(/\/+$/, "");
const FILE_HOST = (process.env.VIDSRC_PARTY_FILE_HOST ?? "https://dl.braflix.dev").replace(
  /\/+$/,
  "",
);

const TIMEOUT_MS = Number(process.env.VIDSRC_PARTY_TIMEOUT_MS ?? 15_000);
const RETRIES = Number(process.env.VIDSRC_PARTY_RETRIES ?? 3);
const CACHE_TTL_MS = Number(process.env.VIDSRC_PARTY_CACHE_TTL_MS ?? 10 * 60_000);
const CACHE_MAX = 200;

const QUALITY_LADDER = ["2160p", "1440p", "1080p", "720p", "480p", "360p"];

const BROWSER_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";

const BASE_HEADERS: Record<string, string> = {
  "user-agent": BROWSER_UA,
  "accept-language": "en-US,en;q=0.9",
  referer: "https://vidsrc.party/",
  origin: "https://vidsrc.party",
};

/* ------------------------------------------------------------------ cache */

type CacheEntry = { at: number; value: unknown };
const cache = new Map<string, CacheEntry>();

function cacheGet<T>(key: string): T | undefined {
  const hit = cache.get(key);
  if (!hit) return undefined;
  if (Date.now() - hit.at > CACHE_TTL_MS) {
    cache.delete(key);
    return undefined;
  }
  cache.delete(key);
  cache.set(key, hit);
  return hit.value as T;
}

function cacheSet(key: string, value: unknown): void {
  if (cache.size >= CACHE_MAX) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(key, { at: Date.now(), value });
}

export function clearCache(): void {
  cache.clear();
}

/* --------------------------------------------------------------- plumbing */

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

const heightFromLabel = (label: string): number => {
  const m = /(\d{3,4})/.exec(label);
  return m ? Number(m[1]) : 0;
};

const normalizeQuality = (quality?: string): number | null => {
  if (!quality || quality === "best") return null;
  const m = /(\d{3,4})/.exec(quality);
  return m ? Number(m[1]) : null;
};

function withTimeout(signal?: AbortSignal): { signal: AbortSignal; done: () => void } {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error("timeout")), TIMEOUT_MS);
  const onAbort = () => controller.abort(signal?.reason);
  signal?.addEventListener("abort", onAbort, { once: true });
  return {
    signal: controller.signal,
    done: () => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
    },
  };
}

/** Accepts relative paths, protocol-relative, and any absolute host. */
export function resolveAny(pathOrUrl: string, base: string = BASE): string {
  if (!pathOrUrl) throw new ProviderError("Empty path");
  return new URL(pathOrUrl.replace(/&amp;/g, "&"), `${base}/`).toString();
}

async function fetchText(
  url: string,
  accept: string,
  opts: { signal?: AbortSignal } = {},
): Promise<{ body: string; finalUrl: string; status: number }> {
  let lastError: unknown;

  for (let attempt = 0; attempt < RETRIES; attempt++) {
    const { signal, done } = withTimeout(opts.signal);
    try {
      const res = await fetch(url, {
        headers: { ...BASE_HEADERS, accept },
        redirect: "follow",
        cache: "no-store",
        signal,
      });
      done();

      if (res.status === 404) throw new ProviderError("Not found", 404, url);
      if (res.status === 429 || res.status >= 500) {
        lastError = new ProviderError(`Upstream ${res.status}`, res.status, url);
        await sleep(300 * 2 ** attempt + Math.random() * 200);
        continue;
      }
      if (!res.ok) throw new ProviderError(`Upstream ${res.status}`, res.status, url);

      return { body: await res.text(), finalUrl: res.url || url, status: res.status };
    } catch (err) {
      done();
      if (err instanceof ProviderError && err.status === 404) throw err;
      lastError = err;
      if (opts.signal?.aborted) throw err;
      await sleep(300 * 2 ** attempt + Math.random() * 200);
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new ProviderError("Request failed", undefined, url);
}

/* ---------------------------------------------------------------- scraping */

function extractJsonBlobs(html: string): string[] {
  const out: string[] = [];
  const limit = Math.min(html.length, 2_000_000);

  for (let i = 0; i < limit; i++) {
    if (html[i] !== "{") continue;
    let depth = 0;
    let inStr = false;
    let esc = false;

    for (let j = i; j < Math.min(limit, i + 400_000); j++) {
      const c = html[j];
      if (inStr) {
        if (esc) esc = false;
        else if (c === "\\") esc = true;
        else if (c === '"') inStr = false;
        continue;
      }
      if (c === '"') {
        inStr = true;
        continue;
      }
      if (c === "{") depth++;
      else if (c === "}") {
        depth--;
        if (depth === 0) {
          const slice = html.slice(i, j + 1);
          if (slice.includes('"downloads"') || slice.includes('"quality"')) out.push(slice);
          i = j;
          break;
        }
      }
    }
    if (out.length >= 5) break;
  }
  return out;
}

function sizeNear(html: string, index: number): { size?: number; sizeLabel?: string } {
  const window = html.slice(Math.max(0, index - 1200), index + 1200);
  const m = /([\d.]+)\s?(GB|MB)/i.exec(window);
  if (!m) return {};
  const value = Number(m[1]);
  const bytes = Math.round(value * (m[2].toUpperCase() === "GB" ? 1024 ** 3 : 1024 ** 2));
  return {
    size: Number.isFinite(bytes) ? bytes : undefined,
    sizeLabel: `${m[1]} ${m[2].toUpperCase()}`,
  };
}

function addVariant(
  map: Map<string, Variant>,
  rawUrl: string,
  pageUrl: string,
  html: string,
  index: number,
  hint?: { quality?: string; format?: StreamFormat },
): void {
  let url: string;
  try {
    url = resolveAny(rawUrl, pageUrl);
  } catch {
    return;
  }

  const parsed = new URL(url);
  if (!/\/download\/(movie|tv)\//.test(parsed.pathname)) return;

  const qualityParam = parsed.searchParams.get("quality") ?? "";
  const quality =
    hint?.quality ||
    (/^\d{3,4}p?$/i.test(qualityParam) ? qualityParam.replace(/p?$/i, "p") : "") ||
    (/(\d{3,4})p/i.exec(rawUrl)?.[1] ? `${/(\d{3,4})p/i.exec(rawUrl)![1]}p` : "");
  if (!quality) return;

  const format: StreamFormat =
    hint?.format ??
    (parsed.searchParams.get("format") === "mkv" || /\.mkv(\?|$)/i.test(rawUrl) ? "mkv" : "mp4");

  const key = `${quality}|${format}`;
  if (map.has(key)) return;

  const { size, sizeLabel } = sizeNear(html, index);
  map.set(key, { quality, height: heightFromLabel(quality), format, url, size, sizeLabel });
}

function parseVariants(html: string, pageUrl: string): Variant[] {
  const map = new Map<string, Variant>();

  for (const blob of extractJsonBlobs(html)) {
    let json: unknown;
    try {
      json = JSON.parse(blob);
    } catch {
      continue;
    }
    const downloads = (json as { downloads?: unknown }).downloads;
    if (!Array.isArray(downloads)) continue;

    for (const entry of downloads as Array<Record<string, unknown>>) {
      const quality = typeof entry.quality === "string" ? entry.quality : undefined;
      if (!quality) continue;
      for (const format of ["mp4", "mkv"] as StreamFormat[]) {
        const path = entry[format];
        if (typeof path !== "string") continue;
        addVariant(map, path, pageUrl, html, 0, { quality, format });
        const added = map.get(`${quality}|${format}`);
        if (added) {
          if (typeof entry.size === "number") added.size = entry.size;
          if (typeof entry.sizeLabel === "string") added.sizeLabel = entry.sizeLabel;
        }
      }
    }
    if (map.size > 0) return [...map.values()];
  }

  const anchorRe = /<a\b[^>]*href=["']([^"']+)["']/gi;
  for (let m = anchorRe.exec(html); m; m = anchorRe.exec(html)) {
    addVariant(map, m[1], pageUrl, html, m.index);
  }

  const bareRe = /\/download\/(?:movie|tv)\/[A-Za-z0-9_\-/]+(?:\?[^\s"'<>\\]*)?/g;
  for (let m = bareRe.exec(html); m; m = bareRe.exec(html)) {
    addVariant(map, m[0], pageUrl, html, m.index);
  }

  return [...map.values()];
}

function parseFilename(html: string, fallback: string): string {
  const og = /<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i.exec(html);
  const title = og?.[1] ?? /<title[^>]*>([^<]+)<\/title>/i.exec(html)?.[1];
  if (!title) return fallback;
  return (
    title
      .replace(/\s*[-|–]\s*(vidsrc|download|dl).*$/i, "")
      .replace(/\s+/g, " ")
      .trim() || fallback
  );
}

function parseSubtitles(html: string, pageUrl: string): ResolvedSubtitle[] {
  const out = new Map<string, ResolvedSubtitle>();
  const re = /(?:https?:)?\/\/[^"'\s<>]+?\.vtt|\/[^"'\s<>]+?\.vtt/gi;
  for (let m = re.exec(html); m; m = re.exec(html)) {
    let url: string;
    try {
      url = resolveAny(m[0], pageUrl);
    } catch {
      continue;
    }
    if (out.has(url)) continue;
    const label = decodeURIComponent(new URL(url).pathname.split("/").pop() ?? "subtitle");
    const lang = /(?:^|[.\-_])([a-z]{2})(?:[.\-_]|$)/i.exec(label)?.[1] ?? "und";
    out.set(url, { label, lang, url, format: "vtt" });
    if (out.size >= 8) break;
  }
  return [...out.values()];
}

async function probeLadder(
  kind: MediaType,
  tmdbId: number,
  season: number | undefined,
  episode: number | undefined,
  signal?: AbortSignal,
): Promise<Variant[]> {
  const path =
    kind === "movie"
      ? `${FILE_HOST}/download/movie/${tmdbId}`
      : `${FILE_HOST}/download/tv/${tmdbId}/${season}/${episode}`;

  const found: Variant[] = [];
  for (const quality of QUALITY_LADDER) {
    for (const format of ["mp4", "mkv"] as StreamFormat[]) {
      const url = `${path}?quality=${quality}${format === "mkv" ? "&format=mkv" : ""}`;
      const { signal: s, done } = withTimeout(signal);
      try {
        const res = await fetch(url, {
          method: "HEAD",
          headers: { ...BASE_HEADERS, accept: "*/*" },
          redirect: "follow",
          signal: s,
        });
        const type = res.headers.get("content-type") ?? "";
        if ((res.ok || res.status === 206) && (/video|octet-stream/i.test(type) || !type)) {
          const length = Number(res.headers.get("content-length") ?? 0);
          found.push({
            quality,
            height: heightFromLabel(quality),
            format,
            url: res.url || url,
            size: length > 0 ? length : undefined,
            sizeLabel: length > 0 ? `${(length / 1024 ** 3).toFixed(2)} GB` : undefined,
          });
        }
      } catch {
        /* keep walking */
      } finally {
        done();
      }
    }
  }
  return found;
}

interface PageResult {
  variants: Variant[];
  filename: string;
  subtitles: ResolvedSubtitle[];
  media: VidsrcMedia;
}

async function loadPage(
  kind: MediaType,
  tmdbId: number,
  season?: number,
  episode?: number,
  opts: { signal?: AbortSignal } = {},
): Promise<PageResult> {
  const path = kind === "movie" ? `/movie/${tmdbId}` : `/tv/${tmdbId}/${season}/${episode}`;
  const cacheKey = `${kind}:${tmdbId}:${season ?? ""}:${episode ?? ""}`;

  const cached = cacheGet<PageResult>(cacheKey);
  if (cached) return cached;

  const pageUrl = `${BASE}${path}`;
  const { body, finalUrl } = await fetchText(
    pageUrl,
    "text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8",
    opts,
  );

  const media: VidsrcMedia = {
    tmdbId,
    type: kind,
    title: parseFilename(body, `tmdb-${tmdbId}`),
  };

  let variants = parseVariants(body, finalUrl);
  if (variants.length === 0) {
    variants = await probeLadder(kind, tmdbId, season, episode, opts.signal);
  }
  if (variants.length === 0) throw new ProviderError("No download variants found");

  const result: PageResult = {
    variants,
    filename: media.title,
    subtitles: parseSubtitles(body, finalUrl),
    media,
  };
  cacheSet(cacheKey, result);
  return result;
}

export const getMovie = (tmdbId: number, opts?: { signal?: AbortSignal }) =>
  loadPage("movie", tmdbId, undefined, undefined, opts);

export const getEpisode = (
  tmdbId: number,
  season: number,
  episode: number,
  opts?: { signal?: AbortSignal },
) => loadPage("tv", tmdbId, season, episode, opts);

/* --------------------------------------------------------------- selection */

function pickVariant(
  variants: Variant[],
  quality: string | undefined,
  format: StreamFormat | "auto" | undefined,
): Variant {
  const sorted = [...variants].sort((a, b) => b.height - a.height);
  const target = normalizeQuality(quality);

  let chosen = sorted[0];
  if (target !== null) {
    chosen =
      sorted.find((v) => v.height === target) ??
      sorted.find((v) => v.height <= target) ??
      sorted[sorted.length - 1];
  }

  const wantsMkv = format === "mkv" || format === "auto";
  if (wantsMkv) {
    const mkv =
      sorted.find((v) => v.height === chosen.height && v.format === "mkv") ??
      sorted.find((v) => v.format === "mkv" && v.height === chosen.height);
    if (mkv) chosen = mkv;
  }
  return chosen;
}

export async function verifyLink(
  url: string,
  opts: { signal?: AbortSignal } = {},
): Promise<{ contentType: string | null; finalUrl: string }> {
  const probe = async (method: "HEAD" | "GET") => {
    const { signal, done } = withTimeout(opts.signal);
    try {
      return await fetch(url, {
        method,
        headers: {
          ...BASE_HEADERS,
          accept: "*/*",
          ...(method === "GET" ? { range: "bytes=0-1" } : {}),
        },
        redirect: "follow",
        signal,
      });
    } finally {
      done();
    }
  };

  let res = await probe("HEAD");
  if (res.status === 405 || res.status === 501 || res.status === 403) res = await probe("GET");
  if (!res.ok && res.status !== 206) {
    throw new ProviderError(`Link verification failed (${res.status})`, res.status, url);
  }

  const contentType = res.headers.get("content-type");
  if (contentType && !/video|octet-stream|binary/i.test(contentType)) {
    throw new ProviderError(`Unexpected content-type: ${contentType}`, undefined, url);
  }
  return { contentType, finalUrl: res.url || url };
}

function pickSubtitles(subs: ResolvedSubtitle[], lang: string | null | undefined) {
  if (lang === null || subs.length === 0) return [];
  if (!lang) return subs;
  const hit = subs.filter((s) => s.lang.toLowerCase().startsWith(lang.toLowerCase()));
  return [...hit, ...subs.filter((s) => !hit.includes(s))].slice(0, 8);
}

async function toResolved(page: PageResult, options: ResolveOptions = {}): Promise<ResolvedSource> {
  const variant = pickVariant(page.variants, options.quality, options.format);

  let url = variant.url;
  let contentType: string | undefined;
  if (options.verify !== false) {
    const verified = await verifyLink(url, { signal: options.signal });
    contentType = verified.contentType ?? undefined;
    url = verified.finalUrl;
  }

  return {
    provider: "vidsrc.party",
    url,
    quality: variant.quality,
    format: variant.format,
    height: variant.height,
    size: variant.size,
    sizeLabel: variant.sizeLabel,
    filename: page.filename,
    contentType,
    subtitles: pickSubtitles(page.subtitles, options.subtitleLang),
    expiresAt: null,
    media: page.media,
  };
}

export async function resolveMovie(tmdbId: number, options: ResolveOptions = {}) {
  return toResolved(await getMovie(tmdbId, { signal: options.signal }), options);
}

export async function resolveEpisode(
  tmdbId: number,
  season: number,
  episode: number,
  options: ResolveOptions = {},
) {
  return toResolved(await getEpisode(tmdbId, season, episode, { signal: options.signal }), options);
}

export function buildDownloadPath(
  kind: MediaType,
  tmdbId: number,
  quality: string,
  extra?: { season?: number; episode?: number; format?: StreamFormat; sub?: string },
): string {
  const params = new URLSearchParams({ quality });
  if (extra?.format) params.set("format", extra.format);
  if (extra?.sub) params.set("sub", extra.sub);
  const path =
    kind === "movie"
      ? `/download/movie/${tmdbId}`
      : `/download/tv/${tmdbId}/${extra?.season}/${extra?.episode}`;
  return `${FILE_HOST}${path}?${params.toString()}`;
}

/* ---------------------------------------------------------------- resolver */

export interface ResolveContext {
  type: MediaType;
  tmdbId: number;
  season?: number;
  episode?: number;
  options?: ResolveOptions;
}

export interface Resolver {
  id: string;
  priority: number;
  match(ctx: ResolveContext): boolean;
  resolve(ctx: ResolveContext): Promise<ResolvedSource>;
}

export interface ResolveFailure {
  id: string;
  message: string;
}

export class ResolveAggregateError extends Error {
  constructor(readonly failures: ResolveFailure[]) {
    super(`All resolvers failed: ${failures.map((f) => f.id).join(", ") || "none matched"}`);
    this.name = "ResolveAggregateError";
  }
}

export const vidsrcPartyResolver: Resolver = {
  id: "vidsrc.party",
  priority: 10,
  match: () => true,
  resolve: ({ type, tmdbId, season, episode, options }) => {
    if (type === "tv") {
      if (!season || !episode) throw new Error("season and episode required for tv");
      return resolveEpisode(tmdbId, season, episode, options);
    }
    return resolveMovie(tmdbId, options);
  },
};

export const resolvers: Resolver[] = [vidsrcPartyResolver].sort((a, b) => a.priority - b.priority);

export function resolveBest(
  ctx: ResolveContext,
  opts: { minPriority?: number; signal?: AbortSignal } = {},
): Promise<ResolvedSource> {
  const candidates = resolvers.filter((r) => r.priority >= (opts.minPriority ?? 0) && r.match(ctx));
  if (candidates.length === 0) return Promise.reject(new ResolveAggregateError([]));

  return new Promise<ResolvedSource>((resolve, reject) => {
    const failures: ResolveFailure[] = [];

    const attempt = (index: number): void => {
      if (opts.signal?.aborted) return reject(opts.signal.reason);
      const resolver = candidates[index];
      if (!resolver) return reject(new ResolveAggregateError(failures));

      resolver
        .resolve({ ...ctx, options: { ...ctx.options, signal: opts.signal } })
        .then((source) => {
          if (source?.url) resolve(source);
          else {
            failures.push({ id: resolver.id, message: "empty result" });
            attempt(index + 1);
          }
        })
        .catch((err: unknown) => {
          failures.push({
            id: resolver.id,
            message: err instanceof Error ? err.message : String(err),
          });
          attempt(index + 1);
        });
    };

    attempt(0);
  });
}

/* ---------------------------------------------------------------- handler */

const safeFilename = (name: string, format: string): string =>
  `${(name.replace(/[^\w\s.\-()]+/g, "").trim() || "download").slice(0, 120)}.${format}`;

export async function handleDownloadRequest(request: Request): Promise<Response> {
  const sp = new URL(request.url).searchParams;
  const type: MediaType = sp.get("type") === "tv" ? "tv" : "movie";
  const tmdbId = Number(sp.get("id"));

  if (!Number.isInteger(tmdbId) || tmdbId <= 0) {
    return Response.json({ error: "invalid id" }, { status: 400 });
  }

  const season = sp.get("season") ? Number(sp.get("season")) : undefined;
  const episode = sp.get("episode") ? Number(sp.get("episode")) : undefined;
  const wantsStream = sp.get("stream") === "1";

  if (type === "tv" && (!season || !episode)) {
    return Response.json({ error: "season and episode required" }, { status: 400 });
  }

  try {
    const source = await resolveBest({
      type,
      tmdbId,
      season,
      episode,
      options: {
        quality: sp.get("quality") ?? "best",
        format: (sp.get("format") as StreamFormat | "auto" | null) ?? "auto",
        subtitleLang: sp.get("sub") ?? "en",
        verify: true,
      },
    });

    if (!wantsStream) {
      return Response.json(source, { headers: { "cache-control": "no-store" } });
    }

    const range = request.headers.get("range");
    const upstream = await fetch(source.url, {
      headers: { ...BASE_HEADERS, accept: "*/*", ...(range ? { range } : {}) },
      redirect: "follow",
    });

    if (!upstream.ok && upstream.status !== 206) {
      return Response.json({ error: `upstream ${upstream.status}` }, { status: 502 });
    }

    const headers = new Headers();
    for (const key of ["content-type", "content-length", "accept-ranges", "content-range"]) {
      const value = upstream.headers.get(key);
      if (value) headers.set(key, value);
    }
    headers.set(
      "content-disposition",
      `attachment; filename="${safeFilename(source.filename, source.format)}"`,
    );
    headers.set("cache-control", "no-store");

    return new Response(upstream.body, { status: upstream.status, headers });
  } catch (err) {
    if (err instanceof ResolveAggregateError) {
      return Response.json({ error: "no source", failures: err.failures }, { status: 404 });
    }
    return Response.json(
      { error: err instanceof Error ? err.message : "unknown error" },
      { status: 502 },
    );
  }
}
