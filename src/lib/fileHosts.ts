// =============================================================
// fileHosts.ts — the one allowlist for /api/download-file.
//
// Every resolver hands its finals to the streaming proxy, and each upstream
// host only serves a request that carries the right `Referer`. That pairing
// used to live inside the route, which meant a host added by a scraper was
// silently unreachable (the route answered 400 and the row died on click).
// Keeping the rules here means the resolvers and the proxy cannot disagree
// about which hosts exist or which referer each one wants.
//
// Hosts are matched on the URL the *proxy* will request (after redirects),
// never on a caller-supplied string, and only over https.
//
// Nothing here pins a hubcloud TLD. It moved .xyz -> .one -> .dad -> .mov in
// months, so the hub is matched by name and path shape only; the same holds
// for its generator siblings and the fsl/gpdl redirectors.
// =============================================================

const VIDVAULT_REFERER = "https://vidvault.to/";
const KHDHUB_REFERER = "https://4khdhub.one/";
const HDHUB4U_REFERER = "https://new1.hdhub4u.limo/";
const ANIMEFLIX_REFERER = "https://driveseed.org/";

const VIDEO_EXT = /\.(mkv|mp4|m4v|webm|avi)$/i;
const PIXELDRAIN_PATH = /^\/api\/file\/[A-Za-z0-9_-]+(\/|$)|^\/u\/[A-Za-z0-9_-]+(\/|$)/i;
/** The hub's own share path: /hub/<hex>. Host and TLD agnostic. */
const HUB_PATH = /^\/hub\/(?:[0-9a-f]{6,})(?:[/?#]|$)/i;

interface HostRule {
  /** Hostname test. Written per label so a rotating TLD cannot break it. */
  host: (hostname: string) => boolean;
  /** Optional path constraint; omitted means "any path on this host". */
  path?: RegExp;
  referer: string;
}

/** True when `hostname` carries `label` as one of its dot-separated labels. */
function hasLabel(hostname: string, label: string): boolean {
  return hostname === label || hostname.startsWith(`${label}.`) || hostname.includes(`.${label}.`);
}

const RULES: HostRule[] = [
  // vidvault.to proxies its objects through a Cloudflare Worker at /d/<token>.
  {
    host: (hostname) => hostname.endsWith(".workers.dev"),
    path: /^\/d\/[A-Za-z0-9_-]{20,}\.(mkv|mp4)$/i,
    referer: VIDVAULT_REFERER,
  },
  // vidvault.to's HLS master and media segments live on vercetti.org.
  { host: (hostname) => hasLabel(hostname, "vercetti"), referer: VIDVAULT_REFERER },

  // 4khdhub finals: signed R2 objects, Google's video CDN, pixeldrain, and the
  // hubcloud/gpdl/fsl redirectors used while the chain is being resolved.
  // R2 comes first: the SigV4 query string is passed through untouched.
  { host: (hostname) => hostname.endsWith("r2.cloudflarestorage.com"), referer: KHDHUB_REFERER },
  {
    host: (hostname) => hostname === "video-downloads.googleusercontent.com",
    referer: KHDHUB_REFERER,
  },
  {
    host: (hostname) => /(^|\.)pixeldrain\.(dev|com)$/i.test(hostname),
    path: PIXELDRAIN_PATH,
    referer: KHDHUB_REFERER,
  },
  { host: (hostname) => hasLabel(hostname, "hubcloud"), referer: KHDHUB_REFERER },
  { host: (hostname) => hasLabel(hostname, "gpdl"), referer: KHDHUB_REFERER },
  { host: (hostname) => hasLabel(hostname, "fsl"), referer: KHDHUB_REFERER },
  { host: (hostname) => hasLabel(hostname, "hdstream4u"), referer: KHDHUB_REFERER },
  { host: (hostname) => hasLabel(hostname, "pixel"), referer: KHDHUB_REFERER },

  // HDHub4u's own mirrors hand out workers.dev objects under other paths.
  {
    host: (hostname) => hostname.endsWith(".workers.dev"),
    path: VIDEO_EXT,
    referer: HDHUB4U_REFERER,
  },
  { host: (hostname) => hasLabel(hostname, "zipdisk"), referer: HDHUB4U_REFERER },
  { host: (hostname) => /(^|\.)fuckingfast\.(net|co)$/i.test(hostname), referer: HDHUB4U_REFERER },

  // animeflix.my hands out driveseed.org object URLs on public R2 buckets.
  { host: (hostname) => hostname.endsWith(".r2.dev"), referer: ANIMEFLIX_REFERER },

  // Catch-all for the hub's share path on any host: the site rotates both the
  // hub name and its TLD, so /hub/<hex> is the only stable part.
  { host: () => true, path: HUB_PATH, referer: KHDHUB_REFERER },
];

/**
 * The referer this destination needs, or null when the proxy must not fetch it.
 * `https` only: the route never speaks plain http or a non-web scheme.
 */
export function refererForUrl(target: URL): string | null {
  if (target.protocol !== "https:") return null;
  const host = target.hostname.toLowerCase();
  const path = target.pathname || "/";
  for (const rule of RULES) {
    if (!rule.host(host)) continue;
    if (rule.path && !rule.path.test(path)) continue;
    return rule.referer;
  }
  return null;
}

/** True when /api/download-file can serve this URL. */
export function isProxyableUrl(raw: string): boolean {
  try {
    return refererForUrl(new URL(raw)) !== null;
  } catch {
    return false;
  }
}

/** https to a named public host: no IP literals, localhost or internal names. */
export function isPublicHttps(url: URL): boolean {
  const host = url.hostname.toLowerCase().replace(/\.$/, "");
  return (
    url.protocol === "https:" &&
    host.includes(".") &&
    !host.startsWith("[") &&
    !/^[\d.]+$/.test(host) &&
    !/\.(local|localhost|internal|home\.arpa)$/.test(host)
  );
}

/** For URLs named inside an upstream playlist: every redirect hop is re-checked. */
export async function fetchPublic(start: URL, init: RequestInit): Promise<Response | null> {
  let current = start;
  for (let hop = 0; hop <= 3; hop++) {
    if (!isPublicHttps(current)) return null;
    const res = await fetch(current.toString(), { ...init, redirect: "manual" });
    const location = res.status >= 300 && res.status < 400 ? res.headers.get("location") : null;
    if (!location) return res;
    await res.body?.cancel();
    current = new URL(location, current);
  }
  return null;
}
