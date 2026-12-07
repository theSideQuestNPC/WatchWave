// =============================================================
// /api/animeflix — animeflix.my resolver bridge (Hostess chain).
//
// Query params (all others are ignored):
//   type            — "movie", "tv" or "anime" (tv/anime behave the same)
//   id              — media id, only used as part of the cache key
//   title           — required: the site is searched by name. Punctuation and
//                     non-Latin script are kept; a glued-on ":1"/"- S01E01"
//                     marker is dropped because season/episode are separate.
//   season, episode — episode only; no episode means "list the best quality"
//
// 200 → { source_page, count, results[], failed, state, cached }
//       state: "empty" with results: [] when the title has no files yet.
// 422 → { error: "invalid request", issues[] } missing title or bad numbers.
// 502 → { source_page, error, state: "error" } the source itself failed.
// =============================================================

import { createFileRoute } from "@tanstack/react-router";
import { resolveAnimeflix, type AnimeflixMediaType } from "@/lib/animeflix";
import {
  crashResponse,
  issueResponse,
  parseDirectQuery,
  resolvedResponse,
} from "@/lib/directQuery";

async function handle(request: Request) {
  const parsed = parseDirectQuery(request, {
    types: ["movie", "tv", "anime"],
    fallbackType: "anime",
    requireTitle: true,
  });
  if (!parsed.ok) return issueResponse("animeflix", parsed.issue);

  const { type, id, season, episode, title } = parsed.query;
  try {
    const result = await resolveAnimeflix({
      type: type as AnimeflixMediaType,
      id,
      title,
      season,
      episode,
    });
    return resolvedResponse("animeflix", result);
  } catch (error) {
    return crashResponse("animeflix", error);
  }
}

export const Route = createFileRoute("/api/animeflix")({
  server: {
    handlers: {
      GET: async ({ request }) => handle(request),
    },
  },
});
