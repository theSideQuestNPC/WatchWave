// Server-side critics-score connector for the details page.
//
// The browser only ever sends a TMDB id. This route resolves the IMDb id through
// TMDB, then asks OMDb for its Rotten Tomatoes entry. Both provider keys stay in
// the server env (TMDB_API_KEY / OMDB_API_KEY) — never in the client bundle —
// and each title's answer is cached for a day so OMDb's free daily quota is
// spent on first views only.
import { createFileRoute } from "@tanstack/react-router";
import { cachedPublicJson } from "@/lib/serverCache";

const TMDB_ORIGIN = "https://api.themoviedb.org/3";
const OMDB_ORIGIN = "https://www.omdbapi.com/";
const DAY_MS = 24 * 60 * 60 * 1000;
const TMDB_ID = /^[1-9]\d{0,8}$/;
const IMDB_ID = /^tt\d{5,10}$/;

type TitleType = "movie" | "tv";
type Json = Record<string, unknown>;

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });
}

function asRecord(value: unknown): Json | null {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Json) : null;
}

async function fetchJson(target: URL): Promise<unknown> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    const response = await fetch(target.toString(), {
      headers: { accept: "application/json" },
      signal: controller.signal,
    });
    if (!response.ok) throw new Error(`upstream request failed (${response.status})`);
    return await response.json();
  } finally {
    clearTimeout(timeout);
  }
}

/** TMDB's external ids endpoint is the only trustworthy source for the IMDb id. */
async function imdbIdFor(type: TitleType, id: number, tmdbKey: string) {
  const target = new URL(`${TMDB_ORIGIN}/${type}/${id}/external_ids`);
  target.searchParams.set("api_key", tmdbKey);
  const payload = asRecord(await fetchJson(target));
  const imdbId = typeof payload?.imdb_id === "string" ? payload.imdb_id.trim() : "";
  return IMDB_ID.test(imdbId) ? imdbId : null;
}

async function criticsScore(imdbId: string, omdbKey: string): Promise<number | null> {
  const target = new URL(OMDB_ORIGIN);
  target.searchParams.set("i", imdbId);
  target.searchParams.set("apikey", omdbKey);
  const payload = asRecord(await fetchJson(target)) ?? {};

  if (payload.Response === "False") {
    const message = typeof payload.Error === "string" ? payload.Error : "";
    // A bad key or an exhausted quota is not "this title has no score" — throw so
    // the daily cache never pins that failure for every later visitor.
    if (/limit|key|too many|invalid/i.test(message)) throw new Error(message);
    return null;
  }

  const ratings = Array.isArray(payload.Ratings) ? payload.Ratings : [];
  const tomato = ratings
    .map(asRecord)
    .find((entry) => entry !== null && entry.Source === "Rotten Tomatoes");
  const value = typeof tomato?.Value === "string" ? tomato.Value.trim() : "";
  const match = /^(\d{1,3})%$/.exec(value);
  if (!match) return null;
  const score = Number(match[1]);
  return score >= 0 && score <= 100 ? score : null;
}

async function getRatings(request: Request) {
  const params = new URL(request.url).searchParams;
  const type = params.get("type");
  const id = params.get("id") ?? "";
  if ((type !== "movie" && type !== "tv") || !TMDB_ID.test(id)) {
    return json({ error: "A movie or TV id is required." }, 400);
  }

  const tmdbKey = typeof process !== "undefined" ? process.env.TMDB_API_KEY : undefined;
  const omdbKey = typeof process !== "undefined" ? process.env.OMDB_API_KEY : undefined;
  // Unconfigured is the same as "no score": the details page simply omits it.
  if (!tmdbKey || !omdbKey) return json({ score: null });

  try {
    return await cachedPublicJson(
      `critics:${type}:${id}`,
      async () => {
        const imdbId = await imdbIdFor(type as TitleType, Number(id), tmdbKey);
        if (!imdbId) return json({ score: null });
        return json({ score: await criticsScore(imdbId, omdbKey) });
      },
      DAY_MS,
    );
  } catch (error) {
    console.error("[ww] Rotten Tomatoes lookup failed", error);
    return json({ score: null });
  }
}

export const Route = createFileRoute("/api/public/ratings")({
  server: {
    handlers: {
      GET: ({ request }) => getRatings(request),
    },
  },
});
