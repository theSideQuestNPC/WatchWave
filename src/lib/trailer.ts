// =============================================================
// trailer.ts — where a title's trailer comes from.
//
// One definition of "how do we find a trailer", shared by the card hover
// preview, the idle preloader and the Hero (query key `trailerQueryKey`).
//
// Region/embed failures are the main way trailers break: a single YouTube
// video can be embed-disabled or geo-blocked. So instead of trusting the first
// video TMDB lists, we collect every candidate, rank them, drop the ones
// YouTube reports as unembeddable, and hand back the best key plus alternates
// so the player can fall back without losing the title's trailer.
// =============================================================

import { api, type MediaItem } from "./api";

export type TrailerProvider = "youtube" | "anilist";

export interface TrailerData {
  key: string;
  provider: TrailerProvider;
  streamUrl?: string;
  /** Other playable keys for this title, best first. Try these on player error. */
  alternates?: string[];
}

/** The dataFetch key a card's trailer is cached under. */
export const trailerQueryKey = (item: MediaItem) =>
  ["trailer-data", item.type, item.id, item.title] as const;

/** Shared YouTube embed URL used by the Hero and hover-preview cards. */
export function youtubeNoChromeEmbedUrl(videoId: string): string {
  const origin = typeof window !== "undefined" ? encodeURIComponent(window.location.origin) : "";
  return `https://www.youtube.com/embed/${encodeURIComponent(videoId)}?autoplay=1&mute=1&controls=0&modestbranding=1&showinfo=0&rel=0&iv_load_policy=3&cc_load_policy=0&playsinline=1&loop=0&disablekb=1&fs=0&enablejsapi=1&origin=${origin}&widgetid=1`;
}

type TmdbVideo = {
  key?: string;
  site?: string;
  type?: string;
  official?: boolean;
  name?: string;
  iso_639_1?: string;
  published_at?: string;
};

function videoScore(v: TmdbVideo): number {
  let s = 0;
  if (v.type === "Trailer") s += 100;
  else if (v.type === "Teaser") s += 60;
  else if (v.type === "Clip") s += 20;
  else s += 5; // Featurette, Behind the Scenes, etc.
  if (v.official) s += 30;
  if (v.iso_639_1 === "en") s += 10;
  const name = (v.name || "").toLowerCase();
  if (/\b(official|main|final)\b/.test(name)) s += 8;
  // Dubbed / regional / reaction cuts are the usual geo-blocked ones.
  if (/\b(imax|reaction|dubbed|subtitled|japanese|spanish|french|german)\b/.test(name)) s -= 15;
  if (v.published_at) s += Math.min(5, Math.max(0, new Date(v.published_at).getTime() / 1e12));
  return s;
}

/** All YouTube candidates, best first, de-duplicated. */
export function pickYouTubeKeys(results: TmdbVideo[]): string[] {
  const seen = new Set<string>();
  return results
    .filter((v) => v?.site === "YouTube" && v?.key)
    .sort((a, b) => videoScore(b) - videoScore(a))
    .map((v) => v.key as string)
    .filter((k) => (seen.has(k) ? false : (seen.add(k), true)));
}

/** Kept for existing callers. */
export function pickYouTubeKey(results: any[]): string | undefined {
  return pickYouTubeKeys(results)[0];
}

// ── Embeddability check ──────────────────────────────────────
// YouTube's oEmbed endpoint answers 200 for public, embeddable videos and
// 401/403/404 for embed-disabled, private, or removed ones. If the check itself
// can't run (offline, blocked), we fail OPEN so we never lose a trailer because
// of the checker.
const embedCheckCache = new Map<string, Promise<boolean>>();

function isEmbeddable(videoId: string): Promise<boolean> {
  const cached = embedCheckCache.get(videoId);
  if (cached) return cached;
  const p = (async () => {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 4000);
      try {
        const res = await fetch(
          `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(
            `https://www.youtube.com/watch?v=${videoId}`,
          )}`,
          { signal: controller.signal },
        );
        if (res.ok) return true;
        if (res.status === 401 || res.status === 403 || res.status === 404) return false;
        return true; // 5xx / 429 — unknown, don't punish the video
      } finally {
        clearTimeout(timer);
      }
    } catch {
      return true; // network/CORS failure — unknown, fail open
    }
  })();
  embedCheckCache.set(videoId, p);
  return p;
}

/** Keep only keys that pass the embed check, preserving rank order. */
async function filterPlayable(keys: string[], max = 6): Promise<string[]> {
  const slice = keys.slice(0, max);
  const flags = await Promise.all(slice.map(isEmbeddable));
  const good = slice.filter((_, i) => flags[i]);
  // If the check rejected everything, return the originals rather than nothing —
  // the player's own error handler can still try them.
  return good.length ? good : slice;
}

// Extract a direct YouTube stream URL. There is no supported public endpoint
// for this, so we resolve to the iframe. (If you later add a server route that
// resolves streams, return its URL here and the card will prefer it.)
async function extractYouTubeStream(_videoId: string): Promise<string | undefined> {
  return undefined;
}

async function build(keys: string[]): Promise<TrailerData | undefined> {
  const playable = await filterPlayable(keys);
  if (!playable.length) return undefined;
  const [key, ...alternates] = playable;
  return {
    key,
    provider: "youtube",
    streamUrl: await extractYouTubeStream(key),
    alternates,
  };
}

export async function fetchTrailerData(item: MediaItem): Promise<TrailerData | undefined> {
  try {
    if (!item.id) return undefined;

    const collected: string[] = [];
    const add = (ks: string[]) => {
      for (const k of ks) if (!collected.includes(k)) collected.push(k);
    };

    // Anything the list/detail call already attached to the item.
    if (item.trailerKey) add([item.trailerKey]);

    // ── TMDB first: the item carries a TMDB id, so resolve YouTube keys
    // directly. Only source that works for anime. ──
    try {
      const tmdbType = item.type === "movie" ? "movie" : "tv";
      const data: any = await api.videos(tmdbType, item.id);
      add(pickYouTubeKeys(data?.results || []));
    } catch {
      // fall through to KinoCheck
    }

    // ── KinoCheck (live-action movies/tv) — adds extra candidates. ──
    // Skipped: the endpoint is currently returning 429/rate-limited pages for
    // these lookups, so it stops being a useful extra candidate source.
    // Re-enable by restoring the fetch below when it answers again.
    // if (item.type !== "anime") {
    //   try {
    //     const endpoint = item.type === "tv" ? "shows" : "movies";
    //     const res = await fetch(
    //       `https://api.kinocheck.com/${endpoint}?tmdb_id=${item.id}&language=en&categories=Trailer&limit=1`,
    //     );
    //     if (res.ok) {
    //       const data = await res.json();
    //       const id = data?.trailer?.youtube_video_id;
    //       if (id) add([id]);
    //     }
    //   } catch {
    //     // ignore
    //   }
    // }

    return await build(collected);
  } catch {
    return undefined;
  }
}
