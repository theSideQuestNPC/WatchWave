import { createFileRoute } from "@tanstack/react-router";
import { cachedPublicJson } from "@/lib/serverCache";

const INTRODB_ORIGIN = "https://api.introdb.app";
const IMDB_ID_PATTERN = /^tt\d{7,8}$/;
const CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const UPSTREAM_TIMEOUT_MS = 6000;
const RETRY_DELAY_MS = 200;

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });
}

async function fetchIntroDb(target: URL): Promise<Response> {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);
    try {
      const response = await fetch(target, {
        headers: { accept: "application/json" },
        signal: controller.signal,
      });
      if (response.status < 500 || attempt === 1) return response;
      await response.body?.cancel();
    } catch (error) {
      if (attempt === 1) throw error;
    } finally {
      clearTimeout(timeout);
    }
    await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS));
  }
  throw new Error("IntroDB request exhausted its retry.");
}

async function getSegments(request: Request) {
  const params = new URL(request.url).searchParams;
  const imdbId = params.get("imdb_id") || "";
  const mediaType = params.get("media_type");

  if (!IMDB_ID_PATTERN.test(imdbId)) return json({ error: "Invalid IMDb id." }, 400);

  const target = new URL(mediaType === "movie" ? "/outro" : "/segments", INTRODB_ORIGIN);
  target.searchParams.set("imdb_id", imdbId);

  if (mediaType === "movie") {
    if (params.has("season") || params.has("episode")) {
      return json({ error: "Movie lookups do not accept episode numbers." }, 400);
    }
  } else if (mediaType === "tv" || mediaType === "anime") {
    const season = Number(params.get("season"));
    const episode = Number(params.get("episode"));
    if (!Number.isInteger(season) || season < 1 || !Number.isInteger(episode) || episode < 1) {
      return json({ error: "A valid season and episode are required." }, 400);
    }
    target.searchParams.set("season", String(season));
    target.searchParams.set("episode", String(episode));
  } else {
    return json({ error: "Unsupported media type." }, 400);
  }

  const cacheKey = target.toString();
  try {
    return await cachedPublicJson(
      cacheKey,
      async () => {
        const upstream = await fetchIntroDb(target);

        if (upstream.status === 404) {
          return new Response(JSON.stringify({ outro: null, start_sec: null }), {
            status: 200,
            headers: { "content-type": "application/json" },
          });
        }
        return new Response(await upstream.text(), {
          status: upstream.status,
          headers: { "content-type": upstream.headers.get("content-type") || "application/json" },
        });
      },
      CACHE_TTL_MS,
    );
  } catch (error) {
    console.error("[ww] IntroDB request failed", error);
    return json({ error: "IntroDB is temporarily unavailable." }, 502);
  }
}

export const Route = createFileRoute("/api/public/introdb")({
  server: {
    handlers: {
      GET: ({ request }) => getSegments(request),
    },
  },
});
