// =============================================================
// Server-side downloader bridge.
//
// Normalizes media titles (Movies, TV Shows, and Anime) and constructs
// a clean search redirect URL for OmniSave / videodownloader.site.
// Eliminates 503 errors caused by passing iframe player URLs to extraction services.

import { createFileRoute } from "@tanstack/react-router";

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });
}

function pad(n: number) {
  return String(n).padStart(2, "0");
}

function formatTitle(title: string, season?: string | null, episode?: string | null) {
  const s = season ? Number(season) : NaN;
  const e = episode ? Number(episode) : NaN;
  if (Number.isFinite(e)) {
    return Number.isFinite(s) ? `${title} - S${pad(s)}E${pad(e)}` : `${title} - E${pad(e)}`;
  }
  return title;
}

async function handle(request: Request) {
  const params = new URL(request.url).searchParams;
  const rawTitle = params.get("title") || params.get("name") || "";
  const season = params.get("season");
  const episode = params.get("episode");

  // Fallback if title is missing
  const cleanTitle = rawTitle.trim() || "Download";
  const formattedTitle = formatTitle(cleanTitle, season, episode);

  // Construct the OmniSave query using the main title
  // Example: "Backrooms" -> "https://videodownloader.site/?q=Backrooms"
  // Example: "One Piece" -> "https://videodownloader.site/?q=One+Piece"
  const searchQuery = encodeURIComponent(cleanTitle).replace(/%20/g, "+");
  const redirectUrl = `https://videodownloader.site/?q=${searchQuery}`;

  return json({
    status: "success",
    mediaInfo: {
      formattedTitle,
      rawTitle: cleanTitle,
    },
    redirectUrl,
  });
}

export const Route = createFileRoute("/api/fetch-download-sources")({
  server: {
    handlers: {
      GET: async ({ request }) => handle(request),
      POST: async ({ request }) => handle(request),
    },
  },
});
