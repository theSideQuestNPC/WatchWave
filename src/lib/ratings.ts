// Critics score (Rotten Tomatoes / Tomatometer) for the DETAILS PAGE ONLY.
//
// The score comes from OMDb through the app's own server connector
// (/api/public/ratings), which resolves the title's IMDb id via TMDB and keeps
// the provider keys server-side. Nothing is prefetched by cards or hover
// surfaces: only the details page mounts the query that calls this.

/** The only title kinds the details page can look up (anime has no IMDb id here). */
export type RatingType = "movie" | "tv";

export type CriticsScore = {
  /** 0–100, or null when the title has no Tomatometer entry. */
  score: number | null;
};

/** A lookup that has no answer is not an error — it is an empty badge. */
export const SCORE_STALE_TIME = 24 * 60 * 60 * 1000;

export async function getRottenTomatoesScore(
  tmdbId: number,
  type: RatingType,
): Promise<CriticsScore> {
  if (!Number.isFinite(tmdbId) || tmdbId <= 0) return { score: null };
  const kind: RatingType = type === "tv" ? "tv" : "movie";
  try {
    const response = await fetch(`/api/public/ratings?type=${kind}&id=${tmdbId}`, {
      headers: { accept: "application/json" },
    });
    // Failures and rate limits resolve to "no score" so the badge renders nothing.
    if (!response.ok) return { score: null };
    const data = (await response.json()) as { score?: unknown };
    const score = typeof data?.score === "number" ? data.score : null;
    return { score: score != null && score >= 0 && score <= 100 ? Math.round(score) : null };
  } catch {
    return { score: null };
  }
}
