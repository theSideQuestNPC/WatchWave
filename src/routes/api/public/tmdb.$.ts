// Server-side TMDB proxy. Keeps the TMDB API key on the server so it isn't
// shipped in the client bundle. Client code hits `/api/public/tmdb/<tmdb-path>`
// and the proxy injects `api_key` from the server env before forwarding.
import { createFileRoute } from "@tanstack/react-router";
import { cachedPublicJson } from "@/lib/serverCache";
import { areAllowedTmdbParams, isAllowedTmdbPath } from "@/lib/tmdbProxyPolicy";

const TMDB_ORIGIN = "https://api.themoviedb.org/3";

/** Provider catalogs change slowly; long server-side cache keeps call volume down. */
const PROVIDER_ROW_TTL_MS = 3 * 60 * 60 * 1000;

const getApiKey = () => (typeof process !== "undefined" ? process.env.TMDB_API_KEY : undefined);

function getSplat(params: unknown): string {
  if (!params || typeof params !== "object" || !("_splat" in params)) return "";
  return typeof params._splat === "string" ? params._splat : "";
}

async function proxy(request: Request, splat: string) {
  const key = getApiKey();
  if (!key) {
    return new Response(JSON.stringify({ error: "TMDB proxy is not configured." }), {
      status: 500,
      headers: { "content-type": "application/json" },
    });
  }

  const path = "/" + (splat || "").replace(/^\/+/, "");
  const incoming = new URL(request.url);
  if (!isAllowedTmdbPath(path) || !areAllowedTmdbParams(incoming.searchParams)) {
    return new Response(JSON.stringify({ error: "TMDB request is not allowed." }), {
      status: 400,
      headers: { "content-type": "application/json", "cache-control": "no-store" },
    });
  }

  const target = new URL(`${TMDB_ORIGIN}${path}`);

  incoming.searchParams.forEach((value, key) => {
    target.searchParams.set(key, value);
  });
  target.searchParams.set("api_key", key);

  // The API key is deliberately excluded from the cache key. It is identical
  // for every public request and must never be exposed in a cache URL.
  const cacheParams = new URLSearchParams(target.searchParams);
  cacheParams.delete("api_key");
  const cacheKey = `${path}?${cacheParams.toString()}`;

  // Provider catalog rows (discover + watch filters) move slowly, so they're
  // cached for hours instead of the default minute. A homepage with eight
  // studio rows then costs a handful of TMDB calls per few hours.
  const isProviderRow =
    /^\/discover\/(movie|tv)$/.test(path) &&
    target.searchParams.has("with_watch_providers") &&
    target.searchParams.has("watch_region");
  const ttlMs = isProviderRow ? PROVIDER_ROW_TTL_MS : undefined;

  try {
    return await cachedPublicJson(
      cacheKey,
      async () => {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 8000);
        let upstream: Response;
        try {
          upstream = await fetch(target.toString(), {
            method: "GET",
            headers: { accept: "application/json" },
            signal: controller.signal,
          });
        } finally {
          clearTimeout(timeout);
        }
        return new Response(await upstream.text(), {
          status: upstream.status,
          headers: { "content-type": upstream.headers.get("content-type") || "application/json" },
        });
      },
      ttlMs,
    );
  } catch (error) {
    console.error("[ww] TMDB upstream request failed", error);
    return new Response(JSON.stringify({ error: "TMDB is temporarily unavailable." }), {
      status: 502,
      headers: {
        "content-type": "application/json",
        "cache-control": "no-store",
      },
    });
  }
}

export const Route = createFileRoute("/api/public/tmdb/$")({
  server: {
    handlers: {
      GET: async ({ request, params }) => proxy(request, getSplat(params)),
    },
  },
});
