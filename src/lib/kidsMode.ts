// Kids profile content gating.
// When the active profile has `kids: true`, only child-appropriate movies,
// TV shows and anime may be shown anywhere in the app.
import { activeProfile } from "@/lib/profileDb";
import type { MediaItem } from "@/lib/api";

/** TMDB genre ids that are never allowed on a Kids profile. */
const BLOCKED_TMDB_GENRE_IDS = new Set([
  27, // Horror
  53, // Thriller
  80, // Crime
  10752, // War
  10768, // War & Politics
  37, // Western
  10767, // Talk
  10763, // News
  10764, // Reality
  10766, // Soap
]);

/** Genre names (TMDB + AniList) that are never allowed on a Kids profile. */
const BLOCKED_GENRE_NAMES = [
  "horror",
  "thriller",
  "crime",
  "war",
  "western",
  "ecchi",
  "hentai",
  "erotica",
  "psychological",
  "gore",
  "reality",
  "news",
  "talk",
];

/** TMDB genre ids that qualify a title as kid-friendly. */
const KID_TMDB_GENRE_IDS = new Set([
  16, // Animation
  10751, // Family
  10762, // Kids
]);

const KID_GENRE_NAMES = ["animation", "family", "kids", "adventure", "comedy", "fantasy", "music"];

const KID_CERTS = new Set([
  "G",
  "PG",
  "TV-Y",
  "TV-Y7",
  "TV-Y7-FV",
  "TV-G",
  "TV-PG",
  "G - ALL AGES",
  "PG - CHILDREN",
]);
const ADULT_CERTS = ["R", "NC-17", "TV-MA", "17+", "18+", "X"];

export const isKidsProfile = (): boolean => {
  try {
    return !!activeProfile()?.kids;
  } catch {
    return false;
  }
};

const names = (list?: string[]) => (list || []).map((g) => (g || "").toLowerCase());

const hasBlockedGenre = (item: { genre_ids?: number[]; genres?: string[] }) =>
  (item.genre_ids || []).some((id) => BLOCKED_TMDB_GENRE_IDS.has(id)) ||
  names(item.genres).some((g) => BLOCKED_GENRE_NAMES.some((b) => g.includes(b)));

const certIsAdult = (cert?: string) => {
  const c = (cert || "").toUpperCase().trim();
  if (!c) return false;
  return ADULT_CERTS.some((a) => c === a || c.startsWith(a));
};

/** Is a single media item allowed on a Kids profile? */
export function isKidFriendly(item: MediaItem): boolean {
  if (certIsAdult(item.certification)) return false;
  if (hasBlockedGenre(item)) return false;

  const genreNames = names(item.genres);
  const cert = (item.certification || "").toUpperCase().trim();
  if (cert && KID_CERTS.has(cert)) return true;

  // Anime items (TMDB anime surfaced as type "tv" with isAnime flag, or
  // type "anime" from AniList) need a stricter gate: every TMDB anime carries
  // genre 16 (Animation), and 16 is in KID_TMDB_GENRE_IDS, so the generic
  // kid-by-genre check below would let every anime through. Instead, require
  // either a kid-appropriate certification or a kid-friendly genre OTHER than
  // Animation, on top of the blocked-genre / adult-cert checks already done.
  if (item.isAnime || item.type === "anime") {
    // A kid-friendly certificate is sufficient on its own.
    if (cert && KID_CERTS.has(cert)) return true;
    // Otherwise the title must carry at least one kid-friendly genre that isn't
    // just "Animation" (genre 16) — otherwise it's too broad to verify.
    const nonAnimationKidGenres =
      genreNames.filter((g) => g !== "animation").some((g) =>
        KID_GENRE_NAMES.some((k) => g.includes(k)),
      );
    return nonAnimationKidGenres;
  }

  const kidByGenre =
    (item.genre_ids || []).some((id) => KID_TMDB_GENRE_IDS.has(id)) ||
    genreNames.some((g) => KID_GENRE_NAMES.some((k) => g.includes(k)));
  // Titles with no genre metadata at all can't be verified — keep them out.
  const hasGenreInfo = (item.genre_ids || []).length > 0 || genreNames.length > 0;
  return hasGenreInfo ? kidByGenre : false;
}

/** Filter any media list through the Kids gate (no-op on adult profiles). */
export function filterKids<T extends MediaItem>(items: T[]): T[] {
  if (!isKidsProfile()) return items;
  return items.filter((i) => isKidFriendly(i));
}

/** Kids gate for a raw TMDB/AniList detail payload (title page guard). */
export function detailAllowedForKids(detail: any, type: "movie" | "tv" | "anime"): boolean {
  if (!isKidsProfile()) return true;
  if (!detail) return true;
  const genres: string[] =
    (Array.isArray(detail.genres)
      ? detail.genres.map((g: any) => (typeof g === "string" ? g : g?.name)).filter(Boolean)
      : []) || [];
  if (detail.adult === true || detail.isAdult === true) return false;
  return isKidFriendly({
    id: detail.id,
    type,
    title: "",
    overview: "",
    poster: "",
    backdrop: "",
    genres,
  } as MediaItem);
}

/**
 * TMDB discover params that only return kid-appropriate movies.
 * Used instead of the ordinary popular/trending endpoints on a Kids profile.
 */
export const KID_MOVIE_DISCOVER: Record<string, string> = {
  with_genres: "16,10751",
  without_genres: "27,53,80,10752,37",
  certification_country: "US",
  "certification.lte": "PG",
  include_adult: "false",
  "vote_count.gte": "50",
};

/** TMDB discover params that only return kid-appropriate TV shows. */
export const KID_TV_DISCOVER: Record<string, string> = {
  with_genres: "16,10762,10751",
  without_genres: "27,53,80,10768,10767,10763,10764,10766",
  include_adult: "false",
  "vote_count.gte": "20",
};

/** AniList genres rotated through for kid-friendly anime rows. */

