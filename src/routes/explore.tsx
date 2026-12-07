import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@/lib/dataFetch";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { ArrowUpRight } from "lucide-react";
import { api, mapTmdb, tmdbAnimeTv, type MediaItem } from "@/lib/api";
import { MediaCard } from "@/components/MediaCard";
import { RowSkeleton, ErrorMessage } from "@/components/Skeletons";
import { EmptyState } from "@/components/states/EmptyState";
import { useCardStyle } from "@/lib/cardStyle";
import { filterKids } from "@/lib/kidsMode";
import {
  CATEGORY_CATALOG,
  categoryCanPaginate,
  fetchCategoryMedia,
  FRANCHISE_CATEGORIES,
  getCategoryCardTextColor,
  subcardsFor,
  type BrandCategory,
  type MediaCategory,
} from "@/lib/categories";
import { consumeReturnTarget, markReturnTarget, useRestoreScrollPoint } from "@/lib/navReturn";

const IMG = "https://image.tmdb.org/t/p";

// Section headings use the same face as the standard rows (Row.tsx) so the
// franchise grids don't read as a different system. Not "var(--font-display)".
const NF_FONT = '"League Spartan Variable", "Inter Variable", system-ui, sans-serif';
const rowTitleStyle: CSSProperties = {
  fontFamily: NF_FONT,
  fontWeight: 500,
  fontSize: "clamp(1.35rem, 2vw, 1.75rem)",
  color: "#ffffff",
  letterSpacing: "0.01em",
  textTransform: "none",
  lineHeight: 1.25,
  margin: 0,
};

export const Route = createFileRoute("/explore")({
  ssr: false,
  component: ExplorePage,
  head: () => ({ meta: [{ title: "Explore Genres — WatchWave" },
      { name: "description", content: "Explore movie, TV and anime genres on WatchWave." },
      { property: "og:title", content: "Explore Genres — WatchWave" },
      { property: "og:description", content: "Explore movie, TV and anime genres on WatchWave." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ] }),
});

interface GenreCard {
  id: number;
  name: string;
  tint: string;
  backdrop: string;
  /** Optional TMDB keyword IDs for curated categories (bypass genre-based fetch) */
  keywords?: number[];
}

const ALL_GENRES: GenreCard[] = [
  {
    id: 10749,
    name: "Romance",
    tint: "rgba(200,40,60,0.40)",
    backdrop: "/xnHVX37XZEp33hhCbYlQFq7ux1J.jpg",
  },
  {
    id: 18,
    name: "Drama",
    tint: "rgba(0,100,110,0.40)",
    backdrop: "/8ZTVqvKDQ8emSGUEMjsS4yHAwrp.jpg",
  },
  {
    id: 10751,
    name: "Family",
    tint: "rgba(150,100,30,0.40)",
    backdrop: "/eCynaAOgYYiw5yN5lBwz3IxqvaW.jpg",
  },
  {
    id: 10764,
    name: "Reality",
    tint: "rgba(30,80,140,0.40)",
    backdrop: "/hmEbQB5UlcwobldcSDNlLZiUnmA.jpg",
  },
  {
    id: 35,
    name: "Comedy",
    tint: "rgba(200,100,0,0.40)",
    backdrop: "/iuRVt8tFiXDPGgzavhuSa3QHRxD.jpg",
  },
  {
    id: 9648,
    name: "Mystery",
    tint: "rgba(70,0,90,0.45)",
    backdrop: "/85g84VtSf9tu1A9JqqruXEHspb7.jpg",
  },
  {
    id: 28,
    name: "Action",
    tint: "rgba(160,15,15,0.40)",
    backdrop: "/9FE5eD92WfVCiivM9Pq9GVSrlWk.jpg",
  },
  {
    id: 53,
    name: "Thriller",
    tint: "rgba(50,50,50,0.50)",
    backdrop: "/iWak7wT0j6ycCc8lKr4NBz9c7n5.jpg",
  },
  {
    id: 80,
    name: "Crime",
    tint: "rgba(15,30,80,0.45)",
    backdrop: "/tSPT36ZKlP2WVHJLM4cQPLSzv3b.jpg",
  },
  {
    id: 27,
    name: "Horror",
    tint: "rgba(90,0,0,0.50)",
    backdrop: "/gJbTXKNTL6O7r7PzF6ZRkJGBlPp.jpg",
  },
  {
    id: 14,
    name: "Fantasy",
    tint: "rgba(80,15,120,0.40)",
    backdrop: "/2u7zbn8EudG6kLlBzUYqP8RyFU4.jpg",
  },
  {
    id: 12,
    name: "Adventure",
    tint: "rgba(0,80,60,0.40)",
    backdrop: "/o7LzVmlOSYc3EspyVMC9bsTTARc.jpg",
  },
  {
    id: 878,
    name: "Sci-Fi",
    tint: "rgba(0,50,130,0.40)",
    backdrop: "/vgnoBSVzWAV9sNQUORaDGvDp7wx.jpg",
  },
  {
    id: 16,
    name: "Animation",
    tint: "rgba(20,100,50,0.40)",
    backdrop: "/dyJvKsNs2KP8qQnAXbRwDjblViy.jpg",
  },
  {
    id: 99,
    name: "Documentary",
    tint: "rgba(50,50,15,0.40)",
    backdrop: "/qmRUwosX4BsCj6QanpBYScLl3Sp.jpg",
  },
  {
    id: 10759,
    name: "Action & Adventure",
    tint: "rgba(120,30,0,0.40)",
    backdrop: "/yUiXA68FfQeA8cRBhd0Ao0jIRZt.jpg",
  },
  {
    id: 10768,
    name: "War & Politics",
    tint: "rgba(45,40,25,0.45)",
    backdrop: "/1m1c5gIWWkb1FEC9lzsoXHhhs7b.jpg",
  },
  {
    id: 10762,
    name: "Kids",
    tint: "rgba(0,90,150,0.40)",
    backdrop: "/8sSKdEmlmqF4kJUd28SqthXC4yZ.jpg",
  },
  {
    id: 10402,
    name: "Music",
    tint: "rgba(130,20,80,0.40)",
    backdrop: "/mLyW3UTgi2lsMdtueYODcfAB9Ku.jpg",
  },
  {
    id: 36,
    name: "History",
    tint: "rgba(80,60,20,0.45)",
    backdrop: "/lgBZlJ1LHQel5nneNQMoesmvc7l.jpg",
  },
  {
    id: 37,
    name: "Western",
    tint: "rgba(120,70,20,0.45)",
    backdrop: "/uVOw766bNqwSXSsTQLX0lekZ7Bu.jpg",
  },
  {
    id: 10752,
    name: "War",
    tint: "rgba(40,40,30,0.50)",
    backdrop: "/bdD39MpSVhKjxarTxLSfX6baoMP.jpg",
  },
  {
    id: 10770,
    name: "TV Movie",
    tint: "rgba(40,20,80,0.40)",
    backdrop: "/tsRy63Mu5cu8etL1X7ZLyf7UP1M.jpg",
  },
  // Anime-specific genres
  {
    id: 90001,
    name: "Shonen",
    tint: "rgba(200,50,30,0.45)",
    backdrop: "/rqbCbjB19amtOtFQbb3K2lgm2zv.jpg",
  },
  {
    id: 90002,
    name: "Seinen",
    tint: "rgba(30,30,60,0.50)",
    backdrop: "/A4PHx94G7mvM3b8vsDJ5HEaQ6uv.jpg",
  },
  {
    id: 90003,
    name: "Ecchi",
    tint: "rgba(180,30,80,0.45)",
    backdrop: "/ol0H2DGp4ifBHA4JDlCpwJWxnY2.jpg",
  },
  {
    id: 90004,
    name: "Josei",
    tint: "rgba(160,60,100,0.45)",
    backdrop: "/qD211Hb5XwFxrszzBBe5EUYJerh.jpg",
  },
  {
    id: 90005,
    name: "Isekai",
    tint: "rgba(60,20,120,0.45)",
    backdrop: "/2NNKYsWXoO9w8fMctWX7utqyh95.jpg",
  },
  {
    id: 90006,
    name: "Mecha",
    tint: "rgba(20,60,80,0.50)",
    backdrop: "/49fzLedFVKgGgFChLMuulDJBY1c.jpg",
  },
  {
    id: 90007,
    name: "Slice of Life",
    tint: "rgba(60,100,40,0.40)",
    backdrop: "/1RgPyOhN4DRs225BGTlHJqCudII.jpg",
  },
  // Curated vibe categories (keyword-based, no TMDB genre ID)
  {
    id: 91001,
    name: "Superhero",
    tint: "rgba(20,50,150,0.40)",
    backdrop: "/fn4n6uOYcB6Uh89nbNPoU2w80RV.jpg",
    keywords: [9715],
  },
  {
    id: 91002,
    name: "Sports",
    tint: "rgba(20,120,60,0.40)",
    backdrop: "/bacOuUnRBoAO1NjMfsAGX2EKRrS.jpg",
    keywords: [6075],
  },
  {
    id: 91003,
    name: "Martial Arts",
    tint: "rgba(140,15,15,0.45)",
    backdrop: "/wzfTG1obTazlGXiIcfRIviBZ1QU.jpg",
    keywords: [779],
  },
  {
    id: 91004,
    name: "Heist",
    tint: "rgba(10,20,60,0.50)",
    backdrop: "/79DCmGXL8elS9bjRlwo9TgRfsu9.jpg",
    keywords: [10051],
  },
  {
    id: 91005,
    name: "Coming of Age",
    tint: "rgba(100,60,20,0.40)",
    backdrop: "/suaEOtk1N1sgg2MTM7oZd2cfVp3.jpg",
    keywords: [10683],
  },
  {
    id: 91006,
    name: "Religion & Faith",
    tint: "rgba(120,100,30,0.45)",
    backdrop: "/4840rkbpsiuow5ew155oVKcqJwj.jpg",
    keywords: [11001, 6150, 3036, 14765, 6157],
  },
  {
    id: 91007,
    name: "Disaster",
    tint: "rgba(60,30,10,0.50)",
    backdrop: "/5V6jAFS0Q49SI07qjyFRMYlbfR9.jpg",
    keywords: [10617],
  },
  {
    id: 91008,
    name: "Psychological",
    tint: "rgba(40,0,60,0.50)",
    backdrop: "/tlm8UkiQsitc8rSuIAscQDCnP8d.jpg",
    keywords: [272553, 12565],
  },
];

/**
 * Anime genre combos for TMDB `/discover/tv` (anime = genre 16 + ja + votes).
 * One or more extra genre ids on top of 16, comma-joined. null = show no anime
 * row for this genre.
 */
const ANIME_GENRE_MAP: Record<number, string | null> = {
  28: "16,10759", // Action → Action & Adventure
  12: "16,10759", // Adventure → Action & Adventure
  35: "16,35", // Comedy
  18: "16,18", // Drama
  14: "16,10765", // Fantasy → Sci-Fi & Fantasy
  10749: "16,18", // Romance (TV has no romance genre) → Drama
  878: "16,10765", // Sci-Fi → Sci-Fi & Fantasy
  9648: "16,9648", // Mystery
  53: "16,9648", // Thriller → Mystery
  27: "16,9648", // Horror (TV has no horror genre) → Mystery
  // Below — NO anime for these genres
  80: null, // Crime — very few anime
  16: null, // Animation — not an anime genre category
  99: null, // Documentary
  10751: null, // Family
  10762: null, // Kids
  10764: null, // Reality
  10402: null, // Music
  36: null, // History
  37: null, // Western
  10752: null, // War
  10768: null, // War & Politics
  10770: null, // TV Movie
  10759: "16,10759", // Action & Adventure (TV genre)
  // Anime-specific genres — these only show anime content, no TMDB movies/TV
  90001: "16,10759", // Shonen → Action & Adventure
  90002: "16,18", // Seinen → Drama
  90003: "16,35", // Ecchi → Comedy
  90004: "16,18", // Josei → Drama
  90005: "16,10765", // Isekai → Sci-Fi & Fantasy
  90006: "16,10765", // Mecha → Sci-Fi & Fantasy
  90007: "16,35", // Slice of Life → Comedy
};

/** TMDB TV uses different genre IDs than movies for some genres */
const TV_GENRE_MAP: Record<number, number> = {
  28: 10759,
  12: 10759,
  878: 10765,
  14: 10765,
  10752: 10768,
  10768: 10768,
  10402: 10402,
  10751: 10751,
  10762: 10762,
  10764: 10764,
  10770: 10770,
};

/** Round-robin interleave multiple arrays */
function interleave<T>(...arrays: T[][]): T[] {
  const result: T[] = [];
  const maxLen = Math.max(...arrays.map((a) => a.length));
  for (let i = 0; i < maxLen; i++) {
    for (const arr of arrays) {
      if (i < arr.length) result.push(arr[i]);
    }
  }
  return result;
}

/** Deduplicate items by type+id */
function dedup(items: MediaItem[]): MediaItem[] {
  const seen = new Set<string>();
  return items.filter((item) => {
    const key = `${item.type}-${item.id}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/**
 * Filter items to only those where the requested genre is the PRIMARY genre
 * (first element in genre_ids). This ensures a Comedy-Action hybrid shows
 * in Action, not Comedy.
 */
function filterByPrimaryGenre(items: MediaItem[], genreId: number): MediaItem[] {
  return items.filter((item) => {
    const ids = (item as any).genre_ids as number[] | undefined;
    if (!ids || ids.length === 0) return true; // keep if no genre info
    return ids[0] === genreId;
  });
}

// Catalogue grids. Column counts climb slowly with the viewport — a 16:9 card
// needs ~300px to stay readable, so capping density per breakpoint keeps the
// wall scannable instead of packed. Tighter gutters than the home rows, same
// rounded corners.
const CARD_GRID_HORIZONTAL =
  "grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-5 gap-2 md:gap-3";
const CARD_GRID_VERTICAL =
  "grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-2 md:gap-3";

/**
 * Back behaviour for browsable pages: pop history when this page was opened
 * from inside the app, so the router's scroll restoration puts the user back at
 * the exact offset they left (and home renders from cache, instantly).
 * Navigating fresh would push a new entry and reload the page from the top.
 */
function runBack(goHome: () => void) {
  if (consumeReturnTarget() && typeof window !== "undefined" && window.history.length > 1) {
    window.history.back();
    return;
  }
  goHome();
}

/** TMDB keyword-based genres use discover with with_keywords instead of genre_ids */
function fetchByKeywords(
  keywords: number[],
  type: "movie" | "tv",
  page: number,
): Promise<MediaItem[]> {
  const params = new URLSearchParams({
    sort_by: "popularity.desc",
    with_keywords: keywords.join("|"),
    page: String(page),
    language: "en-US",
  });
  return fetch(`/api/public/tmdb/discover/${type}?${params}`)
    .then((r) => r.json())
    .then((d) => filterKids((d.results || []).map((r: any) => mapTmdb(r, type))))
    .catch(() => [] as MediaItem[]);
}

/** 50 results: movies + TV + anime interleaved into one grid */
function ExploreGenreContent({ genreId }: { genreId: number }) {
  const navigate = useNavigate();
  useRestoreScrollPoint();
  const { cardStyle } = useCardStyle();
  const genre = ALL_GENRES.find((g) => g.id === genreId) ?? ALL_GENRES[0];

  const isKeywordGenre = !!genre.keywords && genre.keywords.length > 0;
  const animeGenre = ANIME_GENRE_MAP[genreId] ?? null;
  const isAnimeOnly = genreId >= 90001 && genreId <= 90007;
  const tvGenreId = TV_GENRE_MAP[genreId] ?? genreId;

  // Fetch 7 pages each = up to 140 items per source
  const moviesQ = useQuery({
    queryKey: ["explore-movies", genreId],
    queryFn: async () => {
      if (isAnimeOnly) return [] as MediaItem[];
      if (isKeywordGenre && genre.keywords) {
        const pages = await Promise.all([
          fetchByKeywords(genre.keywords, "movie", 1),
          fetchByKeywords(genre.keywords, "movie", 2),
          fetchByKeywords(genre.keywords, "movie", 3),
        ]);
        return dedup(pages.flat());
      }
      const pages = await Promise.all([
        api.byGenre("movie", genreId, 1),
        api.byGenre("movie", genreId, 2),
        api.byGenre("movie", genreId, 3),
        api.byGenre("movie", genreId, 4),
        api.byGenre("movie", genreId, 5),
        api.byGenre("movie", genreId, 6),
        api.byGenre("movie", genreId, 7),
      ]);
      return filterByPrimaryGenre(dedup(pages.flat()), genreId);
    },
    enabled: !isAnimeOnly,
  });

  const tvQ = useQuery({
    queryKey: ["explore-tv", tvGenreId],
    queryFn: async () => {
      if (isAnimeOnly) return [] as MediaItem[];
      if (isKeywordGenre && genre.keywords) {
        const pages = await Promise.all([
          fetchByKeywords(genre.keywords, "tv", 1),
          fetchByKeywords(genre.keywords, "tv", 2),
          fetchByKeywords(genre.keywords, "tv", 3),
        ]);
        return dedup(pages.flat());
      }
      const pages = await Promise.all([
        api.byGenre("tv", tvGenreId, 1),
        api.byGenre("tv", tvGenreId, 2),
        api.byGenre("tv", tvGenreId, 3),
        api.byGenre("tv", tvGenreId, 4),
        api.byGenre("tv", tvGenreId, 5),
        api.byGenre("tv", tvGenreId, 6),
        api.byGenre("tv", tvGenreId, 7),
      ]);
      return filterByPrimaryGenre(dedup(pages.flat()), tvGenreId);
    },
    enabled: !isAnimeOnly,
  });

  const animeQ = useQuery({
    queryKey: ["explore-anime", genreId],
    queryFn: async () => {
      if (!animeGenre) return [] as MediaItem[];
      // TMDB discover/tv with the anime genre combo (genre 16 + ja + votes is
      // applied by tmdbAnimeTv). Three pages ≈ 60 results before the cap.
      const pages = await Promise.all([
        tmdbAnimeTv({ page: 1, with_genres: animeGenre, sort_by: "popularity.desc" }),
        tmdbAnimeTv({ page: 2, with_genres: animeGenre, sort_by: "popularity.desc" }),
        tmdbAnimeTv({ page: 3, with_genres: animeGenre, sort_by: "popularity.desc" }),
      ]);
      return filterKids(dedup(pages.flat()));
    },
    enabled: animeGenre !== null,
  });

  const isLoading = moviesQ.isLoading || tvQ.isLoading || (animeGenre !== null && animeQ.isLoading);

  const allMovies = moviesQ.data ?? [];
  const allTv = tvQ.data ?? [];
  const allAnime = animeGenre ? (animeQ.data ?? []) : [];

  // Equal distribution — cap each source at the same count
  const hasAnime = allAnime.length > 0;
  const perSource = hasAnime ? 25 : 30; // ~50-75 total (balanced per source)
  const cappedMovies = allMovies.slice(0, perSource);
  const cappedTv = allTv.slice(0, perSource);
  const cappedAnime = allAnime.slice(0, perSource);

  const hasAny = cappedMovies.length > 0 || cappedTv.length > 0 || cappedAnime.length > 0;
  const merged = hasAny ? interleave(cappedMovies, cappedTv, cappedAnime) : [];

  // Build subtitle parts
  const parts: string[] = [];
  if (isAnimeOnly) {
    parts.push("Anime");
  } else {
    if (allMovies.length > 0) parts.push("Movies");
    if (allTv.length > 0) parts.push("TV Shows");
    if (allAnime.length > 0) parts.push("Anime");
  }

  return (
    <div className="ww-page-enter min-h-screen pb-20">
      {/* Hero header */}
      <div className="relative w-full" style={{ aspectRatio: "21/9", maxHeight: "50vh" }}>
        <img
          src={`${IMG}/w780${genre.backdrop}`}
          alt={genre.name}
          className="absolute inset-0 w-full h-full object-cover"
        />
        <div className="absolute inset-0" style={{ backgroundColor: genre.tint }} />
        <div className="absolute inset-0 bg-gradient-to-t from-[var(--nf-bg)] via-[var(--nf-bg)]/50 to-transparent" />
        <div className="absolute bottom-0 left-0 right-0 p-6 md:p-12">
          <button
            onClick={() => runBack(() => navigate({ to: "/explore" }))}
            className="mb-4 text-sm text-white/60 hover:text-white transition-colors"
          >
            ← Back
          </button>
          <h1 className="text-3xl md:text-5xl font-display font-bold text-white drop-shadow-lg">
            {genre.name}
          </h1>
          {parts.length > 0 && <p className="text-white/60 mt-1 text-sm">{parts.join(" · ")}</p>}
        </div>
      </div>

      {/* Single merged grid — responsive 1-2/3-4/4-5 columns */}
      <div className="px-[4%] pt-6 pb-10">
        {isLoading ? (
          <RowSkeleton title={`${genre.name} Titles`} />
        ) : merged.length === 0 ? (
          <section>
            <EmptyState
              title="No content found"
              message={`No ${genre.name.toLowerCase()} titles available right now.`}
              action={
                <button
                  type="button"
                  className="text-sm font-semibold text-white underline underline-offset-4"
                  onClick={() => {
                    moviesQ.refetch();
                    tvQ.refetch();
                    if (animeGenre) animeQ.refetch();
                  }}
                >
                  Try again
                </button>
              }
            />
          </section>
        ) : (
          <>
            <div className="flex items-center gap-3 mb-4">
              <h2
                style={{
                  fontFamily: "var(--font-display)",
                  fontWeight: 700,
                  fontSize: "clamp(1.4rem, 2vw, 1.6rem)",
                  color: "#ffffff",
                  letterSpacing: "0.03em",
                  textShadow: "0 2px 10px rgba(0,0,0,0.6)",
                  lineHeight: 1.2,
                  margin: 0,
                }}
              >
                {genre.name} Titles
              </h2>
              <span
                style={{
                  fontFamily: "var(--font-display)",
                  fontWeight: 700,
                  fontSize: "0.8rem",
                  color: "rgba(255,255,255,0.5)",
                  letterSpacing: "0.03em",
                }}
              >
                {merged.length} results
              </span>
            </div>
            <div className={cardStyle === "vertical" ? CARD_GRID_VERTICAL : CARD_GRID_HORIZONTAL}>
              {merged.map((item) => (
                <MediaCard key={`${item.type}-${item.id}`} item={item} fill />
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function ExploreGenreGrid({ onSelect }: { onSelect: (id: number) => void }) {
  return (
    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-2 md:gap-2.5 px-[4%] pb-20">
      {ALL_GENRES.map((g) => (
        <button
          type="button"
          key={g.id}
          onClick={() => onSelect(g.id)}
          aria-label={`Browse ${g.name} titles`}
          className="group relative grid aspect-[1.65/1] place-items-center overflow-hidden rounded-[12px] text-left transition-[filter,transform] hover:brightness-110 active:scale-[0.99]"
          style={{
            backgroundColor: "#2c2f37",
          }}
        >
          <img
            src={`${IMG}/w500${g.backdrop}`}
            alt=""
            loading="lazy"
            decoding="async"
            className="absolute inset-0 h-full w-full object-cover"
          />
          <span
            aria-hidden="true"
            className="absolute inset-0"
            style={{ backgroundColor: g.tint }}
          />
          <span
            className="absolute bottom-3 left-3 right-9 truncate text-left text-xs font-bold text-white sm:text-sm"
            style={{
              fontFamily: NF_FONT,
              letterSpacing: "0.01em",
            }}
          >
            {g.name}
          </span>
          <ArrowUpRight
            aria-hidden="true"
            className="absolute bottom-3 right-4 text-white"
            size={16}
            strokeWidth={2}
          />
        </button>
      ))}
    </div>
  );
}

function ExploreCategoryGrid({ onSelect }: { onSelect: (id: string) => void }) {
  return (
    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-2 md:gap-2.5 px-[4%] pb-20">
      {FRANCHISE_CATEGORIES.map((category) => (
        <button
          key={category.id}
          onClick={() => onSelect(category.id)}
          className="relative overflow-hidden cursor-pointer group text-left bg-[#2c2f37] border border-white/10 rounded-[12px]"
          style={{ aspectRatio: "16/9" }}
          aria-label={`Open ${category.name}`}
        >
          {category.logo ? (
            <div
              className="absolute"
              style={{
                inset: category.logo_inset ?? "14% 20%",
                transform: category.logo_shift_y
                  ? `translateY(${category.logo_shift_y}%)`
                  : undefined,
              }}
            >
              <div
                aria-hidden="true"
                className="absolute"
                style={{
                  inset: "-16%",
                  background:
                    "radial-gradient(closest-side, rgba(255,255,255,0.16), rgba(255,255,255,0.05) 55%, transparent 80%)",
                }}
              />
              <img
                src={category.logo}
                alt={category.name}
                loading="lazy"
                decoding="async"
                className="relative h-full w-full object-contain drop-shadow-[0_4px_12px_rgba(0,0,0,0.8)] transition-transform duration-300 group-hover:scale-105"
                style={category.logo_filter ? { filter: category.logo_filter } : undefined}
              />
            </div>
          ) : (
            <span
              className="absolute inset-0 grid place-items-center px-4 text-center text-white drop-shadow-lg"
              style={{
                fontFamily: NF_FONT,
                fontWeight: 600,
                fontSize: "clamp(1rem, 1.4vw, 1.35rem)",
                letterSpacing: "0.01em",
                textTransform: "none",
              }}
            >
              {category.name}
            </span>
          )}
        </button>
      ))}
    </div>
  );
}

function categoryEyebrow(category: MediaCategory): string {
  if (category.source === "anilist") return "Anime";
  if (category.type === "provider") return "Where to Watch";
  if (category.type === "originals") return "Originals";
  if (category.type === "curated") return "Curated Universe";
  return "TMDB Collection";
}

function ExploreCategoryContent({ category }: { category: BrandCategory }) {
  const navigate = useNavigate();
  const { cardStyle } = useCardStyle();
  const subcards = subcardsFor(category);
  // Canon-only sources (universes, collections) never grow: no sentinel for them.
  const canPaginate = categoryCanPaginate(category);
  // Same treatment as home: returning from a sub-card lands where the user was.
  useRestoreScrollPoint();
  const initialQuery = useQuery({
    queryKey: ["explore-category", category.id],
    queryFn: () => fetchCategoryMedia(category),
  });
  const [items, setItems] = useState<MediaItem[]>([]);
  const [page, setPage] = useState(1);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(() => categoryCanPaginate(category));
  const sentinelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setItems(filterKids(initialQuery.data ?? []));
    setPage(1);
    // A universe or collection delivers its whole canon in the first batch and
    // stops — only natively pageable sources (discover shelves, AniList) grow.
    setHasMore(canPaginate);
  }, [category.id, category.type, initialQuery.data, canPaginate]);

  useEffect(() => {
    const sentinel = sentinelRef.current;
    if (!sentinel || !hasMore) return;
    const observer = new IntersectionObserver(
      async ([entry]) => {
        if (!entry.isIntersecting || loadingMore) return;
        setLoadingMore(true);
        const nextPage = page + 1;
        try {
          const nextItems = filterKids(await fetchCategoryMedia(category, nextPage));
          const merged = dedup([...items, ...nextItems]);
          setItems(merged);
          setPage(nextPage);
          // A batch that adds nothing new (source repeats or clamps its
          // pages) must end pagination — otherwise the sentinel keeps
          // refetching on every pass and the grid flickers without ever
          // finishing.
          if (nextItems.length === 0 || merged.length === items.length) setHasMore(false);
        } finally {
          setLoadingMore(false);
        }
      },
      { rootMargin: "600px" },
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
    // items is load-bearing: the sentinel only exists once the first batch
    // has rendered, so without it this effect runs once against a null ref
    // and never re-attaches — which silently disabled load-more entirely.
  }, [category, hasMore, loadingMore, page, items]);

  const visibleItems = dedup(items);

  return (
    <div className="ww-page-enter min-h-screen pb-20">
      {/* Header art fades into the page content instead of ending at a divider. */}
      <div
        className="relative w-full"
        style={{
          minHeight: "260px",
          overflow: "hidden",
          background:
            "linear-gradient(to bottom, #141414 0%, #1a1c22 38%, #1a1c22 58%, #141414 100%)",
        }}
      >
        {category.logo && (
          <img
            src={category.logo}
            alt=""
            aria-hidden="true"
            loading="lazy"
            decoding="async"
            className="absolute right-[4%] top-1/2 -translate-y-1/2 h-[72%] max-w-[42%] object-contain opacity-[0.15] pointer-events-none select-none"
          />
        )}
        <div className="relative flex flex-col justify-end min-h-[260px] p-6 md:p-12">
          <button
            onClick={() => runBack(() => navigate({ to: "/" }))}
            className="mb-5 text-sm text-white/60 hover:text-white transition-colors text-left"
          >
            ← Back
          </button>
          {category.type !== "provider" && (
            <p className="text-[#e50914] text-xs font-bold tracking-[0.2em]">
              {categoryEyebrow(category)}
            </p>
          )}
          <h1 className="text-3xl md:text-5xl font-display font-bold text-white drop-shadow-lg">
            {category.name}
          </h1>
          <p className="text-white/60 mt-2 text-sm max-w-xl">{category.description}</p>
          {category.type === "provider" && (
            // TMDB's provider data comes from JustWatch and requires attribution.
            <p className="text-white/40 mt-2 text-xs">Watch provider data provided by JustWatch</p>
          )}
        </div>
      </div>
      {/* The studio's own labels and film collections lead its page. Rendered
          outside the loading branch so the cards are usable immediately. */}
      {subcards.length > 0 && (
        <section className="px-[4%] pt-8 pb-2">
          <h2 className="pf-row-title" style={rowTitleStyle}>
            More from {category.name}
          </h2>
          <div className="mt-4 grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-2 md:gap-2.5">
            {subcards.map((card) => {
              const textColor = getCategoryCardTextColor(card.card_color, "#34363a");
              return (
                <button
                  key={card.id}
                  onClick={() => {
                    markReturnTarget();
                    navigate({ to: "/explore", search: { category: card.id } });
                  }}
                  className="group relative grid place-items-center overflow-hidden rounded-[12px] transition-[filter] hover:brightness-105"
                  style={{
                    aspectRatio: "1.65 / 1",
                    backgroundColor: card.card_color ?? "#34363a",
                    color: textColor,
                  }}
                  aria-label={`Open ${card.name}`}
                >
                  {card.logo ? (
                    <div
                      className="absolute"
                      style={{
                        inset: card.logo_inset ?? "8% 18% 27%",
                        bottom: "27%",
                        transform: card.logo_shift_y
                          ? `translateY(${card.logo_shift_y}%)`
                          : undefined,
                      }}
                    >
                      <img
                        src={card.logo}
                        alt=""
                        loading="lazy"
                        decoding="async"
                        className="relative h-full w-full object-contain transition-transform duration-300 group-hover:scale-105"
                        style={card.logo_filter ? { filter: card.logo_filter } : undefined}
                      />
                    </div>
                  ) : (
                    <span
                      className="relative px-3 text-center"
                      style={{
                        fontFamily: NF_FONT,
                        fontWeight: 600,
                        fontSize: "clamp(0.95rem, 1.2vw, 1.25rem)",
                        letterSpacing: "0.01em",
                        textTransform: "none",
                        color: textColor,
                      }}
                    >
                      {card.name}
                    </span>
                  )}
                  {card.logo && (
                    <span
                      className="absolute bottom-3 left-3 right-9 truncate text-left text-xs font-bold sm:text-sm"
                      style={{ color: textColor }}
                    >
                      {card.name}
                    </span>
                  )}
                  <ArrowUpRight
                    aria-hidden="true"
                    className="absolute bottom-3 right-3"
                    size={16}
                    strokeWidth={2}
                    style={{ color: textColor }}
                  />
                </button>
              );
            })}
          </div>
        </section>
      )}

      <div className="px-[4%] pt-6 pb-10">
        {initialQuery.isLoading ? (
          <RowSkeleton title={`${category.name} Titles`} count={8} />
        ) : initialQuery.isError ? (
          <ErrorMessage
            title="Could not load this category"
            message={
              (initialQuery.error as Error)?.message || "The source is temporarily unavailable."
            }
            onRetry={() => initialQuery.refetch()}
          />
        ) : visibleItems.length === 0 ? (
          <EmptyState
            title="No content found"
            message={`No titles are available for ${category.name} yet.`}
            action={
              <button
                type="button"
                className="text-sm font-semibold text-white underline underline-offset-4"
                onClick={() => initialQuery.refetch()}
              >
                Try again
              </button>
            }
          />
        ) : (
          <>
            <div className="flex items-center gap-3 mb-4">
              <h2 className="pf-row-title" style={rowTitleStyle}>
                {category.name} Titles
              </h2>
              <span className="text-xs text-white/50">{visibleItems.length} results</span>
            </div>
            <div className={cardStyle === "vertical" ? CARD_GRID_VERTICAL : CARD_GRID_HORIZONTAL}>
              {visibleItems.map((item) => (
                <MediaCard key={`${item.type}-${item.id}`} item={item} fill />
              ))}
            </div>
            <div ref={sentinelRef} className="h-24 grid place-items-center text-sm text-white/45">
              {loadingMore ? "Loading more titles..." : hasMore ? "" : "You reached the end"}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function ExplorePage() {
  const navigate = useNavigate();
  const params = Route.useSearch() as Record<string, string>;
  const genreId = params.genre ? Number(params.genre) : null;
  const categoryId = params.category || null;
  const category = categoryId ? CATEGORY_CATALOG.find((item) => item.id === categoryId) : null;

  return (
    <main className="bg-[var(--nf-bg)] min-h-screen pt-20">
      {category ? (
        <ExploreCategoryContent category={category} />
      ) : genreId ? (
        <ExploreGenreContent genreId={genreId} />
      ) : (
        <>
          <div className="px-[4%] mb-6">
            <Link to="/" className="text-sm text-white/60 hover:text-white transition-colors">
              ← Home
            </Link>
            <h1
              style={{
                fontFamily: "var(--font-display)",
                fontWeight: 700,
                fontSize: "clamp(2.2rem, 2.8vw, 1.9rem)",
                color: "#ffffff",
                letterSpacing: "0.04em",
                textShadow: "0 2px 14px rgba(0,0,0,0.7)",
                lineHeight: 1.1,
                marginTop: "0.5rem",
              }}
            >
              Popular Genres
            </h1>
            <p className="text-white/50 mt-1 text-sm">Browse by genre to find your next watch</p>
          </div>
          <section className="mb-10">
            <div className="px-[4%] mb-4">
              <h2 className="pf-row-title" style={rowTitleStyle}>
                Universes & Franchises
              </h2>
              <p className="text-white/50 mt-1 text-sm">
                Explore connected worlds from TMDB and AniList
              </p>
            </div>
            <ExploreCategoryGrid
              onSelect={(id) => {
                markReturnTarget();
                navigate({ to: "/explore", search: { category: id } });
              }}
            />
          </section>
          <div className="px-[4%] mb-6">
            <h2 className="pf-row-title" style={rowTitleStyle}>
              Genres
            </h2>
          </div>
          <ExploreGenreGrid
            onSelect={(id) => {
              markReturnTarget();
              navigate({ to: "/explore", search: { genre: String(id) } });
            }}
          />
        </>
      )}
    </main>
  );
}
