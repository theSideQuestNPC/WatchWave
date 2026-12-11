import { ChristmasShelves } from "@/components/ChristmasShelves";
import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { api, type MediaItem } from "@/lib/api";
import { useQuery } from "@/lib/dataFetch";
import { Hero } from "@/components/Hero";
import { Row, makeRowFetcher, rowId, ROW_STALE_MS, type FetchPage } from "@/components/Row";

export const Route = createFileRoute("/movies")({
  component: Movies,
  head: () => ({
    meta: [
      { title: "Movies — WatchWave" },
      {
        name: "description",
        content: "Discover movies and personalized movie recommendations on WatchWave.",
      },
      { property: "og:title", content: "Movies — WatchWave" },
      {
        property: "og:description",
        content: "Discover movies and personalized movie recommendations on WatchWave.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
});

// ── Row data layer ─────────────────────────────────────────────────────────
// One shared "claimed" set per page: the first row to see a title keeps it and
// no later row may repeat it. Trending Now and the Top 10 share one feed (and
// both are allowed to repeat the hero), so they claim nothing extra.
const claimed = new Set<string>();
const mineByRow = new Map<string, Set<string>>();

function rowFetch(key: string, source: (page: number) => Promise<MediaItem[]>): FetchPage {
  let mine = mineByRow.get(key);
  if (!mine) mineByRow.set(key, (mine = new Set()));
  return makeRowFetcher(claimed, mine, source);
}

const hasArt = (item: MediaItem) => Boolean(item.poster || item.backdrop);
const withArt = (list: MediaItem[]) => list.filter(hasArt);
const withQuality = (list: MediaItem[]) => list.filter((i) => hasArt(i) && (i.rating || 0) >= 6.0);

/** Filter out anime (genre 16 + Japanese language) client-side */
const filterAnime = (list: MediaItem[]): MediaItem[] =>
  list.filter(
    (item) =>
      !(
        item.originalLanguage === "ja" &&
        Array.isArray(item.genre_ids) &&
        item.genre_ids.includes(16)
      ),
  );

const movieGenre = (id: number) => (page: number) =>
  api.byGenre("movie", id, page).then(filterAnime).then(withQuality);

type RowSpec = {
  title: string;
  key: string;
  source: (page: number) => Promise<MediaItem[]>;
  exploreKey?: string;
  /** Label for the sticky genre chip; omitted for non-genre shelves. */
  chip?: string;
};

// Narrow genres first, the broad ones (Comedy, Drama) last — the earlier a row
// runs, the wider its pool of still-unclaimed titles.
const ROWS: RowSpec[] = [
  {
    title: "The Best Movies of All Time",
    key: "movies:best",
    source: (page) => api.topMovies(page).then(withArt),
    exploreKey: "topMovies",
  },
  {
    title: "New Releases",
    key: "movies:new",
    source: (page) => api.nowPlaying(page).then(withArt),
    exploreKey: "nowPlaying",
  },
  {
    title: "Binge-Worthy Blockbusters",
    key: "movies:blockbusters",
    source: movieGenre(12),
    exploreKey: "movie-g-12",
    chip: "Adventure",
  },
  {
    title: "Hidden Gems",
    key: "movies:gems",
    source: (page) => api.topMovies(page + 2).then(withArt),
  },
  {
    title: "Edge-of-Your-Seat Thrillers",
    key: "movies:thriller",
    source: movieGenre(53),
    exploreKey: "movie-g-53",
    chip: "Thriller",
  },
  {
    title: "Laugh-Out-Loud Comedies",
    key: "movies:comedy",
    source: movieGenre(35),
    exploreKey: "movie-g-35",
    chip: "Comedy",
  },
  {
    title: "Heart-Pounding Action",
    key: "movies:action",
    source: movieGenre(28),
    exploreKey: "movie-g-28",
    chip: "Action",
  },
  {
    title: "Swoon-Worthy Romance",
    key: "movies:romance",
    source: movieGenre(10749),
    exploreKey: "movie-g-10749",
    chip: "Romance",
  },
  {
    title: "Mind-Bending Sci-Fi",
    key: "movies:scifi",
    source: movieGenre(878),
    exploreKey: "movie-g-878",
    chip: "Sci-Fi",
  },
  {
    title: "Spine-Chilling Horror",
    key: "movies:horror",
    source: movieGenre(27),
    exploreKey: "movie-g-27",
    chip: "Horror",
  },
  {
    title: "Family Movie Night",
    key: "movies:family",
    source: movieGenre(10751),
    exploreKey: "movie-g-10751",
    chip: "Family",
  },
  {
    title: "Powerful Dramas",
    key: "movies:drama",
    source: movieGenre(18),
    exploreKey: "movie-g-18",
    chip: "Drama",
  },
  {
    title: "Eye-Opening Documentaries",
    key: "movies:documentary",
    source: movieGenre(99),
    exploreKey: "movie-g-99",
    chip: "Documentary",
  },
];

// One stable fetcher per row so rows never re-render from a new function
// identity, and so the cache key and the fetcher can never drift apart.
const FETCHERS = new Map<string, FetchPage>();
for (const row of ROWS) FETCHERS.set(row.key, rowFetch(row.key, row.source));

// Keep the featured feed independent so the first shelf cannot claim titles
// from it before the Hero loads, leaving too few slides for the carousel.
const TRENDING: FetchPage = makeRowFetcher(new Set<string>(), new Set<string>(), (page) =>
  api.popularMovies(page).then(withArt),
);

/** The first three shelves (Best of All Time, Top 10, New Releases) paint on open. */
const EAGER_ROWS = 2;

function Movies() {
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  // The hero reads page 1 of the trending row's own cache entry, so hero,
  // Trending Now and the Top 10 all come from a single request.
  const trending = useQuery({
    queryKey: ["row", "movies:trending", 1],
    queryFn: () => TRENDING(1),
    staleTime: ROW_STALE_MS,
  });

  const heroItems = useMemo(
    () => (trending.data ?? []).filter(hasArt).slice(0, 7),
    [trending.data],
  );

  return (
    <div className="ww-page-enter min-h-screen text-white font-sans">
      <Hero items={mounted ? heroItems : []} />

      {/* ── ROWS ── */}
      {/* Pull the shelves up into the hero's bottom padding so the first
          heading sits closer to the artwork. */}
      <div className="relative z-20 space-y-2 pt-[75px] pb-16 md:-mt-10 md:pt-0">
        <ChristmasShelves variant="catalog" />
        {ROWS.map((row, i) => (
          <div key={row.key} id={rowId(row.title)} style={{ scrollMarginTop: "104px" }}>
            <Row
              title={row.title}
              cacheKey={row.key}
              fetchPage={FETCHERS.get(row.key)}
              big
              portrait={Boolean(row.chip)}
              lazy={i >= EAGER_ROWS}
              exploreKey={row.exploreKey}
            />
            {i === 0 && (
              <Row
                title="Top 10 in My Country"
                cacheKey="movies:trending"
                fetchPage={TRENDING}
                big
                portrait
                rank
                limit={10}
                maxPages={1}
              />
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
