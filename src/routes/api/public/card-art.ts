import { createFileRoute } from "@tanstack/react-router";
import { cachedPublicJson } from "@/lib/serverCache";
import type { CardArt } from "@/lib/cardArtBatch";

const TMDB_ORIGIN = "https://api.themoviedb.org/3";
const CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const MAX_BATCH_SIZE = 24;
const TMDB_ID = /^[1-9]\d{0,8}$/;

type RequestedTitle = { type: "movie" | "tv"; id: number; key: string };

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });
}

function parseIds(raw: string | null): RequestedTitle[] | null {
  if (!raw) return null;
  const requested: RequestedTitle[] = [];
  const seen = new Set<string>();
  for (const value of raw.split(",")) {
    const match = /^(movie|tv):([1-9]\d{0,8})$/.exec(value);
    if (!match || !TMDB_ID.test(match[2])) return null;
    const key = `${match[1]}:${match[2]}`;
    if (seen.has(key)) continue;
    seen.add(key);
    requested.push({
      type: match[1] as "movie" | "tv",
      id: Number(match[2]),
      key,
    });
  }
  return requested.length > 0 && requested.length <= MAX_BATCH_SIZE ? requested : null;
}

function cleanImages(payload: unknown): CardArt {
  const data = payload && typeof payload === "object" ? (payload as Record<string, unknown>) : {};
  const logos = Array.isArray(data.logos)
    ? data.logos.flatMap((value) => {
        if (!value || typeof value !== "object") return [];
        const image = value as Record<string, unknown>;
        if (typeof image.file_path !== "string" || !image.file_path.startsWith("/")) return [];
        return [
          {
            file_path: image.file_path,
            ...(typeof image.width === "number" ? { width: image.width } : {}),
            ...(typeof image.height === "number" ? { height: image.height } : {}),
            ...(typeof image.iso_639_1 === "string" || image.iso_639_1 === null
              ? { iso_639_1: image.iso_639_1 }
              : {}),
            ...(typeof image.vote_average === "number" ? { vote_average: image.vote_average } : {}),
            ...(typeof image.vote_count === "number" ? { vote_count: image.vote_count } : {}),
          },
        ];
      })
    : [];
  const backdrops = Array.isArray(data.backdrops)
    ? data.backdrops.flatMap((value) => {
        if (!value || typeof value !== "object") return [];
        const image = value as Record<string, unknown>;
        if (typeof image.file_path !== "string" || !image.file_path.startsWith("/")) return [];
        return [
          {
            file_path: image.file_path,
            ...(typeof image.iso_639_1 === "string" || image.iso_639_1 === null
              ? { iso_639_1: image.iso_639_1 }
              : {}),
          },
        ];
      })
    : [];
  return {
    logos,
    backdrops,
  };
}

async function fetchImages(title: RequestedTitle, apiKey: string): Promise<CardArt> {
  const target = new URL(`${TMDB_ORIGIN}/${title.type}/${title.id}/images`);
  target.searchParams.set("api_key", apiKey);
  target.searchParams.set("include_image_language", "en,null");
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    const response = await fetch(target, {
      headers: { accept: "application/json" },
      signal: controller.signal,
    });
    if (!response.ok) throw new Error(`TMDB card art request failed (${response.status})`);
    return cleanImages(await response.json());
  } finally {
    clearTimeout(timeout);
  }
}

async function getCardArt(request: Request) {
  const titles = parseIds(new URL(request.url).searchParams.get("ids"));
  if (!titles)
    return json({ error: "A batch of up to 24 valid movie or TV ids is required." }, 400);

  const apiKey = typeof process !== "undefined" ? process.env.TMDB_API_KEY : undefined;
  if (!apiKey) return json({ error: "TMDB proxy is not configured." }, 500);

  const cacheKey = `card-art:${titles
    .map(({ key }) => key)
    .sort()
    .join(",")}`;
  try {
    return await cachedPublicJson(
      cacheKey,
      async () => {
        const results: CardArt[] = new Array(titles.length);
        let nextIndex = 0;
        const workers = Array.from({ length: Math.min(6, titles.length) }, async () => {
          while (nextIndex < titles.length) {
            const index = nextIndex++;
            const title = titles[index];
            const response = await cachedPublicJson(
              `card-art-title:${title.key}`,
              async () =>
                new Response(JSON.stringify(await fetchImages(title, apiKey)), {
                  headers: { "content-type": "application/json" },
                }),
              CACHE_TTL_MS,
            );
            if (!response.ok) throw new Error(`Cached TMDB card art failed (${response.status})`);
            results[index] = (await response.json()) as CardArt;
          }
        });
        await Promise.all(workers);
        const body = Object.fromEntries(titles.map((title, index) => [title.key, results[index]]));
        return new Response(JSON.stringify(body), {
          headers: { "content-type": "application/json" },
        });
      },
      CACHE_TTL_MS,
    );
  } catch (error) {
    console.error("[ww] Batched TMDB card art request failed", error);
    return json({ error: "TMDB card artwork is temporarily unavailable." }, 502);
  }
}

export const Route = createFileRoute("/api/public/card-art")({
  server: {
    handlers: {
      GET: ({ request }) => getCardArt(request),
    },
  },
});
