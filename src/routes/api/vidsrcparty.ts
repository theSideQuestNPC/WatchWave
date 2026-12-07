// =============================================================
// /api/vidsrcparty — dl.vidsrc.party resolver, adapted to the
// DirectPayload shape the download modal consumes.
//
// Query params: type (movie|tv), id (TMDB), season/episode for tv,
// optional quality and sub. Always resolves one file and returns it
// as a single row.
// =============================================================

import { createFileRoute } from "@tanstack/react-router";
import { ResolveAggregateError, resolveBest } from "@/lib/vidsrc-party";

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });
}

async function handle(request: Request) {
  const sp = new URL(request.url).searchParams;
  const type = sp.get("type") === "tv" ? "tv" : "movie";
  const id = Number(sp.get("id"));

  if (!Number.isInteger(id) || id <= 0) {
    return json({ error: "invalid id" }, 400);
  }

  const season = sp.get("season") ? Number(sp.get("season")) : undefined;
  const episode = sp.get("episode") ? Number(sp.get("episode")) : undefined;

  if (type === "tv" && (!season || !episode)) {
    return json({ error: "season and episode required" }, 400);
  }

  try {
    const source = await resolveBest({
      type,
      tmdbId: id,
      season,
      episode,
      options: {
        quality: sp.get("quality") ?? "best",
        format: "auto",
        subtitleLang: sp.get("sub") ?? "en",
        verify: true,
      },
    });

    return json({
      source_page: "https://dl.vidsrc.party",
      count: 1,
      state: "ok",
      results: [
        {
          kind: source.format,
          url: source.url,
          filename: source.filename,
          label: [source.quality, source.sizeLabel, "VidSrc"].filter(Boolean).join(" | "),
          tech: [],
          expires_at: source.expiresAt ? Math.floor(source.expiresAt / 1000) : null,
          expires_soon: false,
          referer: "https://dl.braflix.dev",
          headers: {},
          drm: false,
          variants: [],
        },
      ],
    });
  } catch (err) {
    if (err instanceof ResolveAggregateError) {
      return json({ error: "no source", state: "empty", results: [], failures: err.failures });
    }
    return json(
      { error: err instanceof Error ? err.message : "unknown error", state: "error", results: [] },
      502,
    );
  }
}

export const Route = createFileRoute("/api/vidsrcparty")({
  server: {
    handlers: {
      GET: async ({ request }) => handle(request),
    },
  },
});
