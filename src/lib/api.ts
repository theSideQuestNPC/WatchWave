// PopcornFlix data sources: TMDB (movies+tv), AniList (anime), VidSrc + Embed Providers (streams)
// TMDB calls go through our own server-side proxy at `/api/public/tmdb/*` so
// the TMDB API key never ships in the client bundle.
import { cachedRequest } from "@/lib/httpCache";
import { pickTitleLogoUrl } from "@/lib/titleLogo";
import { filterKids, isKidsProfile, KID_MOVIE_DISCOVER, KID_TV_DISCOVER } from "@/lib/kidsMode";
import { requestCardArt } from "@/lib/cardArtBatch";
import { isDataSaverOn } from "@/lib/playerPreferences";

export const TMDB = "/api/public/tmdb";
export const ANILIST = "https://graphql.anilist.co";
export const IMG = "https://image.tmdb.org/t/p";
const DATA_SAVER_SIZE = { w780: "w500", w500: "w342", original: "w780" } as const;
export const img = (
  path: string | null | undefined,
  size: "w200" | "w300" | "w500" | "w780" | "original" = "w500",
) => {
  if (!path) return "";
  if (/^https?:\/\//.test(path)) return path;
  const s = isDataSaverOn() && size in DATA_SAVER_SIZE ? DATA_SAVER_SIZE[size as keyof typeof DATA_SAVER_SIZE] : size;
  return `${IMG}/${s}${path}`;
};

type TmdbImage = { iso_639_1?: string | null; file_path?: string | null };

/**
 * AniList's `streamingEpisodes` array is NOT ordered by episode number — it is
 * returned most-recent-first (e.g. One Piece comes back as "Episode 130",
 * "Episode 129" … "Episode 62"). Always look episodes up by the number
 * embedded in their title, never by array position. Only when the whole list
 * is unnumbered do we fall back to position (index 0 → episode 1).
 */
export type TmdbEpisodeArt = {
  title: string;
  overview: string;
  still: string;
};

export function streamingEpisodeFor(
  episodes: { title?: string | null; thumbnail?: string | null }[],
  episodeNumber: number,
): { title?: string | null; thumbnail?: string | null } | undefined {
  if (!Array.isArray(episodes) || episodes.length === 0) return undefined;
  let numbered = 0;
  for (const e of episodes) {
    const m = e?.title ? e.title.match(/episode\s*(\d+)/i) : null;
    if (m) {
      numbered++;
      if (Number(m[1]) === episodeNumber) return e;
    }
  }
  return numbered === 0 && episodeNumber >= 1 && episodeNumber <= episodes.length
    ? episodes[episodeNumber - 1]
    : undefined;
}

export type MalEpisode = {
  mal_id: number;
  title: string;
  synopsis: string;
  thumbnail: string;
  aired: string | null;
};

export type AnimeArtwork = {
  logo: string | null;
  /** English-tagged backdrop — the variant that has the title text baked in. */
  backdrop: string | null;
  /** Textless 16:9 backdrop, for landscape cards that need a plain image. */
  plainBackdrop: string | null;
};

/**
 * Jikan/MAL art for anime that TMDB has nothing for. MAL exposes no banner
 * field, and its picture gallery carries no dimensions to filter on, so the
 * trailer still — a true 16:9 frame — is the only reliably horizontal image.
 */
export function malWideArt(malId: number): Promise<string | null> {
  return cachedRequest(
    `mal-wide-art:${malId}`,
    async () => {
      const response = await fetch(`https://api.jikan.moe/v4/anime/${malId}/full`);
      if (!response.ok) throw new Error(`MAL anime request failed: ${response.status}`);
      const payload = await response.json();
      const images = payload?.data?.trailer?.images;
      return images?.maximum_image_url || images?.large_image_url || null;
    },
    24 * 60 * 60 * 1000,
  );
}

/** Fetch MyAnimeList episode metadata through Jikan, using AniList's idMal. */
export function malEpisodes(malId: number, page = 1, limit = 50): Promise<MalEpisode[]> {
  return cachedRequest(
    `mal-episodes:${malId}:${page}:${limit}`,
    async () => {
      const episodes: MalEpisode[] = [];
      const response = await fetch(
        `https://api.jikan.moe/v4/anime/${malId}/episodes?page=${page}&limit=${limit}`,
      );
      if (!response.ok) throw new Error(`MAL episode request failed: ${response.status}`);
      const payload = await response.json();
      for (const episode of payload?.data || []) {
        episodes.push({
          mal_id: Number(episode.mal_id) || 0,
          title: episode.title || `Episode ${episode.mal_id || episodes.length + 1}`,
          synopsis: episode.synopsis || "",
          thumbnail: episode.images?.jpg?.image_url || episode.images?.webp?.image_url || "",
          aired: episode.aired || null,
        });
      }
      return episodes;
    },
    6 * 60 * 60 * 1000,
  );
}

export type KitsuEpisode = {
  number: number;
  thumbnail: string;
  synopsis: string;
};

/** Fetch one Kitsu episode window by the AniList anime title. */
export function kitsuEpisodes(title: string, offset = 0, limit = 50): Promise<KitsuEpisode[]> {
  return cachedRequest(
    `kitsu-episodes:${title.toLowerCase()}:${offset}:${limit}`,
    async () => {
      const search = await fetch(
        `https://kitsu.io/api/edge/anime?filter[text]=${encodeURIComponent(title)}&page[limit]=1`,
      );
      if (!search.ok) throw new Error(`Kitsu anime request failed: ${search.status}`);
      const searchPayload = await search.json();
      const kitsuId = searchPayload?.data?.[0]?.id;
      if (!kitsuId) return [];

      const response = await fetch(
        `https://kitsu.io/api/edge/anime/${kitsuId}/episodes?page[offset]=${Math.max(0, offset)}&page[limit]=${Math.min(50, Math.max(1, limit))}`,
      );
      if (!response.ok) throw new Error(`Kitsu episode request failed: ${response.status}`);
      const payload = await response.json();
      return (payload?.data || []).flatMap((episode: any) => {
        const number = Number(episode?.attributes?.number);
        const thumbnail =
          episode?.attributes?.thumbnail?.original || episode?.attributes?.thumbnail?.large || "";
        if (!Number.isFinite(number) || number <= 0) return [];
        return [{ number, thumbnail, synopsis: episode?.attributes?.synopsis || "" }];
      });
    },
    6 * 60 * 60 * 1000,
  );
}

export type MediaType = "movie" | "tv" | "anime";

export interface MediaItem {
  id: number;
  type: MediaType;
  source?: "tmdb" | "anilist" | "tvmaze";
  title: string;
  overview: string;
  poster: string;
  backdrop: string;
  year?: string;
  rating?: number;
  genre_ids?: number[];
  releaseDate?: string;
  nextEpisodeDate?: string | null;
  nextEpisodeSeason?: number | null;
  nextEpisodeNumber?: number | null;
  nextEpisodeName?: string | null;
  nextEpisodeStill?: string | null;
  lastEpisodeDate?: string | null;
  lastEpisodeSeason?: number | null;
  lastEpisodeNumber?: number | null;
  lastEpisodeTitle?: string | null;
  trailerKey?: string;
  /** Popularity signal (TMDB popularity / AniList popularity) — used for sorting. */
  popularity?: number;
  /** Human genre names (AniList supplies these directly; TMDB via genre map). */
  genres?: string[];
  /** Production companies / animation studios. */
  studios?: string[];
  /** Streaming platforms (US) this title is available on, e.g. "Netflix". */
  networks?: string[];
  /** Age certification, e.g. "PG-13", "R", "TV-MA", or MAL's "R - 17+". */
  certification?: string;
  /** MyAnimeList id (from AniList `idMal`) — required by several anime embed hosts. */
  malId?: number;
  /** TMDB original_language — used to spot Japanese animation in multi-search. */
  originalLanguage?: string;
  /** TMDB origin_country — production countries (e.g. ["JP"]) for region filters. */
  origin_country?: string[];
  /** Format of anime release, e.g. "TV", "MOVIE", "OVA". */
  format?: string;
  /** Whether the backdrop/poster already has the title text embedded (e.g. TMDB en-tagged). */
  hasEmbeddedTitle?: boolean;
  /** Total episode count (AniList). */
  episodes?: number;
  /** AniList coverImage.color — the cover's dominant colour, used to theme the
   *  hero glow without a canvas round-trip. */
  themeColor?: string;
  /** Whether this item is anime (genre 16 + Japanese language). */
  isAnime?: boolean;
}

export interface SurpriseMeDiscoverOptions {
  page: number;
  animeOnly?: boolean;
  genreIds?: number[];
  keywordIds?: number[];
  withoutGenreIds?: number[];
  withoutKeywordIds?: number[];
  ratingMin?: number;
  ratingMax?: number;
  releaseFrom?: string;
  releaseTo?: string;
  runtimeMax?: number;
  familyFriendly?: boolean;
}

const MAX_CONCURRENT_REQUESTS = 8;
let activeRequests = 0;
const requestWaiters: (() => void)[] = [];

async function acquireRequestSlot() {
  if (activeRequests < MAX_CONCURRENT_REQUESTS) {
    activeRequests += 1;
    return;
  }
  await new Promise<void>((resolve) => requestWaiters.push(resolve));
}

function releaseRequestSlot() {
  const next = requestWaiters.shift();
  if (next) next();
  else activeRequests -= 1;
}

async function fetchJson(url: string, label: string): Promise<any> {
  return cachedRequest(`${label}:${url}`, () => fetchJsonUncached(url, label));
}

async function fetchJsonUncached(url: string, label: string): Promise<any> {
  let lastError: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    await acquireRequestSlot();
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 12_000);
    let retryable = false;
    try {
      const response = await fetch(url, { signal: controller.signal });
      if (response.ok) return response.json();
      retryable = response.status === 429 || response.status >= 500;
      if (!retryable) {
        throw new Error(`${label} ${response.status}`);
      }
      lastError = new Error(`${label} ${response.status}`);
    } catch (error) {
      lastError = error;
      retryable ||= !(error instanceof Error && /^\w+ \d{3}$/.test(error.message));
    } finally {
      clearTimeout(timeout);
      releaseRequestSlot();
    }
    if (!retryable || attempt > 0) break;
    await new Promise((resolve) => setTimeout(resolve, 400));
  }
  throw lastError instanceof Error ? lastError : new Error(`${label} request failed`);
}

const tmdb = async (path: string, params: Record<string, string | number> = {}) => {
  // Path goes to our server proxy; api_key is injected server-side.
  const cleanPath = path.startsWith("/") ? path : `/${path}`;
  const url = new URL(
    `${TMDB}${cleanPath}`,
    typeof window !== "undefined" ? window.location.origin : "http://localhost",
  );
  url.searchParams.set("language", "en-US");
  Object.entries(params).forEach(([k, v]) => url.searchParams.set(k, String(v)));
  return fetchJson(url.pathname + url.search, "TMDB");
};

const animeTmdbArtCache = new Map<string, Promise<{ poster: string; backdrop: string } | null>>();

/**
 * TMDB poster/backdrop fallback for an AniList title that ships without cover
 * or banner art (same resolver the episode lists use). Result is cached per
 * title so repeated list loads never re-hit TMDB.
 */
async function tmdbAnimeArtworkCached(
  title?: string,
  year?: string | number | null,
): Promise<{ poster: string; backdrop: string } | null> {
  const q = (title || "").trim();
  if (!q) return null;
  const key = `${q}|${year ?? ""}`;
  const cached = animeTmdbArtCache.get(key);
  if (cached) return cached;
  const promise = (async (): Promise<{ poster: string; backdrop: string } | null> => {
    try {
      const search = await tmdb("/search/tv", { query: q });
      const results: any[] = search.results || [];
      if (!results.length) return null;
      const norm = (s: string) =>
        s
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, " ")
          .trim();
      const nq = norm(q);
      const wantYear = year ? String(year).slice(0, 4) : null;
      const yearOf = (r: any) => String(r.first_air_date || "").slice(0, 4);
      const best =
        results.find(
          (r: any) => norm(r.name || "") === nq && (!wantYear || yearOf(r) === wantYear),
        ) ||
        results.find((r: any) => norm(r.name || "") === nq) ||
        results.find(
          (r: any) => norm(r.original_name || "") === nq && (!wantYear || yearOf(r) === wantYear),
        ) ||
        results.find((r: any) => norm(r.original_name || "") === nq) ||
        results.find((r: any) => !wantYear || yearOf(r) === wantYear) ||
        results[0];
      if (!best?.id) return null;
      const d = await tmdb(`/tv/${best.id}`);
      const poster =
        POSTER_OVERRIDES[best.id] || (d?.poster_path ? img(d.poster_path, "w500") : "");
      const backdrop =
        POSTER_OVERRIDES[best.id] || (d?.backdrop_path ? img(d.backdrop_path, "w780") : "");
      return poster || backdrop ? { poster, backdrop } : null;
    } catch {
      return null;
    }
  })();
  animeTmdbArtCache.set(key, promise);
  return promise;
}

/** Canonical TMDB genre id → name map (movie + tv lists merged). */
export const TMDB_GENRE_NAMES: Record<number, string> = {
  12: "Adventure",
  14: "Fantasy",
  16: "Animation",
  18: "Drama",
  27: "Horror",
  28: "Action",
  35: "Comedy",
  36: "History",
  37: "Western",
  53: "Thriller",
  80: "Crime",
  99: "Documentary",
  878: "Sci-Fi",
  9648: "Mystery",
  10402: "Music",
  10749: "Romance",
  10751: "Family",
  10752: "War",
  10759: "Action",
  10762: "Kids",
  10763: "News",
  10764: "Reality",
  10765: "Sci-Fi",
  10766: "Soap",
  10767: "Talk",
  10768: "War",
  10770: "TV Movie",
};

/**
 * Hand-picked poster art, keyed by TMDB id. Used where the community's default
 * `poster_path` isn't the artwork we want on the card, so the exact image URL
 * is pinned here instead. Values must be full image URLs — they bypass `img()`
 * so a non-standard crop (e.g. `w500_and_h282_face`) survives untouched.
 */
export const POSTER_OVERRIDES: Record<number, string> = {
  // JoJo's Bizarre Adventure (2012 series). The 1993 OVA is deliberately left
  // alone — its own poster is already the cleanest one.
  45790:
    "https://xboxwire.thesourcemediaassets.com/sites/2/2022/09/JOJO_Horizontal_Key_art_19201080_JPG-e2f1d0277cda6fc138cc.jpg",
};

export const mapTmdb = (raw: any, type: "movie" | "tv"): MediaItem => {
  // Extract trailer key from videos if available
  const trailerKey = (() => {
    if (!raw.videos?.results) return undefined;
    const trailer = raw.videos.results.find(
      (v: any) => v.site === "YouTube" && v.type === "Trailer",
    );
    if (trailer) return trailer.key;
    // Fallback to any YouTube video
    const youtube = raw.videos.results.find((v: any) => v.site === "YouTube");
    return youtube?.key;
  })();

  // Prefer images with English title text embedded if available in the raw response
  const enBackdrop = raw.images?.backdrops?.find((b: any) => b.iso_639_1 === "en")?.file_path;
  const enPoster = raw.images?.posters?.find((p: any) => p.iso_639_1 === "en")?.file_path;
  const posterOverride = POSTER_OVERRIDES[raw.id];

  return {
    id: raw.id,
    type,
    title: raw.title || raw.name || "Untitled",
    overview: raw.overview || "",
    poster: posterOverride || img(enPoster || raw.poster_path, "w500"),
    backdrop: posterOverride || img(enBackdrop || raw.backdrop_path, "w780"),
    hasEmbeddedTitle: Boolean(posterOverride || enBackdrop || enPoster),
    year: (raw.release_date || raw.first_air_date || "").slice(0, 4),
    rating: raw.vote_average,
    genre_ids: raw.genre_ids,
    genres: Array.isArray(raw.genre_ids)
      ? raw.genre_ids.map((g: number) => TMDB_GENRE_NAMES[g]).filter(Boolean)
      : undefined,
    popularity: typeof raw.popularity === "number" ? raw.popularity : undefined,
    releaseDate: raw.release_date || raw.first_air_date || undefined,
    originalLanguage: typeof raw.original_language === "string" ? raw.original_language : undefined,
    origin_country: raw.origin_country,
    trailerKey,
  };
};

/** TMDB Japanese animation — anime is defined as genre 16 + original_language "ja". */
export const isTmdbJapaneseAnime = (item: MediaItem): boolean =>
  item.type !== "anime" &&
  item.originalLanguage === "ja" &&
  Array.isArray(item.genre_ids) &&
  item.genre_ids.includes(16);

/** Helper to add isAnime flag to TMDB items that match the anime definition. */
export const withAnimeFlag = (item: MediaItem): MediaItem => {
  const isAnime =
    item.originalLanguage === "ja" && Array.isArray(item.genre_ids) && item.genre_ids.includes(16);
  return { ...item, isAnime };
};

/** Anime blocklist - TMDB ids to hide (wrong matches, etc.) */
const ANIME_BLOCKLIST = new Set<number>([
  // Add any TMDB ids that should be hidden
]);

/** Base params for TMDB anime discovery: genre 16 (Animation) + Japanese language + minimum votes */
const ANIME_BASE_PARAMS = {
  with_genres: "16",
  with_original_language: "ja",
  "vote_count.gte": "50",
};

/** Helper for TMDB anime TV discovery */
export const tmdbAnimeTv = async (
  params: Record<string, string | number> = {},
): Promise<MediaItem[]> => {
  const j = await tmdb("/discover/tv", { ...ANIME_BASE_PARAMS, ...params });
  const items = (j.results || [])
    .map((r: any) => mapTmdb(r, "tv"))
    .map(withAnimeFlag)
    .filter((item: MediaItem) => !ANIME_BLOCKLIST.has(item.id));
  return items;
};

/** Helper for TMDB anime movie discovery */
export const tmdbAnimeMovie = async (
  params: Record<string, string | number> = {},
): Promise<MediaItem[]> => {
  const j = await tmdb("/discover/movie", { ...ANIME_BASE_PARAMS, ...params });
  const items = (j.results || [])
    .map((r: any) => mapTmdb(r, "movie"))
    .map(withAnimeFlag)
    .filter((item: MediaItem) => !ANIME_BLOCKLIST.has(item.id));
  return items;
};

/** Get current season start date for anime discovery */
export const getSeasonStart = (): string => {
  const month = new Date().getMonth();
  const year = new Date().getFullYear();
  let seasonStart: [number, number];

  if (month >= 2 && month <= 4) {
    // Spring: March 1
    seasonStart = [3, 1];
  } else if (month >= 5 && month <= 7) {
    // Summer: June 1
    seasonStart = [6, 1];
  } else if (month >= 8 && month <= 10) {
    // Fall: September 1
    seasonStart = [9, 1];
  } else {
    // Winter: January 1
    seasonStart = [1, 1];
  }

  const [startMonth, startDay] = seasonStart;
  const startYear = month === 11 ? year + 1 : year;
  return `${startYear}-${String(startMonth).padStart(2, "0")}-${String(startDay).padStart(2, "0")}`;
};

// ── AniList Helpers & Mapping ─────────────────────────────
const stripHtml = (value?: string | null) =>
  (value || "")
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim();

// AniList rate limiter - separate from general rate limiter
const anilistRateLimiter = {
  lastRequest: 0,
  minInterval: 500, // 500ms between AniList requests (more restrictive)
  async wait(): Promise<void> {
    const now = Date.now();
    const timeSinceLast = now - this.lastRequest;
    if (timeSinceLast < this.minInterval) {
      await new Promise((resolve) => setTimeout(resolve, this.minInterval - timeSinceLast));
    }
    this.lastRequest = Date.now();
  },
};

const anilist = async (query: string, variables: Record<string, any> = {}) =>
  cachedRequest(`ANILIST:${query}:${JSON.stringify(variables)}`, () =>
    anilistUncached(query, variables),
  );

const anilistUncached = async (query: string, variables: Record<string, any> = {}) => {
  await anilistRateLimiter.wait();

  const response = await fetch(ANILIST, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify({ query, variables }),
  });
  const json = await response.json();
  if (json.errors) {
    throw new Error(json.errors[0]?.message || "AniList API Error");
  }
  return json.data;
};

const mapAniList = (raw: any): MediaItem => {
  const title =
    raw.title?.english ||
    raw.title?.romaji ||
    raw.title?.native ||
    raw.title?.userPreferred ||
    "Untitled";
  const poster = raw.coverImage?.extraLarge || raw.coverImage?.large || "";
  const backdrop = raw.bannerImage || raw.coverImage?.extraLarge || poster;
  const releaseDate = raw.startDate
    ? [raw.startDate.year, raw.startDate.month, raw.startDate.day]
        .filter((value: number | null | undefined) => value != null)
        .map((value: number | null | undefined) => String(value).padStart(2, "0"))
        .join("-")
    : undefined;

  return {
    id: raw.id,
    type: "anime",
    title,
    overview: stripHtml(raw.description || ""),
    poster,
    backdrop,
    year: raw.startDate?.year ? String(raw.startDate.year) : undefined,
    rating: typeof raw.averageScore === "number" ? raw.averageScore / 10 : undefined,
    nextEpisodeDate: null,
    nextEpisodeSeason: null,
    trailerKey: raw.trailer?.id || undefined,
    popularity: typeof raw.popularity === "number" ? raw.popularity : undefined,
    genres: (raw.genres || []).filter(Boolean),
    studios: (raw.studios?.nodes || []).map((s: any) => s?.name).filter(Boolean),
    certification: raw.isAdult ? "R - 17+" : undefined,
    releaseDate,
    malId: typeof raw.idMal === "number" ? raw.idMal : undefined,
    themeColor: typeof raw.coverImage?.color === "string" ? raw.coverImage.color : undefined,
  };
};

const ANIME_MEDIA_QUERY = `
query ($page: Int, $perPage: Int, $sort: [MediaSort], $season: MediaSeason, $seasonYear: Int, $genre: String, $tag: String, $search: String) {
  Page(page: $page, perPage: $perPage) {
    media(type: ANIME, isAdult: false, sort: $sort, season: $season, seasonYear: $seasonYear, genre: $genre, tag: $tag, search: $search) {
      id
      idMal
      title {
        romaji
        english
        native
        userPreferred
      }
      description
      coverImage {
        extraLarge
        large
        color
      }
      bannerImage
      averageScore
      popularity
      genres
      studios {
        nodes {
          name
        }
      }
      startDate {
        year
        month
        day
      }
      trailer {
        id
        site
      }
      format
      episodes
      duration
      status
      isAdult
    }
  }
}
`;

const ANIME_DETAIL_QUERY = `
query ($id: Int) {
  Media(id: $id, type: ANIME) {
    id
    idMal
    title {
      romaji
      english
      native
      userPreferred
    }
    description
    coverImage {
      extraLarge
      large
      color
    }
    bannerImage
    averageScore
    popularity
    genres
    studios {
      edges {
        isMain
        node {
          name
          isAnimationStudio
        }
      }
      nodes {
        name
        isAnimationStudio
      }
    }
    startDate {
      year
      month
      day
    }
    endDate {
      year
      month
      day
    }
    season
    seasonYear
    source
    countryOfOrigin
    meanScore
    streamingEpisodes {
      title
      thumbnail
      url
      site
    }
    trailer {
      id
      site
    }
    format
    episodes
    nextAiringEpisode {
      episode
      airingAt
      timeUntilAiring
    }
    duration
    status
    isAdult
    characters(sort: [ROLE, RELEVANCE], perPage: 14) {
      edges {
        role
        node {
          id
          name { full }
          image { large medium }
        }
        voiceActors(language: JAPANESE) {
          name { full }
          image { large medium }
        }
      }
    }
    recommendations(sort: RATING_DESC, perPage: 20) {
      nodes {
        mediaRecommendation {
          id
          title { romaji english native userPreferred }
          description
          coverImage { extraLarge large color }
          bannerImage
          averageScore
          startDate { year }
          genres
          format
          episodes
          isAdult
        }
      }
    }
  }
}

`;

const ANIME_GENRE_NAMES: Record<number, string> = {
  1: "Action",
  2: "Adventure",
  4: "Comedy",
  8: "Drama",
  10: "Fantasy",
  22: "Romance",
  24: "Sci-Fi",
};

type AniListTitleMatch = { id: number; idMal?: number; score: number };

/** Shared title→AniList match used by findAniListIdByTitle / findMalIdByTitle. */
async function findBestAniListMatch(
  title: string,
  year?: string | number,
): Promise<AniListTitleMatch | null> {
  const q = (title || "").trim();
  if (!q) return null;
  try {
    const data = await anilist(ANIME_MEDIA_QUERY, {
      page: 1,
      perPage: 10,
      search: q,
      sort: ["POPULARITY_DESC"],
    });
    const list: any[] = data.Page?.media || [];
    if (!list.length) return null;
    const norm = (s: string) =>
      s
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, " ")
        .trim();
    const nq = norm(q);
    const yr = year ? Number(String(year).slice(0, 4)) : undefined;
    const scored = list
      .map((r) => {
        const titles = [r.title?.romaji, r.title?.english, r.title?.native, r.title?.userPreferred]
          .filter(Boolean)
          .map((t: string) => norm(t));
        let score = 0;
        if (titles.includes(nq)) score += 100;
        else if (titles.some((t) => t.startsWith(nq) || nq.startsWith(t))) score += 60;
        else if (titles.some((t) => t.includes(nq))) score += 30;
        const ry = r.startDate?.year;
        if (yr && ry && Math.abs(ry - yr) <= 1) score += 10;
        score += Math.min(20, Math.log10((r.popularity || 1) + 1) * 4);
        return {
          id: r.id as number,
          idMal: typeof r.idMal === "number" ? (r.idMal as number) : undefined,
          score,
        };
      })
      .sort((a, b) => b.score - a.score);
    return scored[0]?.score >= 30 ? scored[0] : null;
  } catch {
    return null;
  }
}

function buildFallbackAnimeDetail(anilistId: number) {
  return {
    id: anilistId,
    anilist_id: anilistId,
    mal_id: undefined as number | undefined,
    title: `Anime #${anilistId}`,
    title_english: undefined,
    synopsis: "Anime details are temporarily unavailable. Please try again in a moment.",
    images: {
      jpg: {
        large_image_url: "",
        image_url: "",
      },
    },
    trailer: {
      images: {
        maximum_image_url: "",
      },
      youtube_id: undefined,
    },
    episodes: 12,
    year: undefined,
    aired: undefined,
    status: undefined,
    score: undefined,
    duration: undefined,
    genres: [],
    studios: [],
    credits: {
      cast: [],
      crew: [],
    },
  };
}

function getCurrentSeason() {
  const month = new Date().getMonth();
  const year = new Date().getFullYear();
  let season: "WINTER" | "SPRING" | "SUMMER" | "FALL" = "WINTER";

  if (month >= 2 && month <= 4) season = "SPRING";
  else if (month >= 5 && month <= 7) season = "SUMMER";
  else if (month >= 8 && month <= 10) season = "FALL";

  return { season, year };
}

const computeNextBroadcastDate = (
  broadcast:
    | { day?: string | null; time?: string | null; timezone?: string | null }
    | null
    | undefined,
): string | null => {
  if (!broadcast?.day) return null;
  const DAY_MAP: Record<string, number> = {
    sundays: 0,
    mondays: 1,
    tuesdays: 2,
    wednesdays: 3,
    thursdays: 4,
    fridays: 5,
    saturdays: 6,
  };
  const targetDay = DAY_MAP[broadcast.day.toLowerCase()];
  if (targetDay === undefined) return null;
  const now = new Date();
  const currentDay = now.getDay();
  let daysAhead = targetDay - currentDay;
  if (daysAhead <= 0) daysAhead += 7;
  const next = new Date(now);
  next.setDate(now.getDate() + daysAhead);
  const yyyy = next.getFullYear();
  const mm = String(next.getMonth() + 1).padStart(2, "0");
  const dd = String(next.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
};

// List endpoints deliberately do NOT resolve trailer keys.
//
// A trailer key only ever comes from a per-title detail call, so enriching one
// 20-item shelf fired 20 extra TMDB requests. Fifteen shelves then meant a few
// hundred in-flight requests from a single page open — enough to exhaust the
// browser's socket pool and make individual shelves fail with "Failed to
// fetch". Every consumer that actually needs a trailer (the hero, the card
// hover preview, the title modal) fetches that one title's detail itself, so
// enriching the list was pure duplicated work.

const rawApi = {
  trending: async (window: "day" | "week" = "week"): Promise<MediaItem[]> => {
    if (isKidsProfile()) {
      const [m, t] = await Promise.all([
        tmdb(`/discover/movie`, { ...KID_MOVIE_DISCOVER, sort_by: "popularity.desc" }),
        tmdb(`/discover/tv`, { ...KID_TV_DISCOVER, sort_by: "popularity.desc" }),
      ]);
      const movies = (m.results || []).map((r: any) => mapTmdb(r, "movie"));
      const shows = (t.results || []).map((r: any) => mapTmdb(r, "tv"));
      const mixed: MediaItem[] = [];
      for (let i = 0; i < Math.max(movies.length, shows.length); i++) {
        if (movies[i]) mixed.push(movies[i]);
        if (shows[i]) mixed.push(shows[i]);
      }
      return mixed.slice(0, 20);
    }
    const j = await tmdb(`/trending/all/${window}`);
    const items = (j.results || [])
      .filter((r: any) => r.media_type === "movie" || r.media_type === "tv")
      .map((r: any) => mapTmdb(r, r.media_type));

    return items;
  },
  trendingPage: async (page = 1, window: "day" | "week" = "week"): Promise<MediaItem[]> => {
    const j = await tmdb(`/trending/all/${window}`, { page });
    const items = (j.results || [])
      .filter((r: any) => r.media_type === "movie" || r.media_type === "tv")
      .map((r: any) => mapTmdb(r, r.media_type));
    return items;
  },
  surpriseMeKeywordId: async (query: string): Promise<number | null> => {
    const normalizedQuery = query.trim().toLowerCase();
    if (!normalizedQuery) return null;
    const j = await tmdb("/search/keyword", { query: normalizedQuery });
    const results: { id?: number; name?: string }[] = j.results || [];
    const match =
      results.find((result) => result.name?.trim().toLowerCase() === normalizedQuery) ?? results[0];
    return typeof match?.id === "number" ? match.id : null;
  },
  surpriseMeDiscover: async (
    type: "movie" | "tv",
    options: SurpriseMeDiscoverOptions,
  ): Promise<MediaItem[]> => {
    const animeOnly = !!options.animeOnly;
    const animeGenreIds = options.genreIds?.filter((id) => id !== 16) ?? [];
    const genreFilter = animeOnly
      ? ["16", ...(animeGenreIds.length ? [animeGenreIds.join("|")] : [])].join(",")
      : options.genreIds?.join("|");
    const params: Record<string, string | number> = {
      page: options.page,
      sort_by: "popularity.desc",
      "vote_count.gte": 20,
      include_adult: "false",
      ...(genreFilter ? { with_genres: genreFilter } : {}),
      ...(options.keywordIds?.length ? { with_keywords: options.keywordIds.join("|") } : {}),
      ...(options.withoutGenreIds?.length
        ? { without_genres: options.withoutGenreIds.join("|") }
        : {}),
      ...(options.withoutKeywordIds?.length
        ? { without_keywords: options.withoutKeywordIds.join("|") }
        : {}),
      ...(options.ratingMin !== undefined ? { "vote_average.gte": options.ratingMin } : {}),
      ...(options.ratingMax !== undefined ? { "vote_average.lte": options.ratingMax } : {}),
      ...(options.runtimeMax !== undefined ? { "with_runtime.lte": options.runtimeMax } : {}),
      ...(options.familyFriendly
        ? {
            certification_country: "US",
            "certification.lte": type === "movie" ? "PG" : "TV-PG",
          }
        : {}),
      ...(animeOnly ? { with_original_language: "ja" } : {}),
      ...(options.releaseFrom
        ? {
            [type === "movie" ? "primary_release_date.gte" : "first_air_date.gte"]:
              options.releaseFrom,
          }
        : {}),
      ...(options.releaseTo
        ? {
            [type === "movie" ? "primary_release_date.lte" : "first_air_date.lte"]:
              options.releaseTo,
          }
        : {}),
    };
    const j = await tmdb(`/discover/${type}`, params);
    return (j.results || [])
      .map((raw: object) => mapTmdb(raw, type))
      .map(withAnimeFlag)
      .filter((item: MediaItem) => animeOnly === !!item.isAnime);
  },
  surpriseMeEpisodeCount: async (id: number): Promise<number | null> => {
    if (!Number.isFinite(id) || id <= 0) return null;
    const detail = await tmdb(`/tv/${id}`);
    return typeof detail.number_of_episodes === "number" ? detail.number_of_episodes : null;
  },
  /**
   * "Because you watched X" — recommendations for a single title, from TMDB's
   * own recommendation engine (with `similar` as a fallback). Anime runs down
   * the TV graph like any other show.
   */
  recommendations: async (type: MediaType, id: number): Promise<MediaItem[]> => {
    if (!Number.isFinite(id) || id <= 0) return [];
    // Anime items are TMDB TV/movie now, so a legacy "anime" type falls back to
    // the TV recommendation graph instead of the old AniList one.
    const kind = type === "movie" ? "movie" : "tv";
    try {
      const j = await tmdb(`/${kind}/${id}/recommendations`);
      let results: any[] = j.results || [];
      if (results.length < 5) {
        const sim = await tmdb(`/${kind}/${id}/similar`).catch(() => ({ results: [] }));
        results = [...results, ...(sim.results || [])];
      }
      const seen = new Set<number>();
      return results
        .filter((r: any) => r?.id && !seen.has(r.id) && (seen.add(r.id), true))
        .map((r: any) => mapTmdb(r, (r.media_type === "tv" ? "tv" : kind) as "movie" | "tv"));
    } catch {
      return [];
    }
  },
  popularMovies: async (page = 1) => {
    const j = isKidsProfile()
      ? await tmdb(`/discover/movie`, { ...KID_MOVIE_DISCOVER, sort_by: "popularity.desc", page })
      : await tmdb(`/movie/popular`, { page });
    const items = (j.results || []).map((r: any) => mapTmdb(r, "movie"));
    return items;
  },
  topMovies: async (page = 1) => {
    const j = isKidsProfile()
      ? await tmdb(`/discover/movie`, {
          ...KID_MOVIE_DISCOVER,
          sort_by: "vote_average.desc",
          "vote_count.gte": "500",
          page,
        })
      : await tmdb(`/movie/top_rated`, { page });
    const items = (j.results || [])
      .map((r: any) => mapTmdb(r, "movie"))
      .filter((item: MediaItem) => (item.rating || 0) >= 7.0);
    return items;
  },
  nowPlaying: async (page = 1) => {
    const j = isKidsProfile()
      ? await tmdb(`/discover/movie`, {
          ...KID_MOVIE_DISCOVER,
          sort_by: "primary_release_date.desc",
          page,
        })
      : await tmdb(`/movie/now_playing`, { page });
    const items = (j.results || []).map((r: any) => mapTmdb(r, "movie"));
    return items;
  },
  upcoming: async (page = 1) => {
    // Discover with a future-release window instead of /movie/upcoming: the
    // latter can return a stale/frozen result set (e.g. with a demo API key),
    // while discover reliably returns titles releasing from today onward.
    //
    // No rating floor: unreleased movies have no votes yet, so a hard 7.5
    // cutoff would empty the entire Coming Soon shelf. Popularity sort is a
    // better signal for unreleased titles than vote_average.
    const today = new Date().toISOString().slice(0, 10);
    const horizon = new Date(Date.now() + 730 * 86400000).toISOString().slice(0, 10);
    const j = isKidsProfile()
      ? await tmdb(`/discover/movie`, {
          ...KID_MOVIE_DISCOVER,
          sort_by: "popularity.desc",
          "primary_release_date.gte": today,
          "primary_release_date.lte": horizon,
          "vote_count.gte": "0",
          page,
        })
      : await tmdb(`/discover/movie`, {
          sort_by: "primary_release_date.asc",
          "primary_release_date.gte": today,
          "primary_release_date.lte": horizon,
          page,
        });
    return (j.results || []).map((r: any) => mapTmdb(r, "movie"));
  },
  upcomingFromMyList: async (titles: MediaItem[]): Promise<MediaItem[]> => {
    const listed = titles.filter(
      (item, index) =>
        titles.findIndex((other) => other.type === item.type && other.id === item.id) === index,
    );
    const tmdbTitles = listed.filter((item) => item.type !== "anime");
    const tmdbResults = await Promise.allSettled(
      tmdbTitles.map(async (item) => {
        const detail = await tmdb(`/${item.type}/${item.id}`, {
          append_to_response: item.type === "tv" ? "images" : "release_dates",
          include_image_language: "en,null",
        });
        const mapped = { ...item, ...mapTmdb(detail, item.type as "movie" | "tv") };
        if (item.type === "movie") {
          return { ...mapped, releaseDate: detail.release_date || mapped.releaseDate };
        }
        const next = detail.next_episode_to_air;
        const englishBackdrop = detail.images?.backdrops?.find(
          (image: TmdbImage) => image.iso_639_1 === "en" && image.file_path,
        )?.file_path;
        const englishPoster = detail.images?.posters?.find(
          (image: TmdbImage) => image.iso_639_1 === "en" && image.file_path,
        )?.file_path;
        return {
          ...mapped,
          backdrop: englishBackdrop ? img(englishBackdrop, "w780") : mapped.backdrop,
          poster: englishPoster ? img(englishPoster, "w500") : mapped.poster,
          releaseDate: detail.first_air_date || mapped.releaseDate,
          nextEpisodeDate: next?.air_date ?? null,
          nextEpisodeSeason: next?.season_number ?? null,
          nextEpisodeNumber: next?.episode_number ?? null,
          nextEpisodeName: next?.name ?? null,
          nextEpisodeStill: next?.still_path ? img(next.still_path, "w780") : null,
        } satisfies MediaItem;
      }),
    );
    const results: MediaItem[] = tmdbResults.flatMap((result, index) => {
      if (result.status === "fulfilled") return [result.value];
      console.warn(
        "[ww] My List upcoming title lookup failed",
        tmdbTitles[index]?.id,
        result.reason,
      );
      return [];
    });

    const animeIds = listed.filter((item) => item.type === "anime").map((item) => item.id);
    if (animeIds.length > 0) {
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      const weekEnd = new Date(today);
      weekEnd.setDate(weekEnd.getDate() + 7);
      const dateString = (timestamp: number) => {
        const date = new Date(timestamp * 1000);
        return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
      };
      const scheduleQuery = `
        query ($ids: [Int], $from: Int!, $to: Int!) {
          Page(perPage: 50) {
            media(id_in: $ids, type: ANIME, isAdult: false) {
              id
              title { english romaji userPreferred }
              coverImage { large }
              bannerImage
              airingSchedule(airingAt_greater: $from, airingAt_lesser: $to, sort: TIME) {
                nodes { airingAt episode }
              }
            }
          }
        }
      `;
      const animeReleases: MediaItem[] = [];
      try {
        for (let offset = 0; offset < animeIds.length; offset += 50) {
          const data = await anilist(scheduleQuery, {
            ids: animeIds.slice(offset, offset + 50),
            from: Math.floor(today.getTime() / 1000) - 1,
            to: Math.floor(weekEnd.getTime() / 1000),
          });
          for (const anime of data.Page?.media ?? []) {
            const episode = anime.airingSchedule?.nodes?.[0];
            if (!episode) continue;
            const item = listed.find((title) => title.type === "anime" && title.id === anime.id);
            if (!item) continue;
            const releaseDate = dateString(episode.airingAt);
            animeReleases.push({
              ...item,
              title:
                anime.title?.english ||
                anime.title?.romaji ||
                anime.title?.userPreferred ||
                item.title,
              poster: anime.coverImage?.large || item.poster,
              backdrop: anime.bannerImage || item.backdrop,
              releaseDate,
              nextEpisodeDate: releaseDate,
              nextEpisodeNumber: episode.episode,
              nextEpisodeName: `Episode ${episode.episode}`,
            });
          }
        }
      } catch (error) {
        console.warn("[ww] My List anime schedule lookup failed", error);
      }
      results.push(...animeReleases);
    }

    return filterKids(results);
  },
  popularTv: async (page = 1) => {
    const j = isKidsProfile()
      ? await tmdb(`/discover/tv`, { ...KID_TV_DISCOVER, sort_by: "popularity.desc", page })
      : await tmdb(`/tv/popular`, { page });
    const items = (j.results || [])
      .map((r: any) => mapTmdb(r, "tv"))
      .filter((item: MediaItem) => {
        // Filter out anime client-side using the anime definition
        const isAnime =
          item.originalLanguage === "ja" &&
          Array.isArray(item.genre_ids) &&
          item.genre_ids.includes(16);
        return !isAnime;
      });
    return items;
  },
  authWallMedia: async (): Promise<MediaItem[]> => {
    const [movies, tv, anime] = await Promise.allSettled([
      isKidsProfile()
        ? tmdb(`/discover/movie`, { ...KID_MOVIE_DISCOVER, sort_by: "popularity.desc", page: 1 })
        : tmdb(`/movie/popular`, { page: 1 }),
      isKidsProfile()
        ? tmdb(`/discover/tv`, { ...KID_TV_DISCOVER, sort_by: "popularity.desc", page: 1 })
        : tmdb(`/tv/popular`, { page: 1 }),
      tmdbAnimeTv({ page: 1, sort_by: "popularity.desc" }).then((items) =>
        isKidsProfile() ? items.filter((i) => (i.rating || 0) >= 7) : items,
      ),
    ]);
    const items: MediaItem[] = [];
    if (movies.status === "fulfilled") {
      items.push(...(movies.value.results || []).map((item: object) => mapTmdb(item, "movie")));
    }
    if (tv.status === "fulfilled") {
      items.push(...(tv.value.results || []).map((item: object) => mapTmdb(item, "tv")));
    }
    if (anime.status === "fulfilled") items.push(...anime.value);
    return items;
  },
  signupFeaturedMedia: async (): Promise<MediaItem[]> => {
    const [movies, tv, anime] = await Promise.allSettled([
      tmdb(`/movie/top_rated`, { page: 1 }),
      tmdb(`/tv/top_rated`, { page: 1 }),
      tmdbAnimeTv({ page: 1, sort_by: "popularity.desc" }),
    ]);
    const items: MediaItem[] = [];
    const movie = movies.status === "fulfilled" ? movies.value.results?.[0] : undefined;
    const show = tv.status === "fulfilled" ? tv.value.results?.[0] : undefined;
    const animeItem = anime.status === "fulfilled" ? anime.value[0] : undefined;
    if (movie) items.push(mapTmdb(movie, "movie"));
    if (show) items.push(mapTmdb(show, "tv"));
    if (animeItem) items.push(animeItem);
    return items;
  },
  topTv: async (page = 1) => {
    const j = isKidsProfile()
      ? await tmdb(`/discover/tv`, {
          ...KID_TV_DISCOVER,
          sort_by: "vote_average.desc",
          "vote_count.gte": "200",
          page,
        })
      : await tmdb(`/tv/top_rated`, { page });
    const items = (j.results || [])
      .map((r: any) => mapTmdb(r, "tv"))
      .filter((item: MediaItem) => {
        // Filter out anime client-side using the anime definition
        const isAnime =
          item.originalLanguage === "ja" &&
          Array.isArray(item.genre_ids) &&
          item.genre_ids.includes(16);
        const rating = item.rating || 0;
        return !isAnime && rating >= 7.0;
      });
    return items;
  },
  airingTv: async (page = 1): Promise<MediaItem[]> => {
    const list = isKidsProfile()
      ? await tmdb(`/discover/tv`, { ...KID_TV_DISCOVER, sort_by: "popularity.desc", page })
      : await tmdb(`/tv/on_the_air`, { page });
    const shows: any[] = list.results || [];
    const enriched = await Promise.allSettled(
      shows.map(async (show) => {
        try {
          const detail = await tmdb(`/tv/${show.id}`, {
            append_to_response: "images",
            include_image_language: "en,null",
          });
          const next = detail.next_episode_to_air;
          const last = detail.last_episode_to_air;
          const mapped = mapTmdb(show, "tv");
          const englishBackdrop = detail.images?.backdrops?.find(
            (image: TmdbImage) => image.iso_639_1 === "en" && image.file_path,
          )?.file_path;
          const englishPoster = detail.images?.posters?.find(
            (image: TmdbImage) => image.iso_639_1 === "en" && image.file_path,
          )?.file_path;
          return {
            ...mapped,
            backdrop: englishBackdrop ? img(englishBackdrop, "w780") : mapped.backdrop,
            poster: englishPoster ? img(englishPoster, "w500") : mapped.poster,
            nextEpisodeDate: next?.air_date ?? null,
            nextEpisodeSeason: next?.season_number ?? null,
            nextEpisodeNumber: next?.episode_number ?? null,
            nextEpisodeName: next?.name ?? null,
            nextEpisodeStill: next?.still_path ? img(next.still_path, "w780") : null,
            lastEpisodeDate: last?.air_date ?? null,
            lastEpisodeSeason: last?.season_number ?? null,
            lastEpisodeNumber: last?.episode_number ?? null,
            lastEpisodeTitle: last?.name ?? null,
          } satisfies MediaItem;
        } catch {
          return mapTmdb(show, "tv");
        }
      }),
    );
    const items = enriched
      .filter((r): r is PromiseFulfilledResult<MediaItem> => r.status === "fulfilled")
      .map((r) => r.value)
      .filter((item: MediaItem) => {
        // Filter out anime client-side using the anime definition
        const isAnime =
          item.originalLanguage === "ja" &&
          Array.isArray(item.genre_ids) &&
          item.genre_ids.includes(16);
        return !isAnime;
      });
    return items;
  },
  trackedTvEpisodes: async (ids: number[]): Promise<MediaItem[]> =>
    Promise.all(
      ids.map(async (id) => {
        const detail = await tmdb(`/tv/${id}`);
        const mapped = mapTmdb(detail, "tv");
        const last = detail.last_episode_to_air;
        return {
          ...mapped,
          lastEpisodeDate: last?.air_date ?? null,
          lastEpisodeSeason: last?.season_number ?? null,
          lastEpisodeNumber: last?.episode_number ?? null,
          lastEpisodeTitle: last?.name ?? null,
        };
      }),
    ),
  trackedAnimeEpisodes: async (ids: number[]): Promise<MediaItem[]> => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const since = Math.floor((today.getTime() - 86400000) / 1000);
    const query = `
      query ($id: Int!, $since: Int!) {
        Media(id: $id, type: ANIME) {
          id
          title { english romaji userPreferred }
          coverImage { large }
          bannerImage
          airingSchedule(notYetAired: false, airingAt_greater: $since, sort: TIME_DESC) {
            nodes { airingAt episode }
          }
        }
      }
    `;
    const results: Array<MediaItem | null> = await Promise.all(
      ids.map(async (id) => {
        const result = await anilist(query, { id, since });
        const anime = result.Media;
        const aired = anime?.airingSchedule?.nodes?.[0];
        if (!anime || !aired) return null;
        const airedDate = new Date(aired.airingAt * 1000);
        const formatDate = (date: Date) =>
          `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
        return {
          id: anime.id,
          type: "anime" as const,
          title:
            anime.title?.english ||
            anime.title?.romaji ||
            anime.title?.userPreferred ||
            `Anime ${anime.id}`,
          overview: "",
          poster: anime.coverImage?.large || "",
          backdrop: anime.bannerImage || anime.coverImage?.large || "",
          lastEpisodeDate: formatDate(airedDate),
          lastEpisodeNumber: aired.episode,
          lastEpisodeTitle: `Episode ${aired.episode}`,
        } satisfies MediaItem;
      }),
    );
    return results.filter((item): item is MediaItem => item !== null);
  },
  /**
   * Series premieres over the months ahead. `/tv/on_the_air` only carries the
   * 20 biggest currently-airing shows, so a title whose premiere date is in the
   * future (e.g. Avatar: Seven Havens, 2026-10-09) never reached the release
   * calendar at all. Discover by first-air-date window catches those.
   */
  tvPremieresPage: async (page = 1): Promise<MediaItem[]> => {
    const today = new Date().toISOString().slice(0, 10);
    const horizon = new Date(Date.now() + 730 * 86400000).toISOString().slice(0, 10);
    const kid = isKidsProfile();
    const result = await tmdb(`/discover/tv`, {
      ...(kid ? KID_TV_DISCOVER : {}),
      sort_by: "first_air_date.asc",
      "first_air_date.gte": today,
      "first_air_date.lte": horizon,
      page,
    });
    return (result.results || []).map((item: any) => mapTmdb(item, "tv"));
  },
  tvPremieres: async (pages = 2): Promise<MediaItem[]> => {
    const results = await Promise.all(
      Array.from({ length: pages }, (_, index) => rawApi.tvPremieresPage(index + 1)),
    );
    return results.flat();
  },
  animePremieres: async (page = 1): Promise<MediaItem[]> => {
    const today = new Date().toISOString().slice(0, 10);
    const horizon = new Date(Date.now() + 730 * 86400000).toISOString().slice(0, 10);
    return filterKids(
      await tmdbAnimeTv({
        page,
        sort_by: "first_air_date.asc",
        "first_air_date.gte": today,
        "first_air_date.lte": horizon,
        ...(isKidsProfile()
          ? {
              without_genres: "27,53,80,10752,10768,37,10763,10764,10766,10767",
              include_adult: "false",
            }
          : {}),
      }),
    );
  },
  airingTvPage: async (page = 1): Promise<MediaItem[]> => {
    const list = isKidsProfile()
      ? await tmdb(`/discover/tv`, { ...KID_TV_DISCOVER, sort_by: "popularity.desc", page })
      : await tmdb(`/tv/on_the_air`, { page });
    const items = (list.results || []).map((r: any) => mapTmdb(r, "tv"));
    return items;
  },
  // HALLOWEEN — genreId also accepts a comma list ("35,27") for AND filters.
  byGenre: async (type: "movie" | "tv", genreId: number | string, page = 1) => {
    const endpoint = type === "movie" ? "/discover/movie" : "/discover/tv";
    const kid = isKidsProfile();
    const j = await tmdb(endpoint, {
      with_genres: genreId,
      page,
      // A Kids profile must not get adult rows back from discover: drop the
      // blocked genres and restrict certification at the source too, so the
      // row stays populated instead of being emptied client-side.
      ...(kid
        ? {
            without_genres:
              type === "movie"
                ? "27,53,80,10752,37,10763,10764,10766,10767"
                : "27,53,80,10752,10768,37,10763,10764,10766,10767",
            include_adult: "false",
            ...(type === "movie" ? { certification_country: "US", "certification.lte": "PG" } : {}),
          }
        : {}),
    });
    const items = (j.results || [])
      .map((r: any) => mapTmdb(r, type))
      .filter((item: MediaItem) => {
        // Filter out anime for TV client-side using the anime definition
        if (type === "tv") {
          const isAnime =
            item.originalLanguage === "ja" &&
            Array.isArray(item.genre_ids) &&
            item.genre_ids.includes(16);
          if (isAnime) return false;
        }
        return true;
      });
    // Final Kids gate — every other list runs through it, genre rows must too.
    return filterKids(items);
  },

  // Discover movies or shows by a TMDB keyword.
  byKeyword: async (
    type: "movie" | "tv",
    keywordId: number,
    page = 1,
    options: {
      sortBy?: "popularity.desc" | "vote_average.desc";
      minVoteCount?: number;
      releaseDateLte?: string;
    } = {},
  ) => {
    const endpoint = type === "movie" ? "/discover/movie" : "/discover/tv";
    const j = await tmdb(endpoint, {
      with_keywords: keywordId,
      page,
      ...(options.sortBy ? { sort_by: options.sortBy } : {}),
      ...(options.minVoteCount ? { "vote_count.gte": options.minVoteCount } : {}),
      ...(type === "movie" && options.releaseDateLte
        ? { "primary_release_date.lte": options.releaseDateLte }
        : {}),
    });
    const items = (j.results || []).map((r: any) => mapTmdb(r, type));
    return filterKids(items);
  },

  detail: async (type: "movie" | "tv", id: number) => {
    return tmdb(`/${type}/${id}`, {
      append_to_response:
        type === "movie"
          ? "videos,credits,recommendations,similar,images,external_ids,release_dates"
          : "videos,credits,recommendations,similar,images,external_ids,content_ratings",
      include_image_language: "en,null",
      include_video_language: "en,null,ja",
    });
  },
  /** Every film in a movie franchise, oldest first; undated (unreleased) ones last. */
  collection: async (id: number): Promise<MediaItem[]> => {
    const j = await tmdb(`/collection/${id}`);
    const parts = [...(j.parts || [])].sort((a: any, b: any) =>
      (a.release_date || "9999").localeCompare(b.release_date || "9999"),
    );
    return filterKids(parts.map((r: any) => mapTmdb(r, "movie")));
  },
  externalIds: async (type: "movie" | "tv", id: number) => {
    return tmdb(`/${type}/${id}/external_ids`);
  },
  images: async (type: "movie" | "tv", id: number) => {
    return tmdb(`/${type}/${id}/images`, { include_image_language: "en,null" });
  },
  cardArt: requestCardArt,
  /**
   * YouTube/TMDB video clips for a title. This is the reliable trailer source
   * for anime, which third-party trailer catalogues (KinoCheck) don't index —
   * the TMDB id is all we need to resolve a YouTube key.
   *
   * `include_video_language` matters: the proxy forces `language=en-US`, and
   * TMDB then returns ONLY English-tagged videos. Many official trailers are
   * tagged with no language (null) or the original language (ja), so without
   * this the list shrinks to one or two videos — and when those happen to be
   * region-locked, the title shows "not available in your country".
   */
  videos: async (type: "movie" | "tv", id: number) => {
    return tmdb(`/${type}/${id}/videos`, { include_video_language: "en,null,ja" });
  },
  /**
   * AniList hands out no title artwork — covers are textless and banners are
   * scene stills — so match the anime on TMDB by title and reuse its images:
   * the wordmark for the logo overlay, plus the English-tagged backdrop, which
   * is the variant with the title text already baked in.
   */
  animeArtwork: async (
    title: string,
    year?: number | string | null,
  ): Promise<AnimeArtwork | null> => {
    const query = (title || "").trim();
    if (!query) return null;

    try {
      const norm = (v: string) => v.toLowerCase().replace(/[^a-z0-9]/g, "");
      const target = norm(query);
      const isAnimation = (r: any) => Array.isArray(r.genre_ids) && r.genre_ids.includes(16);

      const fetchAndScore = async (q: string) => {
        const s = await tmdb(`/search/multi`, { query: q, include_adult: "false" });
        const results: any[] = (s.results || []).filter(
          (r: any) => r.media_type === "tv" || r.media_type === "movie",
        );
        if (!results.length) return [];

        // If at least one candidate is animated, discard the live-action ones.
        const animated = results.filter(isAnimation);
        const pool = animated.length ? animated : results;

        return pool.map((r) => {
          const name = norm(r.name || r.title || "");
          const originalName = norm(r.original_name || r.original_title || "");
          const date: string = r.first_air_date || r.release_date || "";
          let score = 0;

          if (name === target || originalName === target) score += 20;
          else if (name.includes(target) || target.includes(name)) score += 10;
          else if (originalName.includes(target) || target.includes(originalName)) score += 10;

          if (year && date.startsWith(String(year).slice(0, 4))) score += 5;
          if ((r.original_language || "") === "ja") score += 5;
          if (isAnimation(r)) score += 15;
          if (r.media_type === "tv") score += 5; // Anime are mostly TV series

          return { r, score };
        });
      };

      let scored = await fetchAndScore(query);

      // If we didn't find a strong animated match and the title has a colon/dash,
      // try searching for the main franchise title (e.g. "JoJo's Bizarre Adventure").
      const hasSubtitle = query.includes(":") || query.includes("-");
      const hasStrongMatch = scored.some((s) => s.score > 25 && isAnimation(s.r));

      if (hasSubtitle && !hasStrongMatch) {
        const prefix = query.split(/[:\-]/)[0].trim();
        if (prefix && prefix.length > 3) {
          const prefixScored = await fetchAndScore(prefix);
          scored = [...scored, ...prefixScored];
        }
      }

      if (!scored.length) return null;

      const best = scored.sort((a, b) => b.score - a.score)[0]?.r;
      if (!best) return null;

      const imgs = await tmdb(`/${best.media_type}/${best.id}/images`, {
        include_image_language: "en,null",
      });
      const logos: any[] = imgs.logos || [];
      // Score with the same wordmark picker the movie/TV hero uses — the old
      // "first en logo wins" grabbed boxy title-treatment tiles (aspect ~1),
      // which most consumers reject, leaving those titles logo-less.
      const path =
        pickTitleLogoUrl(logos)?.replace("https://image.tmdb.org/t/p/w500", "") ||
        logos[0]?.file_path;
      // Titled artwork is language-tagged, textless art is null — so the English
      // entry is the backdrop that already reads as scene + wordmark.
      const backdrops: any[] = imgs.backdrops || [];
      const enBackdrop = backdrops.find((b: any) => b.iso_639_1 === "en" && b.file_path)?.file_path;
      // Textless fallback from the same response. A TMDB backdrop is a true 16:9
      // frame at high resolution, so it survives a landscape card far better than
      // AniList's banner, which is very wide and gets cropped to a slit.
      const plainBackdrop = backdrops.find((b: any) => b.file_path)?.file_path;
      return {
        logo: path ? `${IMG}/w500${path}` : null,
        backdrop: enBackdrop ? `${IMG}/w780${enBackdrop}` : null,
        plainBackdrop: plainBackdrop ? `${IMG}/w780${plainBackdrop}` : null,
      };
    } catch {
      return null;
    }
  },
  /** Extra filter metadata (studios + age certification) for a TMDB title. */
  titleMeta: async (
    type: "movie" | "tv",
    id: number,
  ): Promise<{
    studios: string[];
    certification: string;
    genres: string[];
    networks: string[];
    /** True once a US digital/physical release exists — used to label HD vs CAM. */
    hasDigitalRelease: boolean;
  }> => {
    const j = await tmdb(`/${type}/${id}`, {
      append_to_response:
        (type === "movie" ? "release_dates" : "content_ratings") + ",watch/providers",
    });
    const studios = (j.production_companies || []).map((c: any) => c?.name).filter(Boolean);
    const genres = (j.genres || []).map((g: any) => g?.name).filter(Boolean);
    const networks = ((j["watch/providers"]?.results?.US?.flatrate as any[]) || [])
      .map((p: any) => p?.provider_name)
      .filter(Boolean);
    let certification = "";
    let hasDigitalRelease = type !== "movie";
    if (type === "movie") {
      const us = (j.release_dates?.results || []).find((r: any) => r.iso_3166_1 === "US");
      const usDates: any[] = us?.release_dates || [];
      certification = usDates.map((r: any) => r.certification).find((c: string) => !!c) || "";
      // TMDB release types: 4 = Digital, 5 = Physical. Anything already out
      // counts as a home release for the HD/CAM badge.
      const now = Date.now();
      hasDigitalRelease = usDates.some(
        (r: any) =>
          (r?.type === 4 || r?.type === 5) &&
          !!r?.release_date &&
          new Date(r.release_date).getTime() <= now,
      );
    } else {
      const us = (j.content_ratings?.results || []).find((r: any) => r.iso_3166_1 === "US");
      certification = us?.rating || "";
    }
    return { studios, certification, genres, networks, hasDigitalRelease };
  },
  tvSeason: async (id: number, season: number) => {
    return tmdb(`/tv/${id}/season/${season}`);
  },
  searchMulti: async (query: string, page = 1): Promise<MediaItem[]> => {
    if (!query.trim()) return [];
    const j = await tmdb(`/search/multi`, { query, page });
    return (j.results || [])
      .filter((r: any) => r.media_type === "movie" || r.media_type === "tv")
      .map((r: any) => mapTmdb(r, r.media_type));
  },

  // ── Anime via TMDB API ──────────────────────────────
  // Anime definition: genre_ids includes 16 and original_language is "ja"
  // Anime TV uses /discover/tv, anime movies use /discover/movie

  topAnime: async (page = 1): Promise<MediaItem[]> => {
    // Top rated anime: sort by vote_average with minimum 500 votes
    const j = isKidsProfile()
      ? await tmdbAnimeTv({
          page,
          sort_by: "vote_average.desc",
          "vote_count.gte": "500",
          without_genres: "27,53,80,10752,10768,37,10763,10764,10766,10767",
          include_adult: "false",
        })
      : await tmdbAnimeTv({
          page,
          sort_by: "vote_average.desc",
          "vote_count.gte": "500",
        });
    return filterKids(j);
  },

  seasonalAnime: async (page = 1): Promise<MediaItem[]> => {
    // New this season: first_air_date from season start to today
    const seasonStart = getSeasonStart();
    const today = new Date().toISOString().slice(0, 10);
    const items = await tmdbAnimeTv({
      page,
      "first_air_date.gte": seasonStart,
      "first_air_date.lte": today,
      sort_by: "popularity.desc",
      ...(isKidsProfile()
        ? {
            without_genres: "27,53,80,10752,10768,37,10763,10764,10766,10767",
            include_adult: "false",
          }
        : {}),
    });
    return filterKids(items);
  },

  animeByGenre: async (genreId: number, page = 1): Promise<MediaItem[]> => {
    // Genre-based anime: combine genre 16 with the requested genre
    // TMDB genre IDs: 10759 (Action & Adventure), 10765 (Sci-Fi & Fantasy),
    // 35 (Comedy), 18 (Drama), 9648 (Mystery)
    const items = await tmdbAnimeTv({
      page,
      with_genres: `16,${genreId}`,
      sort_by: "popularity.desc",
      ...(isKidsProfile()
        ? {
            without_genres: "27,53,80,10752,10768,37,10763,10764,10766,10767",
            include_adult: "false",
          }
        : {}),
    });
    return filterKids(items);
  },

  searchAnime: async (query: string): Promise<MediaItem[]> => {
    if (!query.trim()) return [];
    // Search both TV and movie endpoints, merge results
    const [tvResults, movieResults] = await Promise.allSettled([
      tmdb("/search/tv", { query, include_adult: "false" }),
      tmdb("/search/movie", { query, include_adult: "false" }),
    ]);

    const items: MediaItem[] = [];

    if (tvResults.status === "fulfilled") {
      const tv = (tvResults.value.results || [])
        .map((r: any) => mapTmdb(r, "tv"))
        .map(withAnimeFlag)
        .filter((item: MediaItem) => item.isAnime && !ANIME_BLOCKLIST.has(item.id));
      items.push(...tv);
    }

    if (movieResults.status === "fulfilled") {
      const movies = (movieResults.value.results || [])
        .map((r: any) => mapTmdb(r, "movie"))
        .map(withAnimeFlag)
        .filter((item: MediaItem) => item.isAnime && !ANIME_BLOCKLIST.has(item.id));
      items.push(...movies);
    }

    // Sort by popularity, then apply Kids gate
    return filterKids(items.sort((a, b) => (b.popularity || 0) - (a.popularity || 0)));
  },

  popularAnime: async (page = 1): Promise<MediaItem[]> => {
    // Popular right now: sort by popularity, air_date from today-120d
    const today = new Date();
    const past120d = new Date(today.getTime() - 120 * 24 * 60 * 60 * 1000)
      .toISOString()
      .slice(0, 10);
    const items = await tmdbAnimeTv({
      page,
      sort_by: "popularity.desc",
      "air_date.gte": past120d,
      ...(isKidsProfile()
        ? {
            without_genres: "27,53,80,10752,10768,37,10763,10764,10766,10767",
            include_adult: "false",
          }
        : {}),
    });
    return filterKids(items);
  },

  /** Fetch anime by TMDB genre combination (for genre rows) */
  animeByGenreCombo: async (genreCombo: string, page = 1): Promise<MediaItem[]> => {
    const items = await tmdbAnimeTv({
      page,
      with_genres: genreCombo,
      sort_by: "popularity.desc",
      ...(isKidsProfile()
        ? {
            without_genres: "27,53,80,10752,10768,37,10763,10764,10766,10767",
            include_adult: "false",
          }
        : {}),
    });
    return filterKids(items);
  },

  /** Anime movies only */
  animeMovies: async (page = 1): Promise<MediaItem[]> => {
    const items = await tmdbAnimeMovie({
      page,
      sort_by: "popularity.desc",
      ...(isKidsProfile()
        ? {
            without_genres: "27,53,80,10752,10768,37,10763,10764,10766,10767",
            include_adult: "false",
          }
        : {}),
    });
    return filterKids(items);
  },

  // Anime that have an official trailer. We use these to spice up the home Hero rotation.
  heroAnime: async (): Promise<MediaItem[]> => {
    const items = await tmdbAnimeTv({
      page: 1,
      sort_by: "popularity.desc",
      ...(isKidsProfile()
        ? {
            without_genres: "27,53,80,10752,10768,37,10763,10764,10766,10767",
            include_adult: "false",
          }
        : {}),
    });
    // Filter for items with backdrops, then apply Kids gate
    return filterKids(items.filter((a: MediaItem) => !!a.backdrop).slice(0, 5));
  },

  byCompany: async (companyId: number): Promise<MediaItem[]> => {
    const movieJ = await tmdb(`/discover/movie`, {
      with_companies: companyId,
      sort_by: "popularity.desc",
      page: 1,
    }).catch(() => ({ results: [] }));
    const tvJ = await tmdb(`/discover/tv`, {
      with_companies: companyId,
      sort_by: "popularity.desc",
      page: 1,
    }).catch(() => ({ results: [] }));
    const movies = (movieJ.results || []).map((r: any) => mapTmdb(r, "movie"));
    const shows = (tvJ.results || []).map((r: any) => mapTmdb(r, "tv"));
    const merged: MediaItem[] = [];
    const maxLen = Math.max(movies.length, shows.length);
    for (let i = 0; i < maxLen && merged.length < 20; i++) {
      if (movies[i]) merged.push(movies[i]);
      if (shows[i]) merged.push(shows[i]);
    }
    return merged;
  },
  findAniListIdByTitle: async (title: string, year?: string | number): Promise<number | null> => {
    const match = await findBestAniListMatch(title, year);
    return match?.id ?? null;
  },
  findMalIdByTitle: async (title: string, year?: string | number): Promise<number | null> => {
    const match = await findBestAniListMatch(title, year);
    return match?.idMal ?? null;
  },
  /** Resolve MyAnimeList id for embed hosts that literally need `/mal/{id}`. */
  findRealMalIdByTitle: async (title: string, year?: string | number): Promise<number | null> => {
    const match = await findBestAniListMatch(title, year);
    return match?.idMal ?? null;
  },
  animeDetail: async (anilistId: number) => {
    if (!Number.isFinite(anilistId) || anilistId <= 0) return null;

    try {
      const data = await anilist(ANIME_DETAIL_QUERY, { id: anilistId });
      const raw = data.Media;
      if (!raw) return null;

      return {
        id: raw.id,
        anilist_id: raw.id,
        mal_id: typeof raw.idMal === "number" ? raw.idMal : undefined,
        title:
          raw.title?.english || raw.title?.romaji || raw.title?.native || raw.title?.userPreferred,
        title_english: raw.title?.english,
        synopsis: stripHtml(raw.description || ""),
        images: {
          jpg: {
            large_image_url: raw.coverImage?.extraLarge || raw.coverImage?.large || "",
            image_url: raw.coverImage?.large || "",
          },
        },
        trailer: {
          images: {
            maximum_image_url: raw.bannerImage || raw.coverImage?.extraLarge || "",
          },
          youtube_id: raw.trailer?.id || undefined,
        },
        // Ongoing shows (One Piece, etc.) have `episodes: null` on AniList —
        // fall back to the aired count derived from the next airing episode.
        episodes:
          raw.episodes ??
          (typeof raw.nextAiringEpisode?.episode === "number"
            ? Math.max(raw.nextAiringEpisode.episode - 1, 1)
            : 12),
        year: raw.startDate?.year ? String(raw.startDate.year) : undefined,
        aired: raw.startDate
          ? {
              from: raw.startDate.year
                ? `${raw.startDate.year}-${String(raw.startDate.month || 1).padStart(2, "0")}-${String(raw.startDate.day || 1).padStart(2, "0")}`
                : undefined,
            }
          : undefined,
        status: raw.status,
        score: typeof raw.averageScore === "number" ? raw.averageScore / 10 : undefined,
        mean_score: typeof raw.meanScore === "number" ? raw.meanScore / 10 : undefined,
        rating_source: "anilist" as const,
        duration: raw.duration,
        genres: (raw.genres || []).map((name: string) => ({ name })),
        studios: (raw.studios?.nodes || []).map((s: any) => s.name),
        animation_studios: (raw.studios?.nodes || [])
          .filter((s: any) => s?.isAnimationStudio)
          .map((s: any) => s.name),
        producers: (raw.studios?.nodes || [])
          .filter((s: any) => s && !s.isAnimationStudio)
          .map((s: any) => s.name),
        anime_season: raw.season ? String(raw.season).toLowerCase() : undefined,
        season_year: raw.seasonYear ?? undefined,
        source_material: raw.source
          ? String(raw.source).replace(/_/g, " ").toLowerCase()
          : undefined,
        country: raw.countryOfOrigin || undefined,
        end_date: raw.endDate?.year
          ? `${raw.endDate.year}-${String(raw.endDate.month || 1).padStart(2, "0")}-${String(raw.endDate.day || 1).padStart(2, "0")}`
          : undefined,
        nextAiringEpisode: raw.nextAiringEpisode
          ? {
              episode: raw.nextAiringEpisode.episode,
              airingAt: raw.nextAiringEpisode.airingAt,
              timeUntilAiring: raw.nextAiringEpisode.timeUntilAiring,
            }
          : undefined,
        streamingEpisodes: (raw.streamingEpisodes || []).map((e: any) => ({
          title: e?.title || "",
          thumbnail: e?.thumbnail || "",
          url: e?.url || "",
          site: e?.site || "",
        })),
        credits: {
          cast: (raw.characters?.edges || []).map((e: any, i: number) => ({
            id: e?.node?.id ?? i,
            name: e?.voiceActors?.[0]?.name?.full || e?.node?.name?.full || "",
            character: e?.node?.name?.full || "",
            profile_path: null,
            profile_url:
              e?.voiceActors?.[0]?.image?.large ||
              e?.node?.image?.large ||
              e?.node?.image?.medium ||
              "",
          })),
          crew: [],
        },
        recommendations: {
          results: (raw.recommendations?.nodes || [])
            .map((n: any) => n?.mediaRecommendation)
            .filter((m: any) => m && m.isAdult !== true)
            .map(mapAniList),
        },
      };
    } catch {
      return buildFallbackAnimeDetail(anilistId);
    }
  },

  /**
   * Resolve an IMDB ID (tt-prefixed) for an anime title via TMDB.
   * Flow: search TMDB TV by title → pick best match → fetch external_ids.
   * Results are cached for the session so repeated modal opens are instant.
   */
  findImdbId: async (title: string): Promise<string | null> => {
    const q = (title || "").trim();
    if (!q) return null;

    // Session-level cache (module scope)
    const cache = (api as any).__imdbCache as Map<string, string | null> | undefined;
    const map = cache ?? ((api as any).__imdbCache = new Map<string, string | null>());
    if (map.has(q)) return map.get(q)!;

    const norm = (s: string) =>
      s
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, " ")
        .trim();
    const nq = norm(q);

    let result: string | null = null;
    try {
      const search = await tmdb("/search/multi", { query: q, include_adult: "false" });
      const results: any[] = search.results || [];
      if (!results.length) {
        map.set(q, null);
        return null;
      }

      const candidates = results
        .filter((r: any) => r.media_type === "movie" || r.media_type === "tv")
        .map((r: any) => ({
          id: r.id,
          media_type: r.media_type,
          name: r.name || r.title || "",
          original_name: (r as any).original_name || "",
          original_title: r.original_title || "",
        }))
        .sort((a, b) => {
          const aMatch =
            norm(a.name) === nq || norm(a.original_title) === nq || norm(a.original_name) === nq;
          const bMatch =
            norm(b.name) === nq || norm(b.original_title) === nq || norm(b.original_name) === nq;
          return (aMatch ? 0 : 1) - (bMatch ? 0 : 1);
        });

      const best = candidates[0];
      if (!best?.id) {
        map.set(q, null);
        return null;
      }

      const ext = await tmdb(`/${best.media_type}/${best.id}/external_ids`);
      result = ext.imdb_id || null;
    } catch {
      result = null;
    }

    map.set(q, result);
    return result;
  },

  findKitsuId: async (title: string): Promise<string | null> => {
    const q = (title || "").trim();
    if (!q) return null;
    const cache =
      ((api as any).__kitsuIdCache as Map<string, string | null>) ||
      ((api as any).__kitsuIdCache = new Map<string, string | null>());
    if (cache.has(q)) return cache.get(q)!;
    try {
      const search = await fetch(
        `https://kitsu.io/api/edge/anime?filter[text]=${encodeURIComponent(q)}&page[limit]=1`,
      );
      if (!search.ok) {
        cache.set(q, null);
        return null;
      }
      const payload = await search.json();
      const id = payload?.data?.[0]?.id ? String(payload.data[0].id) : null;
      cache.set(q, id);
      return id;
    } catch {
      cache.set(q, null);
      return null;
    }
  },

  findImdbIdForAnime: async (title: string, year?: string | number): Promise<string | null> => {
    const q = (title || "").trim();
    if (!q) return null;
    const wantedYear = year ? String(year).slice(0, 4) : "";

    // Session-level cache (module scope)
    const cache = (api as any).__imdbCache as Map<string, string | null> | undefined;
    const map = cache ?? ((api as any).__imdbCache = new Map<string, string | null>());
    const cacheKey = `${q}|${wantedYear}`;
    if (map.has(cacheKey)) return map.get(cacheKey)!;

    try {
      // Step 1 — find the TMDB TV id for this anime title
      const search = await tmdb("/search/tv", { query: q });
      const results: any[] = search.results || [];
      if (!results.length) {
        map.set(cacheKey, null);
        return null;
      }

      const norm = (s: string) =>
        s
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, " ")
          .trim();
      const nq = norm(q);

      const exact = results.filter(
        (r: any) => norm(r.name || "") === nq || norm(r.original_name || "") === nq,
      );
      // Do not associate a different show just because it was the first
      // search result; incorrect IMDb matches can corrupt episode completion.
      const best =
        (wantedYear &&
          exact.find((r: any) => String(r.first_air_date || "").slice(0, 4) === wantedYear)) ||
        exact[0];

      if (!best?.id) {
        map.set(cacheKey, null);
        return null;
      }

      // Step 2 — fetch external_ids to get the IMDB id
      const ext = await tmdb(`/tv/${best.id}/external_ids`);
      const imdbId: string | null = ext.imdb_id || null;
      map.set(cacheKey, imdbId);
      return imdbId;
    } catch {
      map.set(cacheKey, null);
      return null;
    }
  },

  /** Best-matching TMDB TV id for an anime title (session-cached). */
  resolveTmdbTvForAnime: async (
    title: string,
    year?: string | number | null,
  ): Promise<number | null> => {
    const q = (title || "").trim();
    if (!q) return null;
    const key = `${q}${year ? `|${String(year).slice(0, 4)}` : ""}`;
    const cache =
      ((api as any).__tmdbTvCache as Map<string, number | null>) ||
      ((api as any).__tmdbTvCache = new Map<string, number | null>());
    if (cache.has(key)) return cache.get(key)!;
    const trySet = (v: number | null) => {
      cache.set(key, v);
      return v;
    };
    try {
      const search = await tmdb("/search/tv", { query: q } as any);
      const results: any[] = search.results || [];
      if (!results.length) return trySet(null);
      const norm = (s: string) =>
        s
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, " ")
          .trim();
      const nq = norm(q);
      const wantYear = year ? String(year).slice(0, 4) : null;
      const yearOf = (r: any) => String(r.first_air_date || "").slice(0, 4);
      const best =
        results.find(
          (r: any) => norm(r.name || "") === nq && (!wantYear || yearOf(r) === wantYear),
        ) ||
        results.find((r: any) => norm(r.name || "") === nq) ||
        results.find(
          (r: any) => norm(r.original_name || "") === nq && (!wantYear || yearOf(r) === wantYear),
        ) ||
        results.find((r: any) => norm(r.original_name || "") === nq) ||
        results.find((r: any) => !wantYear || yearOf(r) === wantYear) ||
        results[0];
      return trySet(best?.id || null);
    } catch {
      return trySet(null);
    }
  },

  /**
   * Build a { globalEpisodeNumber → still URL } map for an anime series using
   * TMDB per-season episode data. TMDB numbers long-running shows globally
   * (One Piece season 21 = episodes 892–1088) but restarts numbering at 1 for
   * most seasonal anime, so the numbering style is detected from the fetched
   * seasons. Result is session-cached per series id.
   */
  tmdbAnimeEpisodeStills: async (
    tmdbTvId: number | null | undefined,
  ): Promise<Record<number, TmdbEpisodeArt>> => {
    if (!tmdbTvId) return {};
    const cache =
      ((api as any).__tmdbStillsCache as Map<number, Promise<Record<number, TmdbEpisodeArt>>>) ||
      ((api as any).__tmdbStillsCache = new Map<number, Promise<Record<number, TmdbEpisodeArt>>>());
    const inFlight = cache.get(tmdbTvId);
    if (inFlight) return inFlight;

    const promise = (async () => {
      const out: Record<number, TmdbEpisodeArt> = {};
      try {
        const show = await tmdb(`/tv/${tmdbTvId}`);
        const seasons: any[] = (show.seasons || [])
          .filter((s: any) => s.season_number > 0 && (s.episode_count || 0) > 0)
          .sort((a: any, b: any) => a.season_number - b.season_number);
        if (!seasons.length) return out;

        // Expected starting global episode of each season under per-season numbering.
        const starts: number[] = [];
        let running = 0;
        for (const s of seasons) {
          starts.push(running + 1);
          running += s.episode_count || 0;
        }

        const fetched: any[] = await Promise.all(
          seasons.map((s) => tmdb(`/tv/${tmdbTvId}/season/${s.season_number}`)),
        );

        // Detect numbering style: if later seasons begin near where per-season
        // numbering predicts, the series restarts per season; if they begin near
        // their global number (One Piece S21 = EP 892), episodes are global.
        let globalVotes = 0;
        let localVotes = 0;
        fetched.forEach((seasonData: any, i: number) => {
          if (i === 0) return; // first season is ambiguous
          const eps: any[] = (seasonData.episodes || []).sort(
            (a: any, b: any) => a.episode_number - b.episode_number,
          );
          const first = eps[0];
          if (!first) return;
          const d = Math.abs(first.episode_number - starts[i]);
          if (d <= 3) globalVotes++;
          else localVotes++;
        });
        // A later season starting near its cumulative offset means the API
        // restarts episode numbers per season; only the opposite pattern is
        // globally numbered (for example, long-running One Piece seasons).
        const globalNumbering = localVotes > globalVotes;

        fetched.forEach((seasonData: any, i: number) => {
          const eps: any[] = (seasonData.episodes || []).sort(
            (a: any, b: any) => a.episode_number - b.episode_number,
          );
          const base = globalNumbering ? 0 : starts[i] - 1;
          for (const e of eps) {
            const global = base + e.episode_number;
            if (global < 1) continue;
            const existing: TmdbEpisodeArt = out[global] || { title: "", overview: "", still: "" };
            if (!existing.title && e?.name) existing.title = e.name;
            if (!existing.overview && e?.overview) existing.overview = e.overview;
            if (!existing.still && e?.still_path) existing.still = img(e.still_path, "w300");
            out[global] = existing;
          }
        });
      } catch {
        /* TMDB unavailable — leave map empty, UI keeps placeholders */
      }
      return out;
    })();

    cache.set(tmdbTvId, promise);
    return promise;
  },
};

/**
 * Kids gate: every list-returning api method is filtered through the Kids
 * profile rules, so a Kids profile only ever sees child-appropriate titles.
 */
const withKidsFilter = <T extends Record<string, any>>(source: T): T => {
  const out: Record<string, any> = {};
  for (const [key, value] of Object.entries(source)) {
    out[key] =
      typeof value === "function"
        ? async (...args: any[]) => {
            const result = await value(...args);
            return Array.isArray(result) ? filterKids(result as MediaItem[]) : result;
          }
        : value;
  }
  return out as T;
};

export const api = withKidsFilter(rawApi);

// ── Streaming Providers ──────────────────────────────────────────────────────
export type ProviderId = string;

export interface StreamProvider {
  id: ProviderId;
  name: string;
  subtitle?: string;
  tier: 1 | 2 | 3;
  movie: (tmdbId: number) => string;
  tv: (tmdbId: number, season: number, episode: number) => string;
}

/** VidVault supports Movies and TV Shows (not anime-only). */
// 4KHDHub detail-page URL builder — mirrors the vidvault.to helper shape.
export function khdhubUrl(
  type: "movie" | "tv",
  id: string | number,
  opts?: { season?: number; episode?: number },
): string {
  const numericId = String(id);
  const tail = type === "tv" ? `/${opts?.season ?? 1}/${opts?.episode ?? 1}` : "";
  return `https://4khdhub.one/${type}/${numericId}${tail}`;
}

export function vidVaultUrl(
  type: "movie" | "tv",
  id: number | string,
  opts: { season?: number; episode?: number } = {},
) {
  // VidVault URLs have no /embed/ or /download/ prefix — just /movie/ or /tv/
  return type === "movie"
    ? `https://vidvault.ru/movie/${id}`
    : `https://vidvault.ru/tv/${id}/${opts.season ?? 1}/${opts.episode ?? 1}`;
}

/**
 * 02MovieDownloader download API.
 * Movies: https://02moviedownloader.site/api/download/movie/{tmdbId}
 * TV / Anime: https://02moviedownloader.site/api/download/tv/{id}/{season}/{episode}
 */
export function zeroTwoMoviesUrl(
  type: "movie" | "tv" | "anime",
  id: number | string,
  opts: { season?: number; episode?: number } = {},
) {
  if (type === "movie") {
    return `https://02moviedownloader.site/api/download/movie/${id}`;
  }
  return `https://02moviedownloader.site/api/download/tv/${id}/${opts.season ?? 1}/${opts.episode ?? 1}`;
}

const ALLOWED_MOVIE_TV_PROVIDER_IDS = new Set<string>([
  "bingr",
  "nflixmovies",
  "vidrift",
  "vidbolt",
  "filmu",
  "peachify",
  "videasy",
  "111movies",
  "vidcore",
  "vidking",
  "vidsrcme_su",
  "cinesrc",
  "vidsrcin",
]);

const VR_BRAND = "brand=WatchWave&brandColor=e50914";

// Leave Vidrift's native controls untouched; WatchWave adds no player skin.
const ALL_PROVIDERS: StreamProvider[] = [
  {
    id: "bingr",
    name: "WatchWave",
    subtitle: "Fast · Reliable",
    tier: 1,
    movie: (id) => `https://bingr.one/watch/movie/${id}`,
    tv: (id, s, e) => `https://bingr.one/watch/tv/${id}/${s}/${e}`,
  },
  {
    id: "vidrift",
    name: "Vidrift",
    subtitle: "Ad free · Clean · Reliable",
    tier: 1,
    movie: (id) => {
      // embed.vidrift.net per the Vidrift embed docs. No sandbox attribute —
      // a sandboxed iframe cannot play.
      return `https://embed.vidrift.net/embed/movie/${id}`;
    },
    tv: (id, s, e) => `https://embed.vidrift.net/embed/tv/${id}/${s}/${e}`,
  },
  {
    id: "vidbolt",
    name: "Vidbolt",
    tier: 1,
    movie: (id) => `https://vidbolt.pro/movie/${id}?theme=e50914&autoPlay=true&audio=english`,
    tv: (id, s, e) =>
      `https://vidbolt.pro/tv/${id}/${s}/${e}?theme=e50914&autoPlay=true&audio=english`,
  },
  {
    id: "peachify",
    name: "Peachify",
    subtitle: "1 popup · Fast · Good for new eps",
    tier: 1,
    movie: (id) =>
      `https://peachify.pro/embed/movie/${id}?dub=English&sub=English&autoNext=30&server=iron`,
    tv: (id, s, e) =>
      `https://peachify.pro/embed/tv/${id}/${s}/${e}?dub=English&sub=English&autoNext=30&server=iron`,
  },
  {
    id: "filmu",
    name: "Filmu",
    tier: 1,
    movie: (id) => `https://embed.filmu.in/movie/${id}`,
    tv: (id, s, e) => `https://embed.filmu.in/tv/${id}/${s}/${e}`,
  },
  {
    id: "videasy",
    name: "Videasy",
    tier: 1,
    movie: (id) => `https://player.videasy.net/movie/${id}`,
    tv: (id, s, e) => `https://player.videasy.net/tv/${id}/${s}/${e}`,
  },
  {
    id: "111movies",
    name: "111Movies",
    tier: 1,
    movie: (id) => `https://111movies.com/movie/${id}`,
    tv: (id, s, e) => `https://111movies.com/tv/${id}/${s}/${e}`,
  },
  {
    id: "vidcore",
    name: "VidCore",
    tier: 1,
    movie: (id) => `https://vidcore.org/embed/movie/${id}`,
    tv: (id, s, e) => `https://vidcore.org/embed/tv/${id}/${s}/${e}`,
  },
  {
    id: "vidking",
    name: "VidKing",
    tier: 2,
    movie: (id) => `https://www.vidking.net/embed/movie/${id}?color=e50914&autoPlay=true`,
    tv: (id, s, e) =>
      `https://www.vidking.net/embed/tv/${id}/${s}/${e}?color=e50914&autoPlay=true&nextEpisode=true&episodeSelector=true`,
  },
  {
    id: "vidsrcme_su",
    name: "VidSrcMe.su",
    tier: 3,
    movie: (id) => `https://vidsrcme.su/embed/movie?tmdb=${id}`,
    tv: (id, s, e) => `https://vidsrcme.su/embed/tv?tmdb=${id}&season=${s}&episode=${e}`,
  },
  {
    id: "cinesrc",
    name: "CineSrc",
    tier: 1,
    movie: (id) => `https://cinesrc.st/embed/movie/${id}`,
    tv: (id, s, e) => `https://cinesrc.st/embed/tv/${id}?s=${s}&e=${e}`,
  },
  {
    id: "vidsrcin",
    name: "VidSrc.in",
    tier: 2,
    movie: (id) => `https://vidsrc.in/embed/movie/${id}`,
    tv: (id, s, e) => `https://vidsrc.in/embed/tv/${id}/${s}/${e}`,
  },
  {
    id: "nflixmovies",
    name: "NflixMovies",
    subtitle: "Last resort",
    tier: 3,
    movie: (id) =>
      `https://nflixmovies.app/embed/movie/${id}?brand=WatchWave&color=e50914&autoPlay=true`,
    tv: (id, s, e) =>
      `https://nflixmovies.app/embed/tv/${id}/${s}/${e}?brand=WatchWave&color=e50914&autoPlay=true`,
  },
];

// All playback uses Vidrift; do not silently switch to another embed.
export const PROVIDERS: StreamProvider[] = ALL_PROVIDERS.filter(
  (provider) => provider.id === "vidrift",
);

// ── Anime Providers ────────────────────────────────────────────────────────
export interface AnimeProvider {
  id: string;
  name: string;
  subtitle?: string;
  // title is optional but REQUIRED in practice for autoembed_anime — always pass it
  url: (
    id: number,
    episode: number,
    dub?: boolean,
    season?: number,
    title?: string,
    anilistId?: number,
  ) => string;
}

export const slugifyTitle = (title: string): string =>
  title
    .toLowerCase()
    .replace(/[''`]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

export const autoembedAnimeUrl = (title: string, episode: number): string =>
  `https://anime.autoembed.cc/embed/${slugifyTitle(title)}-episode-${episode}`;

const ALL_ANIME_PROVIDERS: AnimeProvider[] = [
  {
    id: "vidrift",
    name: "Vidrift",
    subtitle: "Ad free · Clean · Reliable",
    url: (id, e, d, _s, _t, anilistId) =>
      `https://embed.vidrift.net/embed/anilist/${anilistId ?? id}/${e}${d ? "?dub=1" : ""}`,
  },
  {
    id: "megaplay",
    name: "MegaPlay",
    url: (id, e, d, _s, _t, anilistId) =>
      `https://megaplay.buzz/stream/ani/${anilistId ?? id}/${e}/${d ? "dub" : "sub"}`,
  },
  {
    id: "vidbolt",
    name: "VidVault",
    subtitle: "Netflix Team · Reliable",
    url: (id, e, _d, _s, _t, anilistId) =>
      `https://vidbolt.pro/anime/${anilistId ?? id}/${e}?theme=e50914&autoPlay=true&audio=english&idType=mal`,
  },
  {
    id: "filmu_anime",
    name: "WatchWave 2",
    url: (id, e, _d, s) => `https://embed.filmu.in/anime/${id}/${s ?? 1}/${e}`,
  },
  {
    id: "animepahe",
    name: "AnimePahe",
    url: (id, e, d, _s, _t, anilistId) =>
      `https://vidnest.fun/animepahe/${anilistId ?? id}/${e}/${d ? "dub" : "sub"}`,
  },
  {
    id: "bingr",
    name: "WatchWave",
    subtitle: "Fast · Reliable",
    url: (id, e, _d, _s, _t, anilistId) => `https://bingr.one/watch/anime/${anilistId ?? id}/${e}`,
  },
];

export const ANIME_PROVIDERS: AnimeProvider[] = ALL_ANIME_PROVIDERS.filter(
  (provider) => provider.id === "vidrift",
);

export const vidsrc = {
  movie: (tmdbId: number) => PROVIDERS.find((p) => p.id === "vidrift")!.movie(tmdbId),
  tv: (tmdbId: number, season: number, episode: number) =>
    PROVIDERS.find((p) => p.id === "vidrift")!.tv(tmdbId, season, episode),
  anime: (anilistId: number, episode: number = 1, dub = false, season = 1, title?: string) =>
    ANIME_PROVIDERS.find((p) => p.id === "vidrift")!.url(
      anilistId,
      episode,
      dub,
      season,
      title,
      anilistId,
    ),
};

const START_TIME_PROVIDERS = new Set<string>([
  "nflixmovies",
  "vidrift",
  "vidbolt",
  "filmu",
  "filmu_anime",
  "peachify",
  "cinemaos",
  "videasy",
  "megaplay",
  "vidking",
  "cinesrc",
  "vidsrcin",
  "vidsrcme_su",
  "bingr",
]);

export const providerSupportsSeek = (id: string): boolean => START_TIME_PROVIDERS.has(id);

export function withStartTime(url: string, providerId: string, seconds: number): string {
  if (!seconds || seconds < 5) return url;
  if (!providerSupportsSeek(providerId)) return url;
  const sec = Math.floor(seconds);
  const sep = url.includes("?") ? "&" : "?";
  // Vidrift resumes via the documented vidrift:resume postMessage handshake in
  // PlayerOverlay, NOT a URL param — its validated-param list has no startAt,
  // and unknown params are ignored server-side anyway. Keep its URL clean.
  if (providerId === "vidrift") return url;
  // Peachify, Vidbolt, and CinemaOS use `startAt`.
  // NflixMovies uses `progress` param for resume.
  if (providerId === "nflixmovies") return `${url}${sep}progress=${sec}`;
  if (providerId === "peachify" || providerId === "vidbolt" || providerId === "cinemaos")
    return `${url}${sep}startAt=${sec}`;
  // CineSrc and VidSrc.in use `t`.
  return `${url}${sep}t=${sec}`;
}
