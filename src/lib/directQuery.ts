// =============================================================
// directQuery.ts — the one contract every /api/<source> route shares.
//
// Query strings are strings, so every number is coerced here instead of in
// each route, a title is allowed to carry real punctuation (":", "’", "&", …)
// and non-Latin script, and a request is only rejected with 422 when it is
// genuinely unusable (no id, a non-numeric id, a bad season/episode). A source
// that simply has no files answers 200 with `state: "empty"`.
// =============================================================

import {
  dedupeResults,
  statusForError,
  statusOf,
  type DirectPayload,
  type DirectStatus,
} from "@/lib/directLinks";

/** Characters a title may contain. Anything else is stripped, never rejected. */
const TITLE_ALLOWED = /[^\p{L}\p{N}\s:'’\-.,&!?()]/gu;
/**
 * A season/episode marker some callers concatenate onto the title. The
 * separator is required, so a title that merely ends in a number
 * ("Blade Runner 2049") is left alone.
 */
const TRAILING_MARKER = /\s*[:–—-]\s*(?:s\d{1,3}\s*e\d{1,4}|\d{1,4})$/i;
const MAX_TITLE = 300;

export interface DirectQuery {
  type: string;
  id: string;
  season: number;
  episode: number;
  title: string;
}

export interface QueryIssue {
  path: string;
  message: string;
}

export type ParsedDirectQuery = { ok: true; query: DirectQuery } | { ok: false; issue: QueryIssue };

/**
 * `"Blade Runner 2099:1"` → `"Blade Runner 2099"`. The season and episode are
 * separate params, so a marker glued onto the title is dropped; a bare trailing
 * number without a separator (`Blade Runner 2049`) is part of the title and is
 * kept.
 */
export function normalizeTitle(raw: string | null | undefined): string {
  let title = (raw ?? "").replace(/\s+/g, " ").trim();
  if (!title) return "";
  const stripped = title.replace(TRAILING_MARKER, "").trim();
  if (stripped) title = stripped;
  title = title.replace(TITLE_ALLOWED, " ").replace(/\s+/g, " ").trim();
  return title.slice(0, MAX_TITLE);
}

function positiveInt(value: string | null): number | undefined {
  if (value === null || value.trim() === "") return undefined;
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed >= 1 ? parsed : NaN;
}

interface ParseOptions {
  /** Types this route understands; anything else becomes `fallbackType`. */
  types: readonly string[];
  fallbackType: string;
  /** Reject ids that are not a positive integer (TMDB/AniList ids). */
  numericId?: boolean;
  /** Additional accepted id shape, e.g. VidVault's `tt1234567`. */
  idPattern?: RegExp;
  /** Animeflix searches by name, so the title is mandatory there. */
  requireTitle?: boolean;
}

export function parseDirectQuery(request: Request, options: ParseOptions): ParsedDirectQuery {
  const params = new URL(request.url).searchParams;

  const rawType = (params.get("type") ?? "").trim().toLowerCase();
  const type = options.types.includes(rawType) ? rawType : options.fallbackType;

  const id =
    params.get("id") ?? params.get("tmdbId") ?? params.get("animeId") ?? params.get("imdbId") ?? "";
  const cleanId = id.trim();

  if (!cleanId) {
    return { ok: false, issue: { path: "id", message: "required" } };
  }
  if (options.numericId && !/^\d+$/.test(cleanId)) {
    return { ok: false, issue: { path: "id", message: "expected a positive integer" } };
  }
  if (options.idPattern && !options.idPattern.test(cleanId)) {
    return { ok: false, issue: { path: "id", message: "unrecognised id shape" } };
  }

  const season = positiveInt(params.get("season"));
  const episode = positiveInt(params.get("episode"));
  if (Number.isNaN(season)) {
    return { ok: false, issue: { path: "season", message: "expected an integer >= 1" } };
  }
  if (Number.isNaN(episode)) {
    return { ok: false, issue: { path: "episode", message: "expected an integer >= 1" } };
  }

  const title = normalizeTitle(params.get("title"));
  if (options.requireTitle && !title) {
    return { ok: false, issue: { path: "title", message: "required" } };
  }

  return {
    ok: true,
    query: { type, id: cleanId, season: season ?? 1, episode: episode ?? 1, title },
  };
}

/**
 * A 404/422 says something durable about the catalogue (the post is gone, the
 * post has no links), so it may be cached briefly. A 502/503 says nothing — a
 * CDN that cached one would serve a stale failure over a freshly deployed fix
 * — and everything else is per-request, so it is never stored.
 */
export function cacheControlFor(status: number): string {
  return status === 404 || status === 422 ? "public, max-age=60" : "no-store";
}

export function jsonResponse(body: unknown, status = 200, cacheControl?: string): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json",
      "cache-control": cacheControl ?? cacheControlFor(status),
    },
  });
}

/** A real validation failure: 422, with the offending field in the log. */
export function issueResponse(source: string, issue: QueryIssue): Response {
  console.error(`[api/${source}] 422 ${issue.path}: ${issue.message}`);
  // A malformed request is the caller's, not the catalogue's: never shared.
  return jsonResponse(
    { source_page: "", error: "invalid request", issues: [issue], state: "error" },
    422,
    "no-store",
  );
}

/** A scraper returned a payload; the status follows the payload, not the route. */
export function resolvedResponse(
  source: string,
  result: { status?: DirectStatus; payload: DirectPayload; cached: boolean },
): Response {
  const status = result.status ?? statusOf(result.payload);
  if (status !== 200) {
    console.error(`[api/${source}] ${status}: ${result.payload.error ?? "unknown failure"}`);
  }
  // Two mirrors can resolve to the same object; the signature makes the URLs
  // differ, so the duplicate is only visible to the user. Dedupe here, where
  // every source's answer passes through, and keep `count` truthful.
  const results = dedupeResults(result.payload.results ?? []);
  return jsonResponse(
    { ...result.payload, count: results.length, results, cached: result.cached },
    status,
  );
}

/**
 * A scraper threw. The status still names the layer: a thrown "forbidden" is a
 * 403, a thrown challenge is a 503, and only transport/unknown failures are 502.
 */
export function crashResponse(source: string, error: unknown): Response {
  const message = error instanceof Error ? error.message : String(error);
  const status = statusForError(message);
  console.error(`[api/${source}] ${status}: ${message}`);
  return jsonResponse(
    { source_page: "", error: message || "no mirror resolved", last_hop: "", state: "error" },
    status,
  );
}
