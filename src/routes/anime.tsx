import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { type MediaItem, getSeasonStart, tmdbAnimeTv, tmdbAnimeMovie } from "@/lib/api";
import { useQuery } from "@/lib/dataFetch";
import { Hero } from "@/components/Hero";
import { ErrorMessage } from "@/components/Skeletons";
import { Row, makeRowFetcher, rowId, ROW_STALE_MS, type FetchPage } from "@/components/Row";
import { filterKids, isKidsProfile } from "@/lib/kidsMode";

export const Route = createFileRoute("/anime")({
  component: Anime,
  head: () => ({ meta: [{ title: "Anime — WatchWave" },
      { name: "description", content: "Browse anime series and films on WatchWave." },
      { property: "og:title", content: "Anime — WatchWave" },
      { property: "og:description", content: "Browse anime series and films on WatchWave." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ] }),
});

// ── Row data layer ─────────────────────────────────────────────────────────
// One shared "claimed" set per page: the first row to see a title keeps it and
// no later row may repeat it. The hero / Top 10 feed uses its OWN throwaway set
// (see TRENDING below) so it never steals titles from the rows.
const claimed = new Set<string>();
const mineByRow = new Map<string, Set<string>>();

function rowFetch(key: string, source: (page: number) => Promise<MediaItem[]>): FetchPage {
  let mine = mineByRow.get(key);
  if (!mine) mineByRow.set(key, (mine = new Set()));
  return makeRowFetcher(claimed, mine, source);
}

const hasArt = (item: MediaItem) => Boolean(item.poster || item.backdrop);
const withArt = (list: MediaItem[]) => list.filter(hasArt);

/** Wrap an anime fetch with kids-profile filtering when needed. */
const kidSafe = (results: MediaItem[]): MediaItem[] =>
  isKidsProfile() ? filterKids(results) : results;

/**
 * Art + a score floor (TMDB vote_average, 0-10). Titles with no score yet
 * (brand-new releases have 0 votes) are kept instead of being filtered out.
 */
const rated =
  (floor: number) =>
  (list: MediaItem[]): MediaItem[] =>
    list.filter((i) => hasArt(i) && (!i.rating || i.rating >= floor));

/** Anime genre shelf: Animation (16) combined with another TMDB TV genre. */
const byGenre =
  (genreCombo: string, floor = 6.5) =>
  (page: number) =>
    tmdbAnimeTv({
      page,
      with_genres: genreCombo,
      sort_by: "popularity.desc",
      "vote_count.gte": "50",
      ...(isKidsProfile()
        ? {
            without_genres: "27,53,80,10752,10768,37,10763,10764,10766,10767",
            include_adult: "false",
          }
        : {}),
    })
      .then(filterKids)
      .then(rated(floor));

const exploreGenre = (genreCombo: string) => `anime-g-${encodeURIComponent(genreCombo)}`;

type RowSpec = {
  title: string;
  key: string;
  source: (page: number) => Promise<MediaItem[]>;
  exploreKey?: string;
  /** Label for the sticky genre chip; omitted for non-genre shelves. */
  chip?: string;
};

const daysAgo = (days: number) =>
  new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

// ── TMDB anime row fetchers ─────────────────────────────────────────────────
const popularRightNow = (page: number) =>
  tmdbAnimeTv({
    page,
    sort_by: "popularity.desc",
    "air_date.gte": daysAgo(120),
    ...(isKidsProfile()
      ? {
          without_genres: "27,53,80,10752,10768,37,10763,10764,10766,10767",
          include_adult: "false",
        }
      : {}),
  })
    .then(kidSafe)
    .then(rated(6.5));

const airingNow = (page: number) =>
  tmdbAnimeTv({
    page,
    with_status: "0", // Returning Series
    sort_by: "popularity.desc",
    "air_date.gte": daysAgo(14),
    ...(isKidsProfile()
      ? {
          without_genres: "27,53,80,10752,10768,37,10763,10764,10766,10767",
          include_adult: "false",
        }
      : {}),
  })
    .then(kidSafe)
    .then(rated(6.5));

const newThisSeason = (page: number) =>
  tmdbAnimeTv({
    page,
    "first_air_date.gte": getSeasonStart(),
    "first_air_date.lte": new Date().toISOString().slice(0, 10),
    sort_by: "popularity.desc",
    ...(isKidsProfile()
      ? {
          without_genres: "27,53,80,10752,10768,37,10763,10764,10766,10767",
          include_adult: "false",
        }
      : {}),
  })
    .then(kidSafe)
    .then(rated(6.5));

const comingSoon = (page: number) =>
  tmdbAnimeTv({
    page,
    "first_air_date.gte": new Date().toISOString().slice(0, 10),
    sort_by: "first_air_date.asc",
    "vote_count.gte": "0",
    ...(isKidsProfile()
      ? {
          without_genres: "27,53,80,10752,10768,37,10763,10764,10766,10767",
          include_adult: "false",
        }
      : {}),
  })
    .then(kidSafe)
    .then(withArt);

const topRated = (page: number) =>
  tmdbAnimeTv({
    page,
    sort_by: "vote_average.desc",
    "vote_count.gte": "500",
    ...(isKidsProfile()
      ? {
          without_genres: "27,53,80,10752,10768,37,10763,10764,10766,10767",
          include_adult: "false",
        }
      : {}),
  })
    .then(kidSafe)
    .then(rated(8.0));

// TMDB does have a status filter: 3 = Ended.
const completed = (page: number) =>
  tmdbAnimeTv({
    page,
    with_status: "3",
    sort_by: "popularity.desc",
    "vote_count.gte": "100",
    ...(isKidsProfile()
      ? {
          without_genres: "27,53,80,10752,10768,37,10763,10764,10766,10767",
          include_adult: "false",
        }
      : {}),
  })
    .then(kidSafe)
    .then(rated(7.0));

const classics = (page: number) =>
  tmdbAnimeTv({
    page,
    sort_by: "vote_average.desc",
    "vote_count.gte": "300",
    "first_air_date.lte": "2009-12-31",
    ...(isKidsProfile()
      ? {
          without_genres: "27,53,80,10752,10768,37,10763,10764,10766,10767",
          include_adult: "false",
        }
      : {}),
  })
    .then(kidSafe)
    .then(rated(7.5));

const animeMovies = (page: number) =>
  tmdbAnimeMovie({
    page,
    sort_by: "popularity.desc",
    "vote_count.gte": "50",
    ...(isKidsProfile()
      ? {
          without_genres: "27,53,80,10752,10768,37,10763,10764,10766,10767",
          include_adult: "false",
        }
      : {}),
  })
    .then(kidSafe)
    .then(rated(7.0));

// Narrow shelves first, the broad ones last — the earlier a row runs, the
// wider its pool of unclaimed titles.
const ROWS: RowSpec[] = [
  {
    title: "Popular Anime Everyone's Watching Right Now",
    key: "anime:popular",
    source: popularRightNow,
  },
  {
    title: "Airing Now: New Episodes Every Week",
    key: "anime:airing",
    source: airingNow,
  },
  {
    title: "Fresh This Season: The Newest Anime to Start Watching",
    key: "anime:new",
    source: newThisSeason,
  },
  {
    title: "Coming Soon to WatchWave",
    key: "anime:coming",
    source: comingSoon,
  },
  {
    title: "Critically Acclaimed Anime Masterpieces",
    key: "anime:top",
    source: topRated,
    exploreKey: "topAnime",
  },
  {
    title: "Complete Series Worth Binge-Watching",
    key: "anime:completed",
    source: completed,
  },
  {
    title: "Timeless Classics That Shaped Anime",
    key: "anime:classics",
    source: classics,
  },
  {
    title: "Anime Movies for a Cinematic Night In",
    key: "anime:movies",
    source: animeMovies,
  },
  {
    title: "Heart-Pounding Action & Epic Adventures",
    key: "anime:action",
    source: byGenre("16,10759"),
    exploreKey: exploreGenre("16,10759"),
    chip: "Action",
  },
  {
    title: "Mind-Bending Sci-Fi & Fantasy Worlds",
    key: "anime:scifi",
    source: byGenre("16,10765"),
    exploreKey: exploreGenre("16,10765"),
    chip: "Sci-Fi",
  },
  {
    title: "Laugh-Out-Loud Anime Comedies",
    key: "anime:comedy",
    source: byGenre("16,35"),
    exploreKey: exploreGenre("16,35"),
    chip: "Comedy",
  },
  {
    title: "Emotional, Character-Driven Dramas",
    key: "anime:drama",
    source: byGenre("16,18"),
    exploreKey: exploreGenre("16,18"),
    chip: "Drama",
  },
  {
    title: "Gripping Mysteries That Keep You Guessing",
    key: "anime:mystery",
    source: byGenre("16,9648"),
    exploreKey: exploreGenre("16,9648"),
    chip: "Mystery",
  },
];

// One stable fetcher per row so rows never re-render from a new function
// identity, and so the cache key and the fetcher can never drift apart.
const FETCHERS = new Map<string, FetchPage>();
for (const row of ROWS) FETCHERS.set(row.key, rowFetch(row.key, row.source));

// The hero and the Top 10 share this feed. It gets its OWN throwaway "claimed"
// sets, so it never claims titles away from "Popular" (which uses the same
// query). Before, it used the shared set, so the hero grabbed every page-1 title
// first and the Popular row came back empty.
// Unlike the shelves below, this feed is NOT wrapped in `safe`: an error here
// must stay an error. When it was swallowed into an empty page, `useQuery`
// cached that empty result as a *success* for ROW_STALE_MS, which left the
// hero parked on its skeleton with nothing to retry and no message to show.
const TRENDING: FetchPage = makeRowFetcher(new Set<string>(), new Set<string>(), (page) =>
  popularRightNow(page).then(withArt),
);

// The hero reads from the same popularRightNow feed, so it inherits the kids
// filter that popularRightNow now applies.

/** The first rows paint on open; the rest load lazily as you scroll. */
const EAGER_ROWS = 2;

function Anime() {
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  // The hero reads page 1 of the trending row's own cache entry, so hero and
  // the Top 10 come from a single request.
  const trending = useQuery({
    queryKey: ["row", "anime:trending", 1],
    queryFn: () => TRENDING(1),
    staleTime: ROW_STALE_MS,
    // The hero is the first thing on the page, so a single flaky TMDB response
    // must not be allowed to leave it empty.
    retry: 2,
  });

  const heroItems = useMemo(
    () => (trending.data ?? []).filter((i) => i.poster || i.backdrop).slice(0, 7),
    [trending.data],
  );

  return (
    <div className="ww-page-enter min-h-screen text-white font-sans">
      {trending.isLoading ? (
        // The hero paints its own inset-card skeleton while page 1 is in flight.
        <Hero items={[]} />
      ) : heroItems.length === 0 ? (
        // Settled with no usable titles (failure, or genuinely empty feed):
        // show a retry instead of an endless skeleton.
        <div className="pt-[76px] px-[4%]">
          <ErrorMessage
            title="Couldn't load featured anime"
            message="The trailer hero didn't get any titles back. Try again in a moment."
            onRetry={() => trending.refetch()}
          />
        </div>
      ) : (
        <Hero items={mounted ? heroItems : []} />
      )}

      {/* ── ROWS ── */}
      {/* Pull the shelves up into the hero's bottom padding so the first
          heading sits closer to the artwork. */}
      <div className="relative z-20 space-y-2 pt-[75px] pb-16 md:-mt-10 md:pt-0">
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
                title="Top 10 Anime in Your Country Today"
                cacheKey="anime:trending"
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
