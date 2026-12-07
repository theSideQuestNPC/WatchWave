// =============================================================
// /api/vidrift — embed.vidrift.net resolver bridge.
//
// Vidrift rate-limits one IP to about four non-boot requests a minute, so this
// route never fans out over a title's rows. It lists them (one request) and each
// row's link comes back here with `row=<rowToken>`, which redeems that single
// row and redirects to the signed file.
//
// Query params (all others are ignored):
//   type            — "movie" (default) or "tv"
//   id              — TMDB id (required, positive integer)
//   season, episode — TV only; both default to 1
//   title           — optional, display only
//   row             — a row token from a previous answer: redeem it (302)
//
// 200 → { source_page, count, results[], failed, state, cached }
//       state: "empty" with results: [] when the title has no files yet.
// 302 → the signed file for one row (Location header).
// 422 → { error: "invalid request", issues[] } unusable id/season/episode.
// 502 → { source_page, error, state: "error" } the source itself failed.
// 429 → { error: "rate limited" } — the row click landed inside a block window.
// =============================================================

import { createFileRoute } from "@tanstack/react-router";
import {
  crashResponse,
  issueResponse,
  parseDirectQuery,
  resolvedResponse,
} from "@/lib/directQuery";
import { resolveVidrift, resolveVidriftFile, type VidriftMediaType } from "@/lib/vidrift";

/** Plain-text answer for the redeeming click, which is a navigation, not an API call. */
function textResponse(body: string, status: number, extra: Record<string, string> = {}) {
  return new Response(body, {
    status,
    headers: {
      "content-type": "text/plain; charset=utf-8",
      "cache-control": "no-store",
      ...extra,
    },
  });
}

async function handle(request: Request) {
  const url = new URL(request.url);
  const parsed = parseDirectQuery(request, {
    types: ["movie", "tv"],
    fallbackType: "movie",
    numericId: true,
  });
  if (!parsed.ok) return issueResponse("vidrift", parsed.issue);

  const { type, id, season, episode } = parsed.query;
  const target = { type: type as VidriftMediaType, id, season, episode };

  // A row link: redeem one row and hand the browser the file itself.
  const row = url.searchParams.get("row");
  if (row) {
    try {
      const file = await resolveVidriftFile(target, row);
      if (file.status === 200 && file.url) {
        return new Response(null, {
          status: 302,
          headers: { location: file.url, "cache-control": "no-store" },
        });
      }
      console.error(`[api/vidrift] row ${file.status}: ${file.error ?? "unknown failure"}`);
      return textResponse(
        file.status === 429
          ? "Vidrift is rate limiting downloads right now. Try again in a minute."
          : (file.error ?? "That file is no longer available."),
        file.status,
        file.status === 429 ? { "retry-after": "60" } : {},
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.error(`[api/vidrift] row 502: ${message}`);
      return textResponse(message || "Couldn't reach Vidrift.", 502);
    }
  }

  try {
    const result = await resolveVidrift(target);
    return resolvedResponse("vidrift", result);
  } catch (error) {
    return crashResponse("vidrift", error);
  }
}

export const Route = createFileRoute("/api/vidrift")({
  server: {
    handlers: {
      GET: async ({ request }) => handle(request),
    },
  },
});
