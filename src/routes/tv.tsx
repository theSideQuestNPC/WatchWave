import { ChristmasShelves } from "@/components/ChristmasShelves";
import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { api, type MediaItem } from "@/lib/api";
import { useQuery } from "@/lib/dataFetch";
import { Hero } from "@/components/Hero";
import { Row, makeRowFetcher, rowId, ROW_STALE_MS, type FetchPage } from "@/components/Row";

export const Route = createFileRoute("/tv")({
  component: TV,
  head: () => ({
    meta: [
      { title: "TV Shows — WatchWave" },
      {
        name: "description",
        content: "Discover TV shows and personalized series recommendations on WatchWave.",
      },
      { property: "og:title", content: "TV Shows — WatchWave" },
      {
        property: "og:description",
        content: "Discover TV shows and personalized series recommendations on WatchWave.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
});

// ── Row data layer ─────────────────────────────────────────────────────────
// One shared "claimed" set per page: the first row to see a show keeps it and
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
/** Art + a rating floor, so no shelf is padded out with filler. */
const rated =
  (floor: number) =>
  (list: MediaItem[]): MediaItem[] =>
    list.filter((i) => hasArt(i) && (i.rating || 0) >= floor);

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

// Filter anime client-side instead of server-side
const tvGenre =
  (id: number, floor = 6.0) =>
  (page: number) =>
    api.byGenre("tv", id, page).then(filterAnime).then(rated(floor));

type RowSpec = {
  title: string;
  key: string;
  source: (page: number) => Promise<MediaItem[]>;
  exploreKey?: string;
  /** Label for the sticky genre chip; omitted for non-genre shelves. */
  chip?: string;
};

// Narrow genres first, the broad ones (Comedy, Drama, Documentary) last — the
// earlier a row runs, the wider its pool of still-unclaimed shows.
const ROWS: RowSpec[] = [
  {
    title: "The Best TV Shows of All Time",
    key: "tv:best",
    source: (page) => api.topTv(page).then(rated(7.5)),
    exploreKey: "topTv",
  },
  {
    title: "New Episodes This Week",
    key: "tv:new",
    source: (page) => api.airingTvPage(page).then(rated(6.0)),
    exploreKey: "airingTv",
  },
  {
    title: "Critically Acclaimed Series",
    key: "tv:acclaimed",
    source: (page) => api.topTv(page + 2).then(rated(8.0)),
  },
  {
    title: "Binge-Worthy Series",
    key: "tv:binge",
    // Deeper popularity pages: the long-running crowd-pleasers that never make
    // page one of /popular.
    source: (page) => api.popularTv(page + 3).then(rated(7.5)),
  },
  {
    title: "Hidden Gems",
    key: "tv:gems",
    source: (page) => api.topTv(page + 3).then(rated(7.5)),
  },
  {
    title: "Gripping Mysteries",
    key: "tv:mystery",
    source: tvGenre(9648, 6.5),
    exploreKey: "tv-g-9648",
    chip: "Mystery",
  },
  {
    title: "Edge-of-Your-Seat Crime",
    key: "tv:crime",
    source: tvGenre(80, 6.5),
    exploreKey: "tv-g-80",
    chip: "Crime",
  },
  {
    title: "Out-of-This-World Sci-Fi & Fantasy",
    key: "tv:scifi",
    source: tvGenre(10765, 6.5),
    exploreKey: "tv-g-10765",
    chip: "Sci-Fi & Fantasy",
  },
  {
    title: "Guilty-Pleasure Reality",
    key: "tv:reality",
    // Reality runs on drama, not ratings — art only, no rating floor.
    source: tvGenre(10764, 0),
    exploreKey: "tv-g-10764",
    chip: "Reality",
  },
  {
    title: "Laugh-Out-Loud Comedies",
    key: "tv:comedy",
    source: tvGenre(35, 6.0),
    exploreKey: "tv-g-35",
    chip: "Comedy",
  },
  {
    title: "Powerful Dramas",
    key: "tv:drama",
    source: tvGenre(18, 6.0),
    exploreKey: "tv-g-18",
    chip: "Drama",
  },
  {
    title: "Eye-Opening Documentaries",
    key: "tv:documentary",
    source: tvGenre(99, 6.0),
    exploreKey: "tv-g-99",
    chip: "Documentary",
  },
  {
    title: "Family Time",
    key: "tv:family",
    source: tvGenre(10751, 6.0),
    exploreKey: "tv-g-10751",
    chip: "Family",
  },
];

// One stable fetcher per row so rows never re-render from a new function
// identity, and so the cache key and the fetcher can never drift apart.
const FETCHERS = new Map<string, FetchPage>();
for (const row of ROWS) FETCHERS.set(row.key, rowFetch(row.key, row.source));

// Keep the featured feed independent so the first shelf cannot claim titles
// from it before the Hero loads, leaving too few slides for the carousel.
const TRENDING: FetchPage = makeRowFetcher(new Set<string>(), new Set<string>(), (page) =>
  api.popularTv(page).then(withArt),
);

/** Best of All Time + Top 10 + New Episodes paint on open; everything else is lazy. */
const EAGER_ROWS = 2;

function TV() {
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  // The hero reads page 1 of the trending row's own cache entry, so hero,
  // Trending Now and the Top 10 all come from a single request.
  const trending = useQuery({
    queryKey: ["row", "tv:trending", 1],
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
      <div className="relative z-20 space-y-2 pt-[77px] pb-16 md:-mt-10 md:pt-0">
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
                cacheKey="tv:trending"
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
