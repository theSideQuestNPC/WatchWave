// =============================================================
// /api/khdhub — alias of /api/4khdhub.
//
// Query params:
//   type            — "movie" (default) or "tv"
//   id              — TMDb id, IMDb `tt…` id, or a numeric id the site accepts
//   title, year     — optional search hints
//   season, episode — TV only; both default to 1
//
// 200 → { source_page, count, results[], failed, cached }
// 422 → { source_page, error, last_hop }
// =============================================================

import { createFileRoute } from "@tanstack/react-router";
import { handleKhdhub } from "@/lib/khdhubBridge";

export const Route = createFileRoute("/api/khdhub")({
  server: {
    handlers: {
      GET: async ({ request }) => handleKhdhub(request),
    },
  },
});
