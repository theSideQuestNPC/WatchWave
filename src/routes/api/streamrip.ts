// =============================================================
// /api/streamrip — streamrip.fun resolver bridge.
//
// Scrapes the title page, follows each /get?t=… token to a presigned
// Cloudflare R2 object and returns direct .mkv/.mp4 URLs. Mirrors are probed
// server-side (16-byte Range GET), so the browser never fetches a file itself
// and never hits R2 CORS.
//
// Query params (all others are ignored):
//   type            — "movie" (default), "tv", "anime", or "tmdb"
//   id              — TMDB id (AniList id for "anime")
//   season, episode — TV only; both default to 1
//   title           — optional, display only
//
// 200 → { source_page, count, results[], failed, state, cached }
//       state: "empty" with results: [] when there is nothing to download yet.
// 422 → { error: "invalid request", issues[] } unusable id/season/episode.
// 502 → { source_page, error, state: "error" } the source itself failed.
// =============================================================

import { createFileRoute } from "@tanstack/react-router";
import {
  crashResponse,
  issueResponse,
  parseDirectQuery,
  resolvedResponse,
} from "@/lib/directQuery";
import { resolveStreamrip, type StreamripMediaType } from "@/lib/streamrip";

async function handle(request: Request) {
  const parsed = parseDirectQuery(request, {
    types: ["movie", "tv", "anime", "tmdb"],
    fallbackType: "movie",
    numericId: true,
  });
  if (!parsed.ok) return issueResponse("streamrip", parsed.issue);

  const { type, id, season, episode } = parsed.query;
  try {
    const result = await resolveStreamrip({
      type: type as StreamripMediaType,
      id,
      season,
      episode,
    });
    return resolvedResponse("streamrip", result);
  } catch (error) {
    return crashResponse("streamrip", error);
  }
}

export const Route = createFileRoute("/api/streamrip")({
  server: {
    handlers: {
      GET: async ({ request }) => handle(request),
    },
  },
});
