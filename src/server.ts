import "./lib/error-capture";

import { consumeLastCapturedError } from "./lib/error-capture";
import { renderErrorPage } from "./lib/error-page";
import { getSocialPreviewResponse, withTitlePreviewTags } from "./lib/socialPreview.server";
import { clientKey, consumeRateLimit } from "./lib/rateLimit";

type ServerEntry = {
  fetch: (request: Request, env: unknown, ctx: unknown) => Promise<Response> | Response;
};

let serverEntryPromise: Promise<ServerEntry> | undefined;

async function getServerEntry(): Promise<ServerEntry> {
  if (!serverEntryPromise) {
    serverEntryPromise = import("@tanstack/react-start/server-entry").then(
      (m) => (m as { default?: ServerEntry }).default ?? (m as unknown as ServerEntry),
    );
  }
  return serverEntryPromise;
}

function brandedErrorResponse(): Response {
  return new Response(renderErrorPage(), {
    status: 500,
    headers: { "content-type": "text/html; charset=utf-8", ...securityHeaders() },
  });
}

/**
 * Strict-ish Content-Security-Policy tuned for our real deps:
 *  - Firebase / Google OAuth (apis.google.com, gstatic, recaptcha)
 *  - Supabase / Lovable Cloud (https/wss)
 *  - TMDB image CDN + arbitrary poster hosts (image.tmdb.org, https:)
 *  - Embed players — only configured providers and YouTube trailers are framed.
 *  - form-action 'self' blocks cross-site form submissions
 *  - object-src 'none' + base-uri 'self' close common injection gadgets
 *  - frame-ancestors 'none' prevents other sites embedding the app
 */
function securityHeaders(): Record<string, string> {
  const csp = [
    "default-src 'self'",
    "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://apis.google.com https://www.gstatic.com https://www.google.com https://www.googletagmanager.com https://va.vercel-scripts.com https://cdn.gpteng.co",
    "style-src 'self' 'unsafe-inline'",
    "font-src 'self' data:",
    "img-src 'self' data: blob: https:",
    "media-src 'self' blob: https:",
    "connect-src 'self' https: wss: ws:",
    "frame-src 'self' https://www.youtube.com https://www.youtube-nocookie.com https://www.google.com https://consent.google.com https://consent.youtube.com https://embed.st https://*.embed.st https://embed.vidrift.net https://embed.vidrift.in https://bingr.one https://vidbolt.pro https://peachify.pro https://embed.filmu.in https://player.videasy.net https://111movies.com https://vidcore.org https://www.vidking.net https://vidsrcme.su https://cinesrc.st https://vidsrc.in https://nflixmovies.app https://megaplay.buzz https://vidnest.fun https://anime.autoembed.cc https://zlive.st https://strmfree.st https://*.strmfree.st https://streamfree.top https://*.streamfree.top",
    "worker-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");
  return {
    "content-security-policy": csp,
    "x-content-type-options": "nosniff",
    "referrer-policy": "strict-origin-when-cross-origin",
    "x-frame-options": "DENY",
  };
}

/** Guard every API route, including newly added endpoints, by default. */
const GUARDED_API = /^\/api(?:\/|$)/;
/** Resolver calls are intentionally the tightest budget. */
const RESOLVER_LIMIT = { limit: 60, windowMs: 60_000 };
/** A download can be resumed; this only stops one caller opening hundreds. */
const DOWNLOAD_LIMIT = { limit: 120, windowMs: 60_000 };
/** Catalog browsing and artwork have separate budgets so one cannot starve the other. */
const PUBLIC_CATALOG_LIMIT = { limit: 600, windowMs: 60_000 };
const PUBLIC_ART_LIMIT = { limit: 600, windowMs: 60_000 };
/** Less frequently used public feeds retain the tighter budget. */
const PUBLIC_FEED_LIMIT = { limit: 120, windowMs: 60_000 };
const DESKTOP_USER_AGENT = /Electron\//i;

function jsonBlock(status: number, body: Record<string, unknown>, retryAfter?: number): Response {
  const headers: Record<string, string> = {
    "content-type": "application/json",
    "cache-control": "no-store",
  };
  if (retryAfter !== undefined) headers["retry-after"] = String(retryAfter);
  return new Response(JSON.stringify(body), { status, headers });
}

function publicReadRule(pathname: string): { bucket: string; limit: number; windowMs: number } {
  if (pathname.startsWith("/api/public/tmdb/")) {
    return { bucket: "tmdb", ...PUBLIC_CATALOG_LIMIT };
  }
  if (pathname === "/api/public/card-art" || pathname.startsWith("/api/public/card-art/")) {
    return { bucket: "card-art", ...PUBLIC_ART_LIMIT };
  }
  if (pathname === "/api/public/img" || pathname.startsWith("/api/public/img/")) {
    return { bucket: "image", ...PUBLIC_ART_LIMIT };
  }
  return { bucket: pathname.split("/")[3] || "public", ...PUBLIC_FEED_LIMIT };
}

/**
 * Same-origin guard plus per-caller budgets. Older browsers and in-app webviews
 * may omit fetch metadata, so safe public reads rely on the explicit Origin and
 * cross-site checks instead of requiring Sec-Fetch-Site.
 */
export function apiGuard(request: Request): Response | null {
  let url: URL;
  try {
    url = new URL(request.url);
  } catch {
    return null;
  }
  const match = GUARDED_API.exec(url.pathname);
  if (!match) return null;

  const pathname = url.pathname;
  const isPublicRead =
    pathname.startsWith("/api/public/") && (request.method === "GET" || request.method === "HEAD");
  const site = request.headers.get("sec-fetch-site");
  const isDesktop = DESKTOP_USER_AGENT.test(request.headers.get("user-agent") ?? "");
  const allowedSite = site === "same-origin" || site === "same-site" || site === "none";
  if ((site && !allowedSite) || (!site && !isDesktop && !isPublicRead)) {
    return jsonBlock(403, { error: "cross-site request blocked", state: "error" });
  }
  const origin = request.headers.get("origin");
  if (origin && origin !== url.origin) {
    return jsonBlock(403, { error: "cross-site request blocked", state: "error" });
  }

  const rules = isPublicRead
    ? publicReadRule(pathname)
    : pathname === "/api/download-file" || pathname.startsWith("/api/download-file/")
      ? { bucket: "download-file", ...DOWNLOAD_LIMIT }
      : { bucket: pathname.split("/")[2] || "api", ...RESOLVER_LIMIT };
  const caller = clientKey(request);
  // Without a trusted IP there is no per-visitor bucket to consume. Never merge
  // every such visitor into one shared quota; production still supplies the IP.
  if (isPublicRead && caller === "unknown") return null;

  const verdict = consumeRateLimit(
    `${rules.bucket}:${caller}`,
    rules.limit,
    rules.windowMs,
  );
  if (!verdict.ok) {
    return jsonBlock(429, { error: "too many requests", state: "error" }, verdict.retryAfter);
  }
  return null;
}

function isCatastrophicSsrErrorBody(body: string, responseStatus: number): boolean {
  let payload: unknown;
  try {
    payload = JSON.parse(body);
  } catch {
    return false;
  }

  if (!payload || Array.isArray(payload) || typeof payload !== "object") {
    return false;
  }

  const fields = payload as Record<string, unknown>;
  const expectedKeys = new Set(["message", "status", "unhandled"]);
  if (!Object.keys(fields).every((key) => expectedKeys.has(key))) {
    return false;
  }

  return (
    fields.unhandled === true &&
    fields.message === "HTTPError" &&
    (fields.status === undefined || fields.status === responseStatus)
  );
}

// h3 swallows in-handler throws into a normal 500 Response with body
// {"unhandled":true,"message":"HTTPError"} — try/catch alone never fires for those.
async function normalizeCatastrophicSsrResponse(response: Response): Promise<Response> {
  if (response.status < 500) return response;
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("application/json")) return response;

  const body = await response.clone().text();
  if (!isCatastrophicSsrErrorBody(body, response.status)) {
    return response;
  }

  console.error(consumeLastCapturedError() ?? new Error(`h3 swallowed SSR error: ${body}`));
  return brandedErrorResponse();
}

function withSecurityHeaders(response: Response): Response {
  // Only attach to HTML page responses so we don't clobber assets / API JSON
  // (they already carry their own content-type headers and CSP has no effect
  // on non-document responses anyway).
  const ct = response.headers.get("content-type") ?? "";
  if (!ct.includes("text/html")) return response;
  const headers = new Headers(response.headers);
  for (const [k, v] of Object.entries(securityHeaders())) {
    if (!headers.has(k)) headers.set(k, v);
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

// Hashed build output and static images never change once published, so let
// browsers/CDNs keep them for a year instead of re-downloading on repeat visits.
const IMMUTABLE_PATH = /^\/(assets|static)\/|\.(png|jpe?g|gif|ico|svg|webp|avif|woff2?)$/i;

function withCacheHeaders(request: Request, response: Response): Response {
  if (response.status !== 200) return response;
  let pathname: string;
  try {
    pathname = new URL(request.url).pathname;
  } catch {
    return response;
  }
  if (!IMMUTABLE_PATH.test(pathname)) return response;
  if (response.headers.has("cache-control")) return response;
  const headers = new Headers(response.headers);
  headers.set("cache-control", "public, max-age=31536000, immutable");
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

export default {
  async fetch(request: Request, env: unknown, ctx: unknown) {
    try {
      const blocked = apiGuard(request);
      if (blocked) return blocked;
      const socialPreview = await getSocialPreviewResponse(request);
      if (socialPreview) return withSecurityHeaders(socialPreview);
      const handler = await getServerEntry();
      const response = await handler.fetch(request, env, ctx);
      const normalized = await withTitlePreviewTags(
        request,
        await normalizeCatastrophicSsrResponse(response),
      );
      return withCacheHeaders(request, withSecurityHeaders(normalized));
    } catch (error) {
      console.error(error);
      return brandedErrorResponse();
    }
  },
};
