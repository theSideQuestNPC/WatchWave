// =============================================================
// collections.ts
// Registry powering the "Explore All" link on every Row. Each key maps to a
// human title plus a page fetcher for the lazy-loaded grid at /browse/$key.
// =============================================================

import { api, tmdbAnimeTv, type MediaItem } from "@/lib/api";
import { filterKids, isKidsProfile } from "@/lib/kidsMode";

export type Collection = {
  title: string;
  fetchPage: (page: number) => Promise<MediaItem[]>;
};

function dedupe(items: MediaItem[]): MediaItem[] {
  const seen = new Set<string>();
  const out: MediaItem[] = [];
  for (const i of items) {
    const k = `${i.type}-${i.id}`;
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(i);
  }
  return out;
}

const STATIC: Record<string, Collection> = {
  trending: { title: "Trending Now", fetchPage: (p) => api.trendingPage(p) },
  popularMovies: { title: "Popular Movies", fetchPage: (p) => api.popularMovies(p) },
  topMovies: { title: "Critically Acclaimed Films", fetchPage: (p) => api.topMovies(p) },
  nowPlaying: { title: "New Wave", fetchPage: (p) => api.nowPlaying(p) },
  upcoming: { title: "Coming Soon", fetchPage: (p) => api.upcoming(p) },
  popularTv: { title: "Popular TV Shows", fetchPage: (p) => api.popularTv(p) },
  topTv: { title: "Top Rated TV Shows", fetchPage: (p) => api.topTv(p) },
  airingTv: { title: "Airing Now", fetchPage: (p) => api.airingTvPage(p) },
  topAnime: { title: "Top Anime of All Time", fetchPage: (p) => api.topAnime(p) },
  popularAnime: { title: "Most Popular Anime", fetchPage: (p) => api.popularAnime(p) },
  seasonalAnime: {
    title: "This Season's Anime",
    fetchPage: (p) => (p === 1 ? api.seasonalAnime().then(dedupe) : Promise.resolve([])),
  },
};

const TMDB_GENRE_LABELS: Record<number, string> = {
  16: "Animation",
  18: "Drama",
  27: "Horror",
  28: "Action",
  35: "Comedy",
  53: "Thriller",
  80: "Crime",
  878: "Sci-Fi",
  9648: "Mystery",
  10749: "Romance",
  10759: "Action & Adventure",
  10764: "Reality",
  10765: "Sci-Fi & Fantasy",
};

/** Resolve a collection key into a title + fetcher, or null when unknown. */
export function resolveCollection(key: string): Collection | null {
  if (STATIC[key]) return STATIC[key];

  const tmdbGenre = /^(movie|tv)-g-(\d+)$/.exec(key);
  if (tmdbGenre) {
    const type = tmdbGenre[1] as "movie" | "tv";
    const id = Number(tmdbGenre[2]);
    const label = TMDB_GENRE_LABELS[id] ?? "Genre";
    return {
      title: `${label} ${type === "movie" ? "Movies" : "TV Shows"}`,
      fetchPage: (page) => api.byGenre(type, id, page),
    };
  }

  const animeGenre = /^anime-g-(.+)$/.exec(key);
  if (animeGenre) {
    // Genre combo as built by the anime page, e.g. "16,10759".
    const combo = decodeURIComponent(animeGenre[1]);
    const parts = combo.split(",");
    const label = TMDB_GENRE_LABELS[Number(parts[parts.length - 1])] ?? "Genre";
    return {
      title: `${label} Anime`,
      fetchPage: (page) =>
        tmdbAnimeTv({
          page,
          with_genres: combo,
          sort_by: "popularity.desc",
          ...(isKidsProfile()
            ? {
                without_genres: "27,53,80,10752,10768,37,10763,10764,10766,10767",
                include_adult: "false",
              }
            : {}),
        }).then(filterKids),
    };
  }

  return null;
}
