// =============================================================
// khdhubBridge.ts — shared handler for /api/4khdhub and /api/khdhub.
//
// The responder logic lives here so both route paths stay identical; the
// resolver itself stays in src/lib/4khdhub.ts. The resolver must run on the
// server: 4khdhub.one returns no CORS header and the chain needs a Referer
// the browser cannot set.
//
// 200 → { source_page, count, results[], failed, cached }
// 422 → { source_page, error, last_hop }   error: 404 | no links yet | …
// =============================================================

import { resolveKhdhub, type KhdhubTarget } from "@/lib/4khdhub";

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });
}

function toInt(value: string | null): number | undefined {
  if (!value) return undefined;
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
}

/** TMDb numeric id or IMDb `tt…` id, the two shapes the resolver understands. */
const ID_SHAPE = /^(tt\d{5,9}|\d{1,9})$/i;
/** Longer than any real title; also keeps it out of absurd search URLs. */
const MAX_TITLE = 300;

export async function handleKhdhub(request: Request) {
  const url = new URL(request.url);
  const params = url.searchParams;
  const type = params.get("type") === "tv" ? "tv" : "movie";
  const rawId = (params.get("id") ?? "").trim();
  const title = (params.get("title") ?? "").trim().slice(0, MAX_TITLE);
  // The id is used as a cache key and inside an internal TMDb lookup, so an
  // unrecognised shape is dropped rather than concatenated into a URL.
  const id = ID_SHAPE.test(rawId) ? rawId : "";
  if (!id && !title) {
    return json({ source_page: "", error: "missing id or title", last_hop: "" }, 422);
  }

  try {
    const { status, payload, cached } = await resolveKhdhub(
      {
        type,
        id,
        title: title || undefined,
        season: toInt(params.get("season")),
        episode: toInt(params.get("episode")),
        year: toInt(params.get("year")),
      } as KhdhubTarget,
      // fetchMeta calls /api/public/tmdb/*, which is relative-only in a
      // browser context; the resolver needs an absolute origin on the server.
      { base: url.origin },
    );
    return json({ ...payload, cached }, status);
  } catch {
    return json({ source_page: "", error: "no links yet", last_hop: "" }, 422);
  }
}
