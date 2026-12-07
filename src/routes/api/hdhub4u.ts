// =============================================================
// /api/hdhub4u — HDHub4u resolver bridge.
//
// The provider is one file (src/lib/hdhub4u.ts); this route only hands the
// request over. It must stay server-side: the chain needs a mutable cookie
// jar, per-hop Referer headers and Node's buffer/url, none of which a browser
// can provide.
//
// Query params:
//   type            — "movie" (default) or "tv"
//   id              — TMDb id (display/cache only; the site indexes by title)
//   title           — the title to look up on the site
//   season, episode — TV only; both default to 1
//   post            — an explicit hdhub4u post URL, skipping the search
//
// 200 → { source_page, count, results[], failed, state: "ok" }
// 422 → { source_page, error, last_hop }   no post, or a post with no links
// 404/502/503 → the post is gone / the source failed / it timed out
// =============================================================

import { createFileRoute } from "@tanstack/react-router";
import { handleHdhub4u } from "@/lib/hdhub4u";

export const Route = createFileRoute("/api/hdhub4u")({
  server: {
    handlers: {
      GET: async ({ request }) => handleHdhub4u(request),
    },
  },
});
