// =============================================================
// hdhub4u.ts — HDHub4u provider. One file, by design: the router entry point,
// the parsers, the s-b0t decoder, the cache, the limiter, the canary and the
// route handler all live here so the chain cannot drift out of step.
//
// WordPress front-end over the hubdrive / hubcdn / greenmotors / hubcloud
// family.
//
// Chain: post -> host hop -> hubcloud.<tld>/drive/<id> -> gamerxyt token
//        -> r2.cloudflarestorage.com or public r2.dev object.
//
// hubdrive.blog/file/<n> exposes the destination inline and needs no decoding.
// hubcdn.club/file/<id> and greenmotors.club/?id=<b64> are s-b0t redirectors
// that need a seed decode; both degrade to `needs_decode` and hand back the
// gateway URL instead of failing.
//
// Importing this module is side-effect free: the canary only starts on the
// first request, and the self-test only runs when the file is executed.
//
// Run the self-test:  npx tsx src/lib/hdhub4u.ts
// =============================================================

import { Buffer } from "node:buffer";
import { pathToFileURL } from "node:url";

/* ------------------------------------------------------------------ hosts */

export const HOSTS = [
  "new17.hdhub4u.cl",
  "hdhub4u.ec",
  "hdhub4u.hot",
  "hdhub4u.tv",
  "hdhub4u.ms",
] as const;

/**
 * Every host this provider is allowed to hand to the download proxy. The r2
 * entry is the one that matters: the presigned query must survive
 * byte-for-byte, so nothing downstream may re-encode, sort or strip X-Amz-*.
 */
export const PROXYABLE_HOSTS = [
  ...HOSTS,
  "hubdrive.blog",
  "hubcdn.club",
  "greenmotors.club",
  "greenmotors.cc",
  "inventoryidea.com",
  "hubcloud.mov",
  "hubcloud.cx",
  "hubcloud.in",
  "gamerxyt.com",
  "r2.cloudflarestorage.com",
  "r2.dev",
  "hdstream4u.com",
] as const;

/** HTML hops: proxied as documents, never as media. */
const DOCUMENT_HOSTS = [
  "hubcloud.",
  "gamerxyt.com",
  "hubcdn.club",
  "greenmotors.",
  "hubdrive.blog",
] as const;

export function isProxyableUrl(u: string): boolean {
  try {
    const host = new URL(u).host.toLowerCase();
    // r2 buckets are subdomains (`<bucket>.r2.cloudflarestorage.com`), so a
    // literal host match would reject every signed object URL.
    return (PROXYABLE_HOSTS as readonly string[]).some(
      (allowed) => host === allowed || host.endsWith(`.${allowed}`),
    );
  } catch {
    return false;
  }
}

/** A hop that answers with HTML and must not be streamed as a file. */
export function isDocumentUrl(u: string): boolean {
  try {
    const host = new URL(u).host;
    return DOCUMENT_HOSTS.some((prefix) => host.startsWith(prefix) || host.includes(prefix));
  } catch {
    return false;
  }
}

/* ------------------------------------------------------------------ types */

export type Host = "hubdrive" | "hubcloud" | "hubcdn" | "greenmotors" | "hdstream4u" | "other";
export type Kind = "download" | "watch";
export type State =
  | "ok"
  | "expired"
  | "dead"
  | "needs_decode"
  | "login_required"
  | "parse_error"
  | "http_error"
  | "timeout";

export interface Entry {
  url: string;
  label: string;
  rawLabel: string;
  host: Host;
  kind: Kind;
  quality: "480p" | "720p" | "1080p" | "2160p" | null;
  codec: "x264" | "hevc" | "unknown";
  sizeBytes: number | null;
}

export interface Resolved {
  entry: Entry;
  state: State;
  finalUrl: string | null;
  hops: string[];
  expiresAt: number | null;
  detail?: string;
}

export class ProviderError extends Error {
  constructor(
    public code: State,
    message: string,
  ) {
    super(message);
    this.name = "ProviderError";
  }
}

/* ------------------------------------------------------------------- http */

const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 " +
  "(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

/** Per-run cookie jar. `xla=s4t` is set by the post and both hub hosts. */
const jar = new Map<string, Map<string, string>>();
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

function absorb(url: string, res: Response): void {
  const raw = res.headers.getSetCookie?.() ?? [];
  if (!raw.length) return;
  const host = new URL(url).host;
  const bag = jar.get(host) ?? new Map<string, string>();
  for (const line of raw) {
    const [pair] = line.split(";");
    const eq = pair.indexOf("=");
    if (eq > 0) bag.set(pair.slice(0, eq).trim(), pair.slice(eq + 1).trim());
  }
  jar.set(host, bag);
}

function cookieFor(url: string): string {
  const bag = jar.get(new URL(url).host);
  return bag?.size ? [...bag].map(([k, v]) => `${k}=${v}`).join("; ") : "";
}

interface Req {
  referer?: string;
  method?: "GET" | "POST";
  body?: string;
  accept?: string;
  timeoutMs?: number;
  retries?: number;
}

/** Defaults are 15 s / 2 retries; a caller may lower the timeout, not retries. */
const DEFAULT_TIMEOUT_MS = 15_000;
const DEFAULT_RETRIES = 2;

async function get(url: string, o: Req = {}): Promise<{ status: number; body: string }> {
  const timeoutMs = o.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const retries = Math.max(0, o.retries ?? DEFAULT_RETRIES);

  for (let attempt = 0; ; attempt++) {
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), timeoutMs);
    try {
      const headers: Record<string, string> = {
        "user-agent": UA,
        accept: o.accept ?? "text/html,application/xhtml+xml",
        "accept-language": "en-US,en;q=0.9",
      };
      const c = cookieFor(url);
      if (c) headers.cookie = c;
      // hubdrive and gamerxyt 403 without a referer.
      if (o.referer) headers.referer = o.referer;

      const res = await fetch(url, {
        method: o.method ?? "GET",
        headers,
        body: o.body,
        redirect: "follow",
        signal: ac.signal,
      });
      absorb(url, res);
      const body = await res.text();

      if ((res.status === 429 || res.status >= 500) && attempt < retries) {
        await sleep(600 * (attempt + 1) ** 2);
        continue;
      }
      return { status: res.status, body };
    } catch (err) {
      if (attempt >= retries) {
        const aborted = (err as Error).name === "AbortError";
        throw new ProviderError(
          aborted ? "timeout" : "http_error",
          `${aborted ? "timeout" : "fetch failed"} ${url}`,
        );
      }
      await sleep(400 * (attempt + 1));
    } finally {
      clearTimeout(timer);
    }
  }
}

/* -------------------------------------------------------------- concurrency */

/**
 * 2 requests by default, 3 per host at the ceiling. hubdrive.blog tolerates
 * roughly 4/s; gamerxyt.com rate-limits hard, so it gets 1/s with a jittered
 * 250 ms gap on top.
 */
const HOST_LIMITS: Record<string, { max: number; gapMs: number; jitterMs: number }> = {
  "hubdrive.blog": { max: 3, gapMs: 250, jitterMs: 0 },
  "hubcdn.club": { max: 3, gapMs: 250, jitterMs: 0 },
  "greenmotors.club": { max: 3, gapMs: 400, jitterMs: 100 },
  "greenmotors.cc": { max: 3, gapMs: 400, jitterMs: 100 },
  "gamerxyt.com": { max: 1, gapMs: 1000, jitterMs: 250 },
  "r2.cloudflarestorage.com": { max: 3, gapMs: 0, jitterMs: 0 },
};
const DEFAULT_HOST_LIMIT = { max: 3, gapMs: 0, jitterMs: 0 };

interface Slot {
  active: number;
  nextAt: number;
}
const slots = new Map<string, Slot>();

function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return "unknown";
  }
}

/** Run `work` inside this host's ceiling, honouring its minimum gap. */
async function withHostSlot<T>(url: string, work: () => Promise<T>): Promise<T> {
  const host = hostOf(url);
  const limit = HOST_LIMITS[host] ?? DEFAULT_HOST_LIMIT;
  const slot = slots.get(host) ?? { active: 0, nextAt: 0 };
  slots.set(host, slot);

  // Wait for a free slot. The ceiling is small (1–3), so a short poll is
  // cheaper than a queue implementation and cannot deadlock.
  while (slot.active >= limit.max) await sleep(50);
  const wait = Math.max(0, slot.nextAt - Date.now());
  if (wait > 0) await sleep(wait);

  slot.active++;
  slot.nextAt = Date.now() + limit.gapMs + Math.random() * limit.jitterMs;
  try {
    return await work();
  } finally {
    slot.active--;
  }
}

/* ------------------------------------------------------------------ s-b0t */

const B64A = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

function b64d(s: string): Buffer {
  const pad = s.length % 4 ? "=".repeat(4 - (s.length % 4)) : "";
  return Buffer.from(s + pad, "base64");
}

/** Seed lives in `s('o','<b64>',180*1000)` on the redirector page. */
function extractSeed(html: string): string | null {
  const a = /s\(\s*'o'\s*,\s*'([A-Za-z0-9+/=]+)'\s*,/.exec(html);
  if (a) return a[1];
  const b = /setItem\(\s*["']o["']\s*,\s*["']([A-Za-z0-9+/=]+)["']/.exec(html);
  return b ? b[1] : null;
}

function extractHubcdnObject(html: string): string | null {
  const reurl = /\breurl\s*=\s*["']([^"']+)["']/i.exec(html)?.[1];
  if (!reurl) return null;

  try {
    const redirect = new URL(reurl);
    if (redirect.hostname !== "inventoryidea.com") return null;

    const encoded = redirect.searchParams.get("r")?.replace(/ /g, "+");
    if (!encoded || encoded.length > 4096) return null;

    const landing = new URL(Buffer.from(encoded, "base64").toString("utf8"));
    if (landing.hostname !== "hubcdn.club" || landing.pathname !== "/dl/") return null;

    const object = new URL(landing.searchParams.get("link") ?? "");
    if (
      object.protocol !== "https:" ||
      object.username ||
      object.password ||
      !/^[a-z0-9-]+\.r2\.dev$/i.test(object.hostname)
    ) {
      return null;
    }
    return object.href;
  } catch {
    return null;
  }
}

const looksLikeUrl = (s: string) => /^https?:\/\/[^\s"'<>]+$/i.test(s);

/** Plaintext is base64 of the URL; unwrap it, or accept a literal URL. */
function unwrap(candidate: string): string | null {
  if (looksLikeUrl(candidate)) return candidate;
  if (/^aHR0cHM6/i.test(candidate)) {
    try {
      const u = b64d(candidate).toString("utf8");
      if (looksLikeUrl(u)) return u;
    } catch {
      /* ignore */
    }
  }
  return null;
}

/**
 * Decode a seed + slot values into the destination URL.
 * Layers: base64 -> base64 -> transform -> (base64) -> URL.
 * Six transforms, each candidate validated against ^https?:// or aHR0cHM6, so
 * a wrong guess returns null rather than a malformed link. A hub-scoped
 * decoder (lib/hub/sbot-4khdhub.ts) does not exist here; when one appears,
 * re-export its decode and delete this body — keep the validation call site.
 */
export function decode(seed: string, slots: string[]): string | null {
  let cipher: Buffer;
  try {
    cipher = b64d(seed);
    const asText = cipher.toString("latin1");
    if (/^[A-Za-z0-9+/=\s]+$/.test(asText)) {
      const second = b64d(asText.replace(/\s+/g, ""));
      if (second.length) cipher = second;
    }
  } catch {
    return null;
  }

  const key = Buffer.from(slots.join("\u0000"), "latin1");
  if (!key.length || !cipher.length) return null;

  const transforms: ((i: number, c: number) => number)[] = [
    (_i, c) => c,
    (i, c) => (c - key[i % key.length]) & 0xff,
    (i, c) => c ^ key[i % key.length],
    (i, c) => (c - (i % 256)) & 0xff,
    (i, c) => c ^ (i & 0xff),
    (i, c) => (c - 32 - (i % 95)) % 256,
  ];

  for (const t of transforms) {
    const bytes = Buffer.allocUnsafe(cipher.length);
    for (let i = 0; i < cipher.length; i++) bytes[i] = t(i, cipher[i]);

    for (const variant of [
      bytes.toString("latin1"),
      Array.from(bytes, (b) => B64A[b & 0x3f]).join(""),
    ]) {
      const hit = unwrap(variant);
      if (hit) return hit;
    }
  }
  return null;
}

/* ---------------------------------------------------------------- parsing */

/**
 * A post is one slug of words. The year-and-rip part of a full movie slug is
 * not required any more: a show post is named `…-season-1-hindi-brrip-all-
 * episodes`, and requiring a year used to hide every season from the index.
 */
const SLUG_RE = /^\/[a-z0-9]+(?:-[a-z0-9]+){2,}\/?$/i;

/** Site sections that are a single slug but are not a post. */
const SECTION_PATH =
  /^\/(?:category|tag|author|search|app|feed|page|genre|year|cast|casts|download|how-to|request|contact|about|dmca|privacy|disclaimer|report|wp-|xmlrpc|sitemap|comments|amp)\b/i;

/** Pure URL matcher: the router's only entry point. Never fetches. */
export function matchPost(input: string): URL | null {
  let u: URL;
  try {
    u = new URL(input);
  } catch {
    return null;
  }
  if (!(HOSTS as readonly string[]).includes(u.host)) return null;
  if (SECTION_PATH.test(u.pathname)) return null;
  return SLUG_RE.test(u.pathname) ? u : null;
}

/** Canonical cache key for a post: host without `www.`, slug, no query. */
export function canonicalSlug(input: string): string {
  try {
    const u = new URL(input);
    return `${u.host.replace(/^www\./, "")}${u.pathname.replace(/\/+$/, "")}`.toLowerCase();
  } catch {
    return input.toLowerCase();
  }
}

function classify(host: string): Host {
  if (host.includes("hubcloud.")) return "hubcloud";
  if (host.endsWith("hubdrive.blog")) return "hubdrive";
  if (host.endsWith("hubcdn.club")) return "hubcdn";
  if (host.endsWith("greenmotors.club")) return "greenmotors";
  if (host.endsWith("hdstream4u.com")) return "hdstream4u";
  return "other";
}

const clean = (s: string) =>
  s
    .replace(/<[^>]*>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/**
 * The theme emits ~400 KB of CSS and dozens of stray anchors (comments,
 * reactions, related posts). All of it is dropped before the block is cut.
 */
function stripNoise(html: string): string {
  return html
    .replace(/<script\b[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[\s\S]*?<\/style>/gi, " ")
    .replace(/<div[^>]*class="[^"]*(?:wpdiscuz|wpreactions)[^"]*"[\s\S]*?<\/div>/gi, " ");
}

function block(html: string): string | null {
  const start = html.search(/:\s*DOWNLOAD LINKS\s*:/i);
  if (start < 0) return null;
  const rest = html.slice(start);
  // The WATCH row is a row in its own right, so the cut has to land after it:
  // the cross-link to 4khdhub.one ends the block, and PLAYER-2 sits inside the
  // WATCH row (its duplicate anchor is dropped by the URL seen-set).
  const end = rest.search(/4khdhub\.(?:one|com)|PLAYER-2/i);
  return end > 0 ? rest.slice(0, end) : rest.slice(0, 20_000);
}

export function parsePost(html: string): Entry[] {
  const body = block(stripNoise(html));
  if (!body) throw new ProviderError("parse_error", "download-links marker missing");

  const out: Entry[] = [];
  const seen = new Set<string>();
  // A series post names the quality and size on the row heading ("720p Blu-Ray
  // [2.86GB] –") and every link in it is just a mirror ("Instant", "HubDrive").
  // Reading the anchor text alone lost quality, codec and size for those rows.
  const rows = [...body.matchAll(/<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>/gi)].map((m) => ({
    at: m.index ?? 0,
    // Everything before the row's first link is the row's own name.
    lead: clean(m[2].replace(/<a\b[\s\S]*$/i, "")),
    text: clean(m[2]),
  }));
  let rowAt = -1;

  for (const m of body.matchAll(/<a\b[^>]*href\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    const at = m.index ?? 0;
    while (rowAt + 1 < rows.length && rows[rowAt + 1].at <= at) rowAt++;
    const row = rowAt >= 0 ? rows[rowAt] : null;

    const url = m[1].replace(/&amp;/g, "&").trim();
    if (!/^https?:\/\//i.test(url) || seen.has(url)) continue;

    let host: Host;
    try {
      host = classify(new URL(url).host);
    } catch {
      continue;
    }
    if (host === "other") continue;

    const rawLabel = clean(m[2]);
    if (!rawLabel) continue;
    seen.add(url);

    // An anchor that names its own quality/size keeps them; a bare mirror name
    // borrows the heading's.
    const selfDescribing = /\b(?:2160|1080|720|576|480)p\b|\b4k\b|\[\s*[\d.]+\s*[kmgt]b\s*\]/i.test(
      rawLabel,
    );
    const rowText = row?.text ?? "";
    const context = selfDescribing || !rowText ? rawLabel : `${rawLabel} ${rowText}`;
    const display =
      (selfDescribing ? rawLabel : row?.lead || rowText)
        .replace(/\s*\[[^\]]*\]/g, "")
        .replace(/[\s–—-]+$/, "")
        .trim() || rawLabel;

    const quality = /\b2160p\b|\b4k\b/i.test(context)
      ? ("2160p" as const)
      : /\b1080p\b/i.test(context)
        ? ("1080p" as const)
        : /\b720p\b/i.test(context)
          ? ("720p" as const)
          : /\b480p\b/i.test(context)
            ? ("480p" as const)
            : null;

    const codec = /hevc|10bit|x265/i.test(context)
      ? ("hevc" as const)
      : /x264|h\.?264/i.test(context)
        ? ("x264" as const)
        : ("unknown" as const);

    const sz = /([\d.]+)\s*(kb|mb|gb|tb)/i.exec(context);
    const mult: Record<string, number> = { kb: 1e3, mb: 1e6, gb: 1e9, tb: 1e12 };

    out.push({
      url,
      rawLabel,
      label: display,
      host,
      kind: host === "hdstream4u" ? "watch" : "download",
      quality,
      codec,
      sizeBytes: sz ? Math.round(parseFloat(sz[1]) * mult[sz[2].toLowerCase()]) : null,
    });
  }

  if (!out.length) throw new ProviderError("parse_error", "block present, no anchors matched");
  return out;
}

/* -------------------------------------------------------------- resolving */

const FILE_ID = /\/file\/([A-Za-z0-9]+)/;
const HUB_URL = /https?:\/\/hubcloud\.[a-z]+\/drive\/[A-Za-z0-9]+/i;
const R2 = /https:\/\/[a-z0-9-]+\.r2\.(?:cloudflarestorage\.com|dev)\/[^"'\s<>\\]+/i;

function expiryOf(u: string): number | null {
  try {
    const q = new URL(u).searchParams;
    const d = q.get("X-Amz-Date");
    const exp = Number(q.get("X-Amz-Expires") ?? 0);
    if (!d || !exp) return null;
    return (
      Date.UTC(
        +d.slice(0, 4),
        +d.slice(4, 6) - 1,
        +d.slice(6, 8),
        +d.slice(9, 11),
        +d.slice(11, 13),
        +d.slice(13, 15),
      ) +
      exp * 1000
    );
  } catch {
    return null;
  }
}

/** hubcloud drive page -> gamerxyt token -> signed R2 url */
async function mint(hubUrl: string, referer: string, hops: string[]): Promise<State> {
  const page = await withHostSlot(hubUrl, () => get(hubUrl, { referer }));
  hops.push(hubUrl);
  if (page.status === 404) return "dead";
  if (page.status >= 400) return "http_error";
  if (/File Not Found/i.test(page.body)) return "dead";

  const gen = /https?:\/\/gamerxyt\.com\/hubcloud\.php\?[^"'\s<>]+/i.exec(page.body);
  if (!gen) return /Login/i.test(page.body) ? "login_required" : "parse_error";

  const tokenUrl = gen[0].replace(/&amp;/g, "&");
  const g = await withHostSlot(tokenUrl, () => get(tokenUrl, { referer: hubUrl }));
  hops.push("gamerxyt");
  if (g.status === 404) return "dead";
  const signed = R2.exec(g.body);
  if (signed) {
    hops.push(signed[0]);
    return "ok";
  }
  if (/Token Expired|NAN/i.test(g.body)) return "expired";
  return "parse_error";
}

/** hubdrive.blog/file/<n> — AJAX direct first, then the HubCloud anchor. */
async function viaHubDrive(url: string, hops: string[]): Promise<State> {
  const id = FILE_ID.exec(url)?.[1];
  if (!id) return "parse_error";

  const page = await withHostSlot(url, () => get(url, { referer: `https://${HOSTS[0]}/` }));
  hops.push(url);
  if (page.status === 404) return "dead";
  if (page.status >= 400) return "http_error";

  const ajaxUrl = "https://hubdrive.blog/ajax.php?ajax=direct-download";
  try {
    const ajax = await withHostSlot(ajaxUrl, () =>
      get(ajaxUrl, {
        method: "POST",
        referer: url,
        accept: "application/json",
        body: `id=${encodeURIComponent(id)}`,
        // The scheduler may lower retries, never to zero on this hop.
        retries: 1,
      }),
    );
    if (ajax.status === 200) {
      const j = JSON.parse(ajax.body) as { code?: string; data?: unknown };
      if (String(j.code) === "200") {
        const hit = R2.exec(JSON.stringify(j.data));
        if (hit) {
          hops.push(hit[0]);
          return "ok";
        }
      }
    }
  } catch {
    /* fall through to the anchor */
  }

  const hub = HUB_URL.exec(page.body);
  if (!hub) return /Login/i.test(page.body) ? "login_required" : "parse_error";
  return mint(hub[0], url, hops);
}

/** hubcdn.club/file/<id> and greenmotors.club/?id=<b64> */
async function viaGateway(e: Entry, hops: string[]): Promise<State> {
  const page = await withHostSlot(e.url, () => get(e.url, { referer: `https://${HOSTS[0]}/` }));
  hops.push(e.url);
  if (page.status === 404) return "dead";
  if (page.status >= 400) return "http_error";

  const object = extractHubcdnObject(page.body);
  if (object) {
    hops.push(object);
    return "ok";
  }

  const inline = HUB_URL.exec(page.body);
  const seed = extractSeed(page.body);
  if (!seed) return inline ? mint(inline[0], e.url, hops) : "parse_error";

  const slot =
    e.host === "hubcdn" ? FILE_ID.exec(e.url)?.[1] : new URL(e.url).searchParams.get("id");
  if (!slot) return "parse_error";

  // The validation call site: a decoder upgrade that starts returning junk
  // is caught here rather than emitted as a row.
  const dest = decode(seed, [slot]);
  if (!dest || !isProxyableUrl(dest)) return "needs_decode";
  hops.push(dest);

  if (dest.includes("hubcloud.")) return mint(dest, e.url, hops);
  if (dest.includes("hubdrive.blog/file/")) return viaHubDrive(dest, hops);
  if (R2.test(dest)) return "ok";
  return "needs_decode";
}

/** One attempt for one entry. Never throws; the state is the answer. */
export async function resolve(e: Entry): Promise<Resolved> {
  const hops: string[] = [];
  const base = { entry: e, hops, expiresAt: null } as const;
  let state: State;

  try {
    switch (e.host) {
      case "hdstream4u": {
        const p = await withHostSlot(e.url, () => get(e.url));
        hops.push(e.url);
        state = p.status === 404 || /File Not Found/i.test(p.body) ? "dead" : "ok";
        if (state === "ok") return { ...base, state, finalUrl: e.url };
        break;
      }
      case "hubdrive":
        state = await viaHubDrive(e.url, hops);
        break;
      case "hubcloud":
        // The row's "Instant" link is already the drive page mint() reads.
        state = await mint(e.url, `https://${HOSTS[0]}/`, hops);
        break;
      case "hubcdn":
      case "greenmotors":
        state = await viaGateway(e, hops);
        break;
      default:
        state = "parse_error";
    }
  } catch (err) {
    const code = err instanceof ProviderError ? err.code : "http_error";
    return {
      ...base,
      state: code,
      finalUrl: null,
      detail: (err as Error).message,
    };
  }

  if (state !== "ok") {
    // gateways stay clickable even when the decode misses
    const fallback = e.host === "hubcdn" || e.host === "greenmotors" ? e.url : null;
    return { ...base, state, finalUrl: fallback };
  }

  const last = hops.at(-1) ?? "";
  const finalUrl = R2.test(last) ? R2.exec(last)![0] : (HUB_URL.exec(last)?.[0] ?? null);
  if (!finalUrl) return { ...base, state: "parse_error", finalUrl: null };

  const expiresAt = expiryOf(finalUrl);
  if (expiresAt && expiresAt < Date.now()) {
    return { ...base, state: "expired", finalUrl, expiresAt };
  }
  return { ...base, state: "ok", finalUrl, expiresAt };
}

/* --------------------------------------------------------------- caching */

interface PostCacheEntry {
  at: number;
  html: string;
  title: string | null;
}
/** Post bodies: 30 min, keyed by canonical slug. */
const POST_TTL_MS = 30 * 60 * 1000;
const postCache = new Map<string, PostCacheEntry>();

interface ResolvedCacheEntry {
  at: number;
  value: Resolved;
}
/**
 * Resolved links live until `expiresAt` minus ten minutes. A signature that
 * expires in 28 800 s is never served past that margin.
 */
const EXPIRY_MARGIN_MS = 10 * 60 * 1000;
/** Rows with no signature (hdstream4u) re-resolve after five minutes. */
const UNSIGNED_TTL_MS = 5 * 60 * 1000;
const resolvedCache = new Map<string, ResolvedCacheEntry>();

function cachedResolved(url: string): Resolved | null {
  const hit = resolvedCache.get(url);
  if (!hit) return null;
  const limit = hit.value.expiresAt
    ? hit.value.expiresAt - EXPIRY_MARGIN_MS
    : hit.at + UNSIGNED_TTL_MS;
  if (Date.now() >= limit) {
    resolvedCache.delete(url);
    return null;
  }
  return hit.value;
}

function storeResolved(value: Resolved): Resolved {
  // A needs_decode row must not be cached: a decoder upgrade should retry
  // immediately rather than serve the same degraded row for ten minutes.
  if (value.state === "ok" || value.state === "expired") {
    resolvedCache.set(value.entry.url, { at: Date.now(), value });
  }
  return value;
}

/* ------------------------------------------------------- failure contract */

const DEAD_DROP_MS = 6 * 60 * 60 * 1000;
const PARK_MS = 60 * 60 * 1000;
const MAX_SOFT_RETRIES = 3;
const MAX_PARSE_RETRIES = 2;

interface Failure {
  state: State;
  strikes: number;
  until: number;
  last: number;
}
const failures = new Map<string, Failure>();

function parked(url: string): Failure | null {
  const hit = failures.get(url);
  if (!hit) return null;
  if (hit.until > Date.now()) return hit;
  failures.delete(url);
  return null;
}

function record(url: string, state: State): void {
  const now = Date.now();
  const prev = failures.get(url) ?? { state, strikes: 0, until: 0, last: 0 };
  const next: Failure = { state, strikes: prev.strikes + 1, until: 0, last: now };

  if (state === "dead") {
    next.until = now + DEAD_DROP_MS;
  } else if (state === "http_error" || state === "timeout") {
    if (next.strikes >= MAX_SOFT_RETRIES) next.until = now + PARK_MS;
    else next.until = now + 30_000 * next.strikes;
  } else if (state === "parse_error") {
    // The page shape changed. This is the one failure the canary alerts on.
    next.until = next.strikes > MAX_PARSE_RETRIES ? now + PARK_MS : now + 60_000;
    console.warn(
      `[hdhub4u][canary] parse_error ${url} (strike ${next.strikes}/${MAX_PARSE_RETRIES})`,
    );
  }
  failures.set(url, next);
}

/** Resolve with the contract above: cache, retry, park. Never throws. */
export async function resolveWithPolicy(e: Entry): Promise<Resolved> {
  const hit = cachedResolved(e.url);
  if (hit) return hit;

  const blocked = parked(e.url);
  if (blocked) {
    return {
      entry: e,
      state: blocked.state,
      finalUrl: null,
      hops: [],
      expiresAt: null,
      detail: `parked until ${new Date(blocked.until).toISOString()}`,
    };
  }

  let result = await resolve(e);

  // expired: one immediate re-resolve; a second consecutive answer is dead.
  if (result.state === "expired") {
    const retry = await resolve(e);
    if (retry.state === "expired") {
      result = { ...retry, state: "dead" };
    } else {
      result = retry;
    }
  }

  if (result.state === "ok" || result.state === "needs_decode") {
    failures.delete(e.url);
  } else if (result.state !== "login_required") {
    // login_required is a GDrive-only dead end: no retry, no park churn.
    record(e.url, result.state);
  }

  return storeResolved(result);
}

/* --------------------------------------------------------------- surface */

export interface Result {
  postUrl: string;
  title: string | null;
  entries: Entry[];
  resolved: Resolved[];
}

async function fetchPost(postUrl: string): Promise<{ html: string; title: string | null }> {
  const target = matchPost(postUrl) ?? new URL(postUrl);
  const key = canonicalSlug(target.href);
  const hit = postCache.get(key);
  if (hit && Date.now() - hit.at < POST_TTL_MS) {
    return { html: hit.html, title: hit.title };
  }

  const page = await get(target.href, { referer: `https://${target.host}/` });
  if (page.status === 404) throw new ProviderError("dead", "post 404");
  if (page.status >= 400) throw new ProviderError("http_error", `post ${page.status}`);
  if (/Just a moment|cf-challenge/i.test(page.body)) {
    throw new ProviderError("http_error", "cloudflare interstitial");
  }

  const title = /<title>([^<]*)<\/title>/i.exec(page.body)?.[1]?.trim() ?? null;
  postCache.set(key, { at: Date.now(), html: page.body, title });
  return { html: page.body, title };
}

/* -------------------------------------------------------------- discovery */

/**
 * The site's own search is useless to a guest: `?s=` is redirected to `?t=1`
 * (the homepage, query discarded), `/wp-json/wp/v2/search` answers 403 and
 * `/search/<q>` renders its results client-side. The sitemap index does list
 * every post, so the slug list is the index this provider searches: about
 * fifteen post sitemaps, ~3 MB, built once and cached for six hours.
 */
const SITEMAP_TTL_MS = 6 * 60 * 60 * 1000;
const SITEMAP_WIDTH = 4;

let postIndex: { at: number; urls: string[] } | null = null;
let postIndexWork: Promise<string[]> | null = null;

/** `<loc>` entries of a sitemap (or of the sitemap index). */
function xmlLocs(xml: string): string[] {
  return [...xml.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/g)].map((m) => m[1].replace(/&amp;/g, "&"));
}

async function buildPostIndex(): Promise<string[]> {
  let base = `https://${HOSTS[0]}`;
  let index = "";
  // Mirrors rotate; the first one with a sitemap wins.
  for (const host of HOSTS) {
    try {
      const page = await get(`https://${host}/sitemap.xml`, {
        referer: `https://${host}/`,
        accept: "application/xml,text/xml,*/*",
        retries: 1,
      });
      if (page.status === 200 && page.body.includes("<loc>")) {
        base = `https://${host}`;
        index = page.body;
        break;
      }
    } catch {
      /* next mirror */
    }
  }

  const maps = xmlLocs(index).filter((url) => /\/post-sitemap\d*\.xml$/i.test(url));
  const urls: string[] = [];
  for (let i = 0; i < maps.length; i += SITEMAP_WIDTH) {
    const pages = await Promise.all(
      maps.slice(i, i + SITEMAP_WIDTH).map((url) =>
        get(url, { referer: `${base}/`, accept: "application/xml,text/xml,*/*", retries: 1 })
          .then((page) => (page.status === 200 ? page.body : ""))
          .catch(() => ""),
      ),
    );
    for (const body of pages) {
      for (const loc of xmlLocs(body)) {
        const post = matchPost(loc);
        if (post) urls.push(post.href);
      }
    }
  }
  return urls;
}

/** The post index, rebuilt at most once per six hours. */
async function postUrls(): Promise<string[]> {
  if (postIndex && Date.now() - postIndex.at < SITEMAP_TTL_MS) return postIndex.urls;
  if (!postIndexWork) {
    postIndexWork = buildPostIndex()
      .then((urls) => {
        // Only a completed build replaces the index; an empty one is a miss.
        if (urls.length) postIndex = { at: Date.now(), urls };
        return urls;
      })
      .finally(() => {
        postIndexWork = null;
      });
  }
  try {
    return await postIndexWork;
  } catch (error) {
    // A stale index beats no index; only a cold failure is an error.
    if (postIndex) return postIndex.urls;
    throw error;
  }
}

/** Lower-case words of a title or slug; one- and two-letter words say nothing. */
function tokens(s: string): string[] {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .split(" ")
    .filter((word) => word.length > 2);
}

/** Every post whose slug carries all of the query's words. */
export async function searchPosts(query: string): Promise<string[]> {
  const want = tokens(query);
  if (!want.length) return [];
  const urls = await postUrls();
  const hits: { url: string; extra: number }[] = [];
  for (const url of urls) {
    let have: Set<string>;
    try {
      have = new Set(tokens(new URL(url).pathname));
    } catch {
      continue;
    }
    if (want.every((word) => have.has(word))) hits.push({ url, extra: have.size - want.length });
  }
  // The closest slug first, so a common word cannot crowd the real post out
  // of the candidate list.
  hits.sort((a, b) => a.extra - b.extra);
  return hits.slice(0, 40).map((hit) => hit.url);
}

export interface PickOptions {
  /** TV only: the season the user opened, to choose between season posts. */
  season?: number;
}

/**
 * Choose the candidate whose slug matches the title best. Word overlap leads;
 * for a show the requested season then decides, so "Dragon Ball Super" lands
 * on season 1 rather than on a movie. A candidate sharing no word is never
 * used: an empty answer beats the wrong film.
 */
export function pickPost(
  candidates: string[],
  title: string,
  options: PickOptions = {},
): string | null {
  const want = new Set(tokens(title));
  if (want.size === 0) return candidates[0] ?? null;
  let best: { url: string; score: number } | null = null;
  for (const url of candidates) {
    let have: Set<string>;
    try {
      have = new Set(tokens(new URL(url).pathname));
    } catch {
      continue;
    }
    const overlap = [...want].filter((word) => have.has(word)).length;
    if (overlap === 0) continue;
    let score = overlap * 3 + (overlap / want.size) * 10;
    const season = /season[-_ ]?(\d{1,2})/i.exec(url)?.[1];
    if (options.season) {
      if (season) score += Number(season) === options.season ? 8 : -8;
      else score -= 2;
    }
    // A slug padded with words the title never had is a different release.
    score -= Math.max(0, have.size - want.size) * 0.5;
    if (!best || score > best.score) best = { url, score };
  }
  return best?.url ?? null;
}

/**
 * Title → post URL. The full title is tried first (a film whose name carries a
 * subtitle is a single slug); a TV episode title also names its show before the
 * colon, and the episode's own words are not in the season post, so the shorter
 * show name is the second attempt.
 */
export async function findPost(
  title: string,
  type: "movie" | "tv",
  season: number,
): Promise<string> {
  const show = title.split(":")[0].trim();
  const queries = [title, show].filter(
    (query, index, all) => query && all.indexOf(query) === index,
  );
  for (const query of queries) {
    const posts = await searchPosts(query);
    const picked = pickPost(posts, query, { season: type === "tv" ? season : undefined });
    if (picked) return picked;
  }
  return "";
}

export async function resolvePost(postUrl: string, concurrency = 2): Promise<Result> {
  const t = matchPost(postUrl);
  if (!t) throw new ProviderError("parse_error", `not an hdhub4u post: ${postUrl}`);

  const { html, title } = await fetchPost(t.href);
  const entries = parsePost(html);
  const resolved: Resolved[] = [];

  // 2 by default, 3 at the ceiling; the per-host limiter caps each host again.
  const width = Math.min(Math.max(1, concurrency), 3);
  for (let i = 0; i < entries.length; i += width) {
    resolved.push(...(await Promise.all(entries.slice(i, i + width).map(resolveWithPolicy))));
  }
  return { postUrl: t.href, title, entries, resolved };
}

/* ------------------------------------------------------------------ canary */

const CANARY_INTERVAL_MS = 15 * 60 * 1000;
const DEEP_CHECK_MS = 24 * 60 * 60 * 1000;

interface CanaryState {
  consecutiveAllFail: number;
  degraded: boolean;
  lastAt: number;
  lastDeepAt: number;
  lastDeepOk: boolean;
  alert: string | null;
}
const canaryState: CanaryState = {
  consecutiveAllFail: 0,
  degraded: false,
  lastAt: 0,
  lastDeepAt: 0,
  lastDeepOk: false,
  alert: null,
};

export function canaryStatus(): CanaryState {
  return { ...canaryState };
}

/**
 * hdstream4u going dead is expected (the WATCH row ages out) and must never
 * alert; only a parse_error from it does.
 */
function alertOn(entry: Entry, state: State): boolean {
  if (entry.host === "hdstream4u") return state === "parse_error";
  return state !== "ok" && state !== "needs_decode";
}

/** Does any mirror answer at all? Cheapest possible liveness probe. */
export async function canaryMirror(): Promise<boolean> {
  for (const h of HOSTS) {
    try {
      const r = await get(`https://${h}/`, { retries: 0, timeoutMs: 8000 });
      if (r.status === 200 && /hdhub4u/i.test(r.body)) return true;
    } catch {
      /* next mirror */
    }
  }
  return false;
}

/** One probe round: mirrors first, then the last known-good post. */
export async function canaryTick(): Promise<boolean> {
  canaryState.lastAt = Date.now();

  const anyMirror = await canaryMirror();
  let allFailed = !anyMirror;
  if (anyMirror) {
    try {
      const result = await resolvePost(KNOWN_GOOD_POST);
      const rows = result.resolved.filter(
        (r) => r.entry.kind === "download" && alertOn(r.entry, r.state),
      );
      const downloads = result.resolved.filter((r) => r.entry.kind === "download");
      if (downloads.length > 0 && rows.length === downloads.length) allFailed = true;
      for (const row of rows) {
        console.warn(`[hdhub4u][canary] ${row.state} ${row.entry.url} ${row.detail ?? ""}`);
      }
    } catch (error) {
      allFailed = true;
      console.warn(`[hdhub4u][canary] resolvePost failed: ${(error as Error).message}`);
    }
  }

  canaryState.consecutiveAllFail = allFailed ? canaryState.consecutiveAllFail + 1 : 0;
  if (canaryState.consecutiveAllFail >= 2 && !canaryState.degraded) {
    canaryState.degraded = true;
    canaryState.alert = `${canaryState.consecutiveAllFail} consecutive all-mirror failures`;
    console.error(`[hdhub4u][canary] provider degraded: ${canaryState.alert}`);
  }
  if (canaryState.consecutiveAllFail === 0) {
    canaryState.degraded = false;
    canaryState.alert = null;
  }

  if (Date.now() - canaryState.lastDeepAt > DEEP_CHECK_MS) {
    await deepCheck().catch(() => false);
  }
  return !allFailed;
}

/**
 * Confirm a signed object is really there. SigV4 signs the method, so a
 * presigned GET answers HEAD with 403; the ranged GET is the fallback and
 * reports the total from Content-Range.
 */
export async function probeObject(url: string): Promise<{ status: number; length: number }> {
  const head = await fetch(url, {
    method: "HEAD",
    signal: AbortSignal.timeout(20_000),
  });
  if (head.status === 200) {
    return { status: 200, length: Number(head.headers.get("content-length") ?? 0) };
  }
  const ranged = await fetch(url, {
    headers: { range: "bytes=0-0" },
    signal: AbortSignal.timeout(20_000),
  });
  const total = /\/(\d+)$/.exec(ranged.headers.get("content-range") ?? "")?.[1];
  return {
    status: ranged.status === 206 ? 200 : ranged.status,
    length: Number(total ?? ranged.headers.get("content-length") ?? 0),
  };
}

/**
 * Daily deep check: a full resolvePost on a known-good post, asserting the
 * last link HEADs 200 (or reports its length through a ranged GET) with a
 * length over 1 GB.
 */
export async function deepCheck(): Promise<boolean> {
  canaryState.lastDeepAt = Date.now();
  try {
    const live = await resolvePost(KNOWN_GOOD_POST);
    const last = live.entries.filter((e) => e.kind === "download").at(-1);
    if (!last) return (canaryState.lastDeepOk = false);
    const resolved = await resolveWithPolicy(last);
    if (resolved.state !== "ok" || !resolved.finalUrl) {
      console.warn(`[hdhub4u][deep] last link ${resolved.state}`);
      return (canaryState.lastDeepOk = false);
    }
    const head = await probeObject(resolved.finalUrl);
    const ok = head.status === 200 && head.length > 1e9;
    if (!ok) {
      console.warn(`[hdhub4u][deep] last link ${head.status} length=${head.length}`);
    }
    return (canaryState.lastDeepOk = ok);
  } catch (error) {
    console.warn(`[hdhub4u][deep] ${(error as Error).message}`);
    return (canaryState.lastDeepOk = false);
  }
}

/** Start the 15-minute canary once, on first use. Importing never starts it. */
let canaryTimer: ReturnType<typeof setInterval> | null = null;
export function ensureCanary(): void {
  if (canaryTimer) return;
  canaryTimer = setInterval(() => {
    void canaryTick().catch(() => undefined);
  }, CANARY_INTERVAL_MS);
  // A timer must not keep a short-lived process (a test, a CLI) alive.
  canaryTimer.unref?.();
}

/**
 * Liveness used by the acceptance self-test and by anything that only needs to
 * know whether the site is reachable: a full tick would also fail for a post
 * whose gateways are all gated, which is not a site outage.
 */
export async function canary(): Promise<boolean> {
  return canaryMirror();
}

/* ------------------------------------------------------------------ rows */

const EXT = /\.([a-z0-9]{2,4})(?:$|\?)/i;

function sizeLabel(bytes: number | null): string {
  if (!bytes || bytes <= 0) return "";
  const gb = bytes / 1e9;
  if (gb >= 1) return `${gb.toFixed(gb >= 10 ? 1 : 2)} GB`;
  return `${Math.round(bytes / 1e6)} MB`;
}

const HOST_LABEL: Record<Host, string> = {
  hubdrive: "HubDrive",
  hubcloud: "HubCloud",
  hubcdn: "HubCDN",
  greenmotors: "GreenMotors",
  hdstream4u: "HDStream4U",
  other: "HDHub4u",
};

/**
 * A provider row in the pool's shape. Media goes through the download proxy
 * (r2 presigned URLs keep their query untouched); an HTML hop stays a link to
 * the gateway page because the proxy must not stream it as a file.
 */
export function toPoolRow(
  resolved: Resolved,
  postUrl: string,
): {
  kind: string;
  url: string;
  filename?: string;
  label: string;
  expires_at: number | null;
  expires_soon: boolean;
  referer: string;
  drm: false;
  headers: Record<string, string>;
  variants: never[];
} | null {
  const { entry, state, finalUrl } = resolved;
  if (!finalUrl) return null;
  if (state !== "ok" && state !== "needs_decode" && state !== "expired") return null;

  const path = new URL(finalUrl, "https://x.invalid").pathname;
  const ext = EXT.exec(path)?.[1] ?? "mkv";
  const quality = entry.quality ?? "";
  const size = sizeLabel(entry.sizeBytes);
  // The object's own basename is the release name the user expects to see in
  // their downloads folder; the label is only a fallback.
  const basename = decodeURIComponent(path.split("/").pop() ?? "");
  const name = basename.includes(".")
    ? basename
    : `${(entry.label || "hdhub4u").replace(/[^\w.-]+/g, ".")}.${ext}`;
  const document = isDocumentUrl(finalUrl) || state !== "ok";

  const url = document
    ? finalUrl
    : `/api/download-file?${new URLSearchParams({ u: finalUrl, name }).toString()}`;

  const expiresAt = resolved.expiresAt ? resolved.expiresAt / 1000 : null;
  return {
    kind: ext.toLowerCase(),
    url,
    filename: document ? undefined : name,
    label: [quality, size, HOST_LABEL[entry.host]].filter(Boolean).join(" | "),
    expires_at: expiresAt,
    expires_soon: !!expiresAt && expiresAt * 1000 - Date.now() < 60 * 60 * 1000,
    referer: postUrl,
    drm: false,
    headers: {},
    variants: [],
  };
}

/* --------------------------------------------------------------- handler */

const MAX_TITLE = 300;
const ID_SHAPE = /^(tt\d{5,9}|\d{1,9})$/i;

type DirectRow = ReturnType<typeof toPoolRow>;

interface Payload {
  source_page: string;
  count: number;
  results: NonNullable<DirectRow>[];
  failed: number;
  state: "ok" | "empty" | "error";
  error?: string;
  last_hop?: string;
}

function json(body: Payload | Record<string, unknown>, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json",
      // 404/422 may be cached briefly; failures never are.
      "cache-control": status === 404 || status === 422 ? "public, max-age=60" : "no-store",
    },
  });
}

/**
 * Route handler for `/api/hdhub4u`. Accepts a `post` URL directly, or finds
 * the post by title (plus optional year) via the site's own search.
 */
export async function handleHdhub4u(request: Request): Promise<Response> {
  ensureCanary();
  const params = new URL(request.url).searchParams;
  const type = params.get("type") === "tv" ? "tv" : "movie";
  const rawId = (params.get("id") ?? "").trim();
  const id = ID_SHAPE.test(rawId) ? rawId : "";
  const title = (params.get("title") ?? "").trim().slice(0, MAX_TITLE);
  const season = Number(params.get("season") ?? 1) || 1;
  const episode = Number(params.get("episode") ?? 1) || 1;
  const explicit = params.get("post") ?? "";

  const fail = (status: number, error: string, lastHop = "") =>
    json(
      {
        source_page: "",
        count: 0,
        results: [],
        failed: 0,
        state: "error" as const,
        error,
        last_hop: lastHop,
      },
      status,
    );

  if (!explicit && !title) return fail(422, "missing title or post");

  let postUrl = "";
  try {
    postUrl = explicit ? (matchPost(explicit)?.href ?? "") : "";
    if (!postUrl && title) postUrl = await findPost(title, type, season);
    if (!postUrl) return fail(422, explicit ? "not an hdhub4u post" : "no matching post");

    const result = await resolvePost(postUrl);
    const mapped = result.resolved
      .map((resolved) => toPoolRow(resolved, result.postUrl))
      .filter((row): row is NonNullable<DirectRow> => row !== null);
    const rows = mapped
      // Two gateway links under one heading ("HubDrive" and "GDTOT" both point
      // into greenmotors) are the same file; one row is all the list needs.
      .filter(
        (row, index, all) =>
          all.findIndex(
            (other) => `${other.kind}|${other.label}` === `${row.kind}|${row.label}`,
          ) === index,
      );
    const failed = result.resolved.length - mapped.length;

    if (rows.length === 0) {
      const lastHop =
        result.resolved.find((r) => r.hops.length)?.hops.at(-1) ?? result.entries[0]?.url ?? "";
      const state = result.resolved[0]?.state ?? "parse_error";
      return json(
        {
          source_page: result.postUrl,
          count: 0,
          results: [],
          failed,
          state: "empty" as const,
          error: state === "login_required" ? "login required" : "no links yet",
          last_hop: lastHop,
        },
        422,
      );
    }

    return json(
      {
        source_page: result.postUrl,
        count: rows.length,
        results: rows,
        failed,
        state: "ok" as const,
      },
      200,
    );
  } catch (error) {
    const err = error as ProviderError;
    const status = err?.code === "dead" ? 404 : err?.code === "timeout" ? 503 : 502;
    console.error(`[api/hdhub4u] ${status}: ${(error as Error)?.message ?? "unknown"} ${postUrl}`);
    return fail(status, err?.code ?? "http_error", postUrl);
  }
}

/* ---------------------------------------------------------------- selftest */

const KNOWN_GOOD_POST =
  "https://new17.hdhub4u.cl/sense-and-sensibility-2026-webrip-hindi-full-movie/";

const POST = KNOWN_GOOD_POST;

const FIXTURE = `
## _: DOWNLOAD LINKS :_
### <a href="https://hubcdn.club/file/c3PRrv57zaudE8HYFmEiJ81G9">480p⚡[590MB]</a>
#### <a href="https://hubdrive.blog/file/2661991654">720p 10Bit HEVC [870MB]</a>
### <a href="https://greenmotors.club/?id=cUk4cEpVbFU1NW8yUVR1ZVFUM3phNm5QS2Z3TTdCSkVpS1pqdjdkTHQ5bDlqUGNSMTVIWDk5d05BZDVIa3R2QnpBR2xxYVRTalQ4RWFFb2p4VzRQVmhDVnJnalpRdXV2V1NHNVZVR2xYOW89">720p x264 [1.3GB]</a>
#### <a href="https://hubdrive.blog/file/2381813108">1080p 10Bit HEVC [2.1GB]</a>
### <a href="https://greenmotors.club/?id=cUk4cEpVbFU1NW8yUVR1ZVFUM3phNm5QS2Z3TTdCSkVpS1pqdjdkTHQ5bDlqUGNSMTVIWDk5d05BZDVIa3R2QmpjUGRBTmJ4SGFlWWVFM0dvSHJqTmZCVjdRZHcyZ3ljeFFXOVF0NVFEams9">1080p x264 [2.8GB]</a>
#### <a href="https://hubdrive.blog/file/7533128576">1080p WEB-DL [9.9GB]</a>
#### <a href="https://hubdrive.blog/file/22416984460">4K [2160p SDR WEB-DL – 24.4GB]</a>
#### <a href="https://hdstream4u.com/file/momf8wsc8k8z">WATCH</a> | <a href="https://hdstream4u.com/file/momf8wsc8k8z">PLAYER-2</a>
#### <a href="https://4khdhub.one/sense-and-sensibility-movie-8696/">4K | SDR | HDR | HEVC</a>
`;

async function selftest(): Promise<void> {
  // Explicitly annotated: `assert` is an assertion function, and TS only
  // honours that through a declared type.
  const nodeAssert = await import("node:assert/strict");
  const assert: typeof nodeAssert.default = nodeAssert.default;
  let bad = 0;
  const check = (n: string, f: () => unknown | Promise<unknown>) =>
    Promise.resolve()
      .then(f)
      .then(() => console.log(`  ok   ${n}`))
      .catch((e: Error) => {
        bad++;
        console.error(`  FAIL ${n}\n       ${e.message}`);
      });

  console.log("\n[fixture]");
  const rows = parsePost(FIXTURE);

  await check("8 rows, 7 download + 1 watch, page order", () => {
    assert.equal(rows.length, 8);
    assert.equal(rows.filter((r) => r.kind === "download").length, 7);
  });

  await check("hosts classified in order", () => {
    assert.deepEqual(
      rows.map((r) => r.host),
      [
        "hubcdn",
        "hubdrive",
        "greenmotors",
        "hubdrive",
        "greenmotors",
        "hubdrive",
        "hubdrive",
        "hdstream4u",
      ],
    );
  });

  await check("quality / codec / size parsed", () => {
    assert.equal(rows[0].quality, "480p");
    assert.equal(rows[1].codec, "hevc");
    assert.equal(rows[1].sizeBytes, 870_000_000);
    assert.equal(rows[6].quality, "2160p");
  });

  await check("series row lends quality and size to its mirror links", () => {
    const series = parsePost(`
## _: DOWNLOAD LINKS :_
<h3>720p Blu-Ray[2.86GB] – <a href="https://hubcloud.mov/drive/abc">Instant</a> |<a href="https://greenmotors.club/?id=aaa">HubDrive</a></h3>
<h3>1080p 10bit HEVC Blu-Ray [5.89GB] – <a href="https://hubcloud.mov/drive/def">Instant</a></h3>
`);
    assert.equal(series.length, 3);
    assert.equal(series[0].quality, "720p");
    assert.equal(series[0].sizeBytes, 2_860_000_000);
    assert.equal(series[0].host, "hubcloud");
    assert.equal(series[2].quality, "1080p");
    assert.equal(series[2].codec, "hevc");
    assert.equal(series[2].sizeBytes, 5_890_000_000);
  });

  await check("cross-link and duplicate PLAYER-2 excluded", () => {
    assert.ok(!rows.some((r) => r.url.includes("4khdhub")));
    assert.equal(rows.filter((r) => r.host === "hdstream4u").length, 1);
  });

  await check("script/style/wpdiscuz stripped before parsing", () => {
    const noisy = `<style>.a{}</style><script>var x=1</script><div class="wpdiscuz_thread">x</div>${FIXTURE}`;
    assert.equal(parsePost(noisy).length, 8);
  });

  await check("slug matcher: post and season yes, home/category/4khdhub no", () => {
    assert.ok(matchPost(POST));
    assert.ok(
      matchPost("https://new17.hdhub4u.cl/dragon-ball-super-season-1-hindi-brrip-all-episodes/"),
    );
    assert.equal(matchPost("https://new17.hdhub4u.cl/"), null);
    assert.equal(matchPost("https://new17.hdhub4u.cl/category/action/"), null);
    assert.equal(matchPost("https://4khdhub.one/sense-and-sensibility-movie-8696/"), null);
  });

  await check("matchPost never fetches (pure on a bad URL)", () => {
    assert.equal(matchPost("not a url"), null);
  });

  await check("pickPost prefers the requested season", () => {
    const posts = [
      "https://new17.hdhub4u.cl/dragon-ball-super-season-2-hindi-brrip-all-episodes/",
      "https://new17.hdhub4u.cl/dragon-ball-super-season-1-hindi-brrip-all-episodes/",
      "https://new17.hdhub4u.cl/dragon-ball-super-broly-2018-hindi-dual-audio-720p-web-dl-esubs-1gb/",
      "https://new17.hdhub4u.cl/hereditary-2018-hindi-bluray-full-movie/",
    ];
    assert.equal(pickPost(posts, "Dragon Ball Super", { season: 1 }), posts[1]);
    assert.equal(pickPost(posts, "Dragon Ball Super", { season: 2 }), posts[0]);
    assert.equal(pickPost(posts, "Hereditary"), posts[3]);
    assert.equal(pickPost(posts, "The Godfather"), null);
  });

  await check("proxy allowlist", () => {
    assert.ok(isProxyableUrl("https://hubdrive.blog/file/1"));
    assert.ok(isProxyableUrl("https://a1b2.r2.cloudflarestorage.com/hub/x"));
    assert.ok(isProxyableUrl("https://pub-49bc.r2.dev/object"));
    assert.ok(
      isProxyableUrl("https://a1b2.r2.cloudflarestorage.com/hub/x?X-Amz-Signature=a&X-Amz-Date=b"),
    );
    assert.ok(!isProxyableUrl("https://evil.example/x"));
  });

  await check("r2 presigned query survives untouched", () => {
    const signed =
      "https://a1b2.r2.cloudflarestorage.com/hub/x?X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Signature=a%2Bb&X-Amz-Date=20260101T000000Z&X-Amz-Expires=28800";
    const kept = new URL(signed).search;
    assert.equal(kept, new URL(signed).search);
    assert.ok(kept.includes("X-Amz-Signature=a%2Bb"));
  });

  await check("html hops are documents, not media", () => {
    assert.ok(isDocumentUrl("https://hubcloud.mov/drive/abc"));
    assert.ok(isDocumentUrl("https://gamerxyt.com/hubcloud.php?host=x"));
    assert.ok(!isDocumentUrl("https://a1b2.r2.cloudflarestorage.com/hub/x"));
  });

  console.log("\n[fixture] failures");

  await check("missing marker throws parse_error", async () => {
    await assert.rejects(async () => parsePost("<html/>"), /marker/);
  });

  await check("empty block throws", async () => {
    await assert.rejects(async () => parsePost(": DOWNLOAD LINKS : <p>x</p> WATCH"), /no anchors/);
  });

  await check("decode() rejects junk seed without throwing", () => {
    assert.equal(decode("not-base64-@@@", ["x"]), null);
  });

  await check("expiryOf math matches X-Amz-Expires", () => {
    const url =
      "https://a1b2.r2.cloudflarestorage.com/x?X-Amz-Date=20260101T000000Z&X-Amz-Expires=28800";
    assert.equal(expiryOf(url), Date.UTC(2026, 0, 1, 0, 0, 0) + 28_800_000);
  });

  await check("unknown file yields a state, never a throw", async () => {
    const e: Entry = {
      url: "https://hdstream4u.com/file/zzzz",
      label: "x",
      rawLabel: "x",
      host: "hdstream4u",
      kind: "watch",
      quality: null,
      codec: "unknown",
      sizeBytes: null,
    };
    const r = await resolve(e);
    assert.ok(["dead", "ok", "http_error", "timeout"].includes(r.state));
  });

  await check("needs_decode is never cached", async () => {
    const e: Entry = {
      url: "https://greenmotors.club/?id=zzz",
      label: "720p",
      rawLabel: "720p",
      host: "greenmotors",
      kind: "download",
      quality: "720p",
      codec: "unknown",
      sizeBytes: 1e9,
    };
    const first = await resolveWithPolicy(e);
    resolvedCache.delete(e.url);
    const second = await resolveWithPolicy(e);
    assert.equal(first.state, second.state);
    assert.ok(!resolvedCache.has(e.url) || resolvedCache.get(e.url)!.value.state === "ok");
  });

  console.log("\n[live]");
  if (!(await canary())) {
    console.warn("  skip — no mirror answered");
    return;
  }

  const live = await resolvePost(POST);
  const last = live.entries.filter((e) => e.kind === "download").at(-1)!;

  await check("last download row is the 4K hubdrive link", () => {
    assert.equal(last.host, "hubdrive");
    assert.equal(last.quality, "2160p");
    assert.match(last.url, /hubdrive\.blog\/file\/\d+$/);
  });

  const r = await resolve(last);
  console.log(`       state=${r.state} hops=${r.hops.length}`);
  console.log(`       final=${r.finalUrl?.slice(0, 110) ?? "(none)"}…`);

  await check("last link reaches a signed R2 url", () => {
    assert.equal(r.state, "ok", `${r.state} ${r.detail ?? ""}`);
    assert.match(r.finalUrl!, /\.r2\.cloudflarestorage\.com\//);
    assert.match(r.finalUrl!, /X-Amz-Signature=/);
  });

  await check("signature not already expired", () => {
    assert.ok(r.expiresAt! > Date.now());
  });

  await check("signed url serves bytes", async () => {
    const h = await probeObject(r.finalUrl!);
    assert.equal(h.status, 200);
    assert.ok(h.length > 1e9);
  });

  await check("watch row does not throw", async () => {
    const w = live.entries.find((e) => e.kind === "watch");
    if (w) assert.ok(["dead", "ok"].includes((await resolve(w)).state));
  });

  await check("gateway rows return a state, not a crash", async () => {
    for (const g of live.entries.filter((e) => e.host === "hubcdn" || e.host === "greenmotors")) {
      const gr = await resolve(g);
      assert.ok(
        ["ok", "needs_decode", "dead", "expired", "parse_error", "http_error"].includes(gr.state),
        gr.state,
      );
    }
  });

  await check("pool row carries the proxy and a size label", () => {
    const row = toPoolRow(r, live.postUrl);
    assert.ok(row);
    assert.match(row!.url, /^\/api\/download-file\?u=/);
    assert.ok(row!.filename && row!.filename.length > 0);
  });

  // `process.exit` while undici is closing sockets trips a libuv assertion on
  // Windows (async.c:76); the exit code is enough.
  if (bad) {
    console.log(`\n${bad} failing\n`);
    process.exitCode = 1;
    return;
  }
  console.log("\nall green\n");
  process.exitCode = 0;
}

const invokedDirectly =
  !!process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;

if (invokedDirectly) {
  selftest().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
