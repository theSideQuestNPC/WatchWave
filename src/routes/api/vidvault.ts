// =============================================================
// /api/vidvault — vidvault.to resolver bridge.
//
// Reads the title page's quality list and resolves each quality to its direct
// .mkv (asking the site to convert a quality that isn't ready yet). The URLs it
// returns point at /api/download-file, because the file host only serves
// requests that carry a vidvault.to referrer.
//
// Query params (all others are ignored):
//   type            — "movie" (default) or "tv"
//   id              — TMDb id or an IMDb `tt…` id
//   season, episode — TV only; both default to 1
//   title           — optional, display only
//
// 200 → { source_page, count, results[], failed, state, cached }
//       state: "empty" with results: [] when the title has no files yet.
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
import { resolveVidvault, type VidvaultMediaType } from "@/lib/vidvault";

const ID_PATTERN = /^(tt\d{5,9}|\d{1,9})$/i;

async function handle(request: Request) {
  const parsed = parseDirectQuery(request, {
    types: ["movie", "tv"],
    fallbackType: "movie",
    idPattern: ID_PATTERN,
  });
  if (!parsed.ok) return issueResponse("vidvault", parsed.issue);

  const { type, id, season, episode } = parsed.query;
  try {
    const result = await resolveVidvault({
      type: type as VidvaultMediaType,
      id,
      season,
      episode,
    });
    return resolvedResponse("vidvault", result);
  } catch (error) {
    return crashResponse("vidvault", error);
  }
}

export const Route = createFileRoute("/api/vidvault")({
  server: {
    handlers: {
      GET: async ({ request }) => handle(request),
    },
  },
});
