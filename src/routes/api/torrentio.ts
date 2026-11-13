// =============================================================
// /api/torrentio — server-side Torrentio scraper bridge.
//
// The client calls this with an IMDB id (+ optional season/episode) and we
// proxy Torrentio's public JSON manifest, parse it into magnets + torrent
// links, sort by quality (high → low), and return the result. This keeps the
// scrape out of the page's host CSP and off the client's network.
//
// Query params:
//   q              — IMDB id (tt…) or Kitsu id (kitsu:123)
//   type           — "movie" (default), "tv", or "anime"
//   season, episode — optional, for TV/anime episodes
// =============================================================

import { createFileRoute } from "@tanstack/react-router";
import { fetchAndSortTorrentioStreams, type TorrentioParsed } from "@/lib/torrentio";

type Quality = { quality: string; url: string; format: string };

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });
}

async function handle(request: Request) {
  const params = new URL(request.url).searchParams;
  const streamId = params.get("q") || "";
  const typeRaw = params.get("type") || "movie";
  const type: "movie" | "tv" | "anime" =
    typeRaw === "anime" ? "anime" : typeRaw === "tv" ? "tv" : "movie";
  const season = params.get("season") ? Number(params.get("season")) : undefined;
  const episode = params.get("episode") ? Number(params.get("episode")) : undefined;

  if (!streamId || !(/^(tt\d+|kitsu:\d+)$/i.test(streamId))) {
    return json({ torrents: [] as TorrentioParsed[] });
  }

  let torrents: TorrentioParsed[];
  try {
    torrents = await fetchAndSortTorrentioStreams(streamId, season, episode, undefined, type);
  } catch {
    torrents = [];
  }

  return json({ torrents });
}

export const Route = createFileRoute("/api/torrentio")({
  server: {
    handlers: {
      GET: async ({ request }) => handle(request),
    },
  },
});
