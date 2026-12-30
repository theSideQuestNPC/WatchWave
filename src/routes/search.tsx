// =============================================================
// search.tsx — Search with live results + horizontal skeletons
// =============================================================

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { publicPageHead } from "@/lib/seo";
import { Search as SearchIcon, Radio, Film } from "lucide-react";
import { useQuery } from "@/lib/dataFetch";
import { api, mapTmdb, withAnimeFlag, type MediaItem } from "@/lib/api";
import { MediaCard } from "@/components/MediaCard";
import { SearchFilterBar } from "@/components/SearchFilterBar";
import { useSuggestions } from "@/lib/useSuggestions";
import { relevance } from "@/lib/searchSuggest";
import { useTitleModalActions } from "@/lib/titleModalContext";
import {
  applyFilters,
  activeCount,
  DEFAULT_FILTERS,
  needsTmdbMeta,
  type Filters,
} from "@/lib/searchFilters";
import { useCardStyle } from "@/lib/cardStyle";
import { useDisplayMode } from "@/lib/displayMode";
import { takePendingFilters } from "@/lib/pendingFilters";

export const Route = createFileRoute("/search")({
  validateSearch: (s: Record<string, unknown>) => ({ q: typeof s.q === "string" ? s.q : "" }),
  component: Search,
  head: () =>
    publicPageHead({
      path: "/search",
      title: "Search Movies, TV Shows & Anime — WatchWave",
      description:
        "Search WatchWave and filter movies, TV shows and anime by genre, year, studio, rating and more.",
    }),
});

// Grid layout for horizontal landscape cards — consistent 15px gaps
const HORIZONTAL_GRID =
  "grid grid-cols-1 xs:grid-cols-2 md:grid-cols-3 xl:grid-cols-5 gap-4 md:gap-5";

// Grid layout for vertical portrait cards — more columns since they're narrower
const VERTICAL_GRID =
  "grid grid-cols-2 xs:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 gap-3 md:gap-4";

/** Debounce any value — keeps filter changes jitter-free. */
function useDebounced<T>(value: T, delay = 300): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const t = window.setTimeout(() => setDebounced(value), delay);
    return () => window.clearTimeout(t);
  }, [value, delay]);
  return debounced;
}

const PAGE_SIZE = 20; // cards revealed per scroll step
const MAX_PAGES = 15; // safety cap on API pages per query

// ── TMDB search helpers ─────────────────────────────────────────────────
// Search both TV and movie endpoints, merge results
type TmdbSearchPage = { items: MediaItem[]; hasMore: boolean };

async function fetchTmdbTv(query: string, page = 1): Promise<TmdbSearchPage> {
  const response = await fetch(
    `/api/public/tmdb/search/tv?${new URLSearchParams({
      query,
      page: String(page),
      language: "en-US",
    })}`,
  );
  if (!response.ok) throw new Error(`TMDB tv search failed: ${response.status}`);
  const j = await response.json();
  return {
    items: (j.results || []).map((r: any) => withAnimeFlag(mapTmdb(r, "tv"))),
    hasMore: page < (j.total_pages ?? 1),
  };
}

async function fetchTmdbMovie(query: string, page = 1): Promise<TmdbSearchPage> {
  const response = await fetch(
    `/api/public/tmdb/search/movie?${new URLSearchParams({
      query,
      page: String(page),
      language: "en-US",
    })}`,
  );
  if (!response.ok) throw new Error(`TMDB movie search failed: ${response.status}`);
  const j = await response.json();
  return {
    items: (j.results || []).map((r: any) => withAnimeFlag(mapTmdb(r, "movie"))),
    hasMore: page < (j.total_pages ?? 1),
  };
}

// ── Anime definition helper ───────────────────────────────────────────────
function isAnimeItem(item: MediaItem): boolean {
  return (
    item.originalLanguage === "ja" && Array.isArray(item.genre_ids) && item.genre_ids.includes(16)
  );
}

// ── Typo tolerance ────────────────────────────────────────────
function norm(s: string): string {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9 ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function lev(a: string, b: string): number {
  if (a === b) return 0;
  const m = a.length;
  const n = b.length;
  if (!m) return n;
  if (!n) return m;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[n];
}

/** Does this title really contain the query (or a close misspelling of it)? */
function isGoodMatch(title: string, query: string): boolean {
  const nt = norm(title);
  const nq = norm(query);
  if (!nq) return false;
  if (nt.includes(nq)) return true;
  const words = nt.split(" ");
  return nq.split(" ").every((t) => {
    const tol = t.length >= 7 ? 2 : t.length >= 4 ? 1 : 0;
    return words.some((w) => w.startsWith(t) || lev(w, t) <= tol);
  });
}

const spellCache = new Map<string, string[]>();

/** Spelling suggestions for one word (Datamuse — free, no key, CORS enabled). */
async function suggestWord(token: string): Promise<string[]> {
  const cached = spellCache.get(token);
  if (cached) return cached;
  let out: string[] = [];
  try {
    const res = await fetch(`https://api.datamuse.com/words?sp=${encodeURIComponent(token)}&max=8`);
    if (res.ok) {
      const list: { word: string; score?: number }[] = await res.json();
      const maxD = Math.max(2, Math.ceil(token.length * 0.34));
      out = list
        .map((x) => x.word.toLowerCase())
        .filter((w) => w !== token && !w.includes(" ") && lev(token, w) <= maxD)
        .sort((a, b) => lev(token, a) - lev(token, b));
    }
  } catch {
    /* offline or blocked — just no suggestions */
  }
  spellCache.set(token, out);
  return out;
}

async function getCorrections(query: string): Promise<string[]> {
  const tokens = norm(query).split(" ").filter(Boolean);
  if (!tokens.length) return [];
  const per = await Promise.all(
    tokens.map((t) => (t.length >= 3 ? suggestWord(t) : Promise.resolve([] as string[]))),
  );
  if (tokens.length === 1) return per[0].slice(0, 3);
  const phrase = tokens.map((t, i) => per[i][0] ?? t).join(" ");
  return phrase !== tokens.join(" ") ? [phrase] : [];
}

async function fetchPage(query: string, page: number) {
  const [tv, movie] = await Promise.allSettled([
    fetchTmdbTv(query, page),
    fetchTmdbMovie(query, page),
  ]);

  const tvPage = tv.status === "fulfilled" ? tv.value : null;
  const moviePage = movie.status === "fulfilled" ? movie.value : null;

  // Merge TV and movie results
  const allItems = [...(tvPage?.items ?? []), ...(moviePage?.items ?? [])];

  // Separate anime from non-anime
  const animeItems = allItems.filter(isAnimeItem);
  const nonAnimeItems = allItems.filter((item) => !isAnimeItem(item));

  return {
    mItems: nonAnimeItems,
    aItems: animeItems,
    aNext: false, // anime comes out of the same merged TMDB pages
    mHasMore: Boolean(tvPage?.hasMore || moviePage?.hasMore),
    failed: !tvPage && !moviePage,
  };
}

// ── Spelling correction (Datamuse, free, no key) ──────────────
// "dimond" -> "diamond". Only used when a search returns very few results.
async function correctSpelling(query: string): Promise<string | null> {
  const words = query.trim().split(/\s+/);
  const fixed = await Promise.all(
    words.map(async (w) => {
      if (w.length < 3) return w;
      try {
        const r = await fetch(
          `https://api.datamuse.com/words?sp=${encodeURIComponent(w.toLowerCase())}&max=3`,
        );
        const j = (await r.json()) as { word: string }[];
        return j[0]?.word ?? w;
      } catch {
        return w;
      }
    }),
  );
  const out = fixed.join(" ");
  return out.toLowerCase() === query.trim().toLowerCase() ? null : out;
}

type Bucket = {
  q: string;
  queries: string[]; // the typed query plus any spelling corrections
  movies: MediaItem[];
  anime: MediaItem[];
  page: number;
  hasMore: boolean;
};

function mergeUnique(prev: MediaItem[], next: MediaItem[]): { list: MediaItem[]; added: number } {
  const seen = new Set(prev.map((i) => `${i.type}-${i.id}`));
  const list = [...prev];
  let added = 0;
  for (const item of next) {
    const key = `${item.type}-${item.id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    list.push(item);
    added++;
  }
  return { list, added };
}

// ── Simple Horizontal Card Skeleton (just rectangle) ─────────────────────
function HorizontalCardSkeleton({ portrait = false }: { portrait?: boolean }) {
  // Match the shape of the cards that replace it.
  if (portrait) {
    return (
      <div className="relative w-full aspect-[2/3] rounded-lg bg-zinc-900/50 border border-zinc-800 skeleton" />
    );
  }
  return (
    <div
      className="relative w-full aspect-[16/9] rounded-lg bg-zinc-900/50 border border-zinc-800 skeleton"
      style={{ minHeight: "200px" }}
    />
  );
}

function Search() {
  const { q } = Route.useSearch();
  const navigate = useNavigate();
  const { open: openTitleModal } = useTitleModalActions();
  const openSearchResult = useCallback(
    (item: MediaItem, originRect?: DOMRect) =>
      openTitleModal(item.type, item.id, originRect, false, false, undefined, item),
    [openTitleModal],
  );
  // The navbar already debounces typing (250ms) before it updates the URL,
  // so the URL value is used directly here — no second debounce.
  const debouncedQ = q.trim();
  const [rawFilters, setRawFilters] = useState<Filters>(() => ({ ...DEFAULT_FILTERS }));
  const pickedUpFilters = useRef(false);
  useEffect(() => {
    if (pickedUpFilters.current) return;
    pickedUpFilters.current = true;
    setRawFilters(takePendingFilters());
  }, []);
  const filters = useDebounced(rawFilters, 200);
  const [mounted, setMounted] = useState(false);
  const { cardStyle } = useCardStyle();
  const { resolved: displayMode } = useDisplayMode();
  const tvMode = displayMode === "tv";
  const [tvQuery, setTvQuery] = useState(q);
  const lastTvUrlQ = useRef(q);

  useEffect(() => {
    setMounted(true);
  }, []);

  // TV mode has no navbar search input. Keep this page's box in sync with
  // shared links and Back/Forward, and debounce remote-keyboard typing.
  useEffect(() => {
    if (!tvMode || q === lastTvUrlQ.current) return;
    lastTvUrlQ.current = q;
    setTvQuery(q);
  }, [q, tvMode]);

  useEffect(() => {
    if (!tvMode || tvQuery === lastTvUrlQ.current) return;
    const timeout = window.setTimeout(() => {
      lastTvUrlQ.current = tvQuery;
      void navigate({ to: "/search", search: { q: tvQuery }, replace: true });
    }, 250);
    return () => window.clearTimeout(timeout);
  }, [navigate, tvMode, tvQuery]);

  // ── Paged search (movies/TV + anime) ─────────────────────────
  // Results accumulate page by page. The previous bucket stays on screen until
  // the first page of the new query arrives, so the grid never blinks.
  const [bucket, setBucket] = useState<Bucket | null>(null);
  const [fetching, setFetching] = useState(false);
  const [failed, setFailed] = useState(false);
  const reqId = useRef(0);
  const bucketRef = useRef<Bucket | null>(null);
  bucketRef.current = bucket;

  const loadPage = useCallback(async (query: string, page: number) => {
    const id = ++reqId.current;
    setFetching(true);

    if (page === 1) {
      const r = await fetchPage(query, 1);
      if (id !== reqId.current) return; // a newer query started — drop this one
      let movies = r.mItems;
      let anime = r.aItems;
      let more = r.aNext || r.mHasMore;
      let queries = [query];

      // Few real matches? Probably a typo — also search the corrected spelling.
      const good = [...movies, ...anime].filter((i) => isGoodMatch(i.title, query)).length;
      if (good < 8) {
        const corrections = await getCorrections(query);
        if (id !== reqId.current) return;
        if (corrections.length) {
          const rs = await Promise.all(corrections.map((c) => fetchPage(c, 1)));
          if (id !== reqId.current) return;
          for (const x of rs) {
            movies = mergeUnique(movies, x.mItems).list;
            anime = mergeUnique(anime, x.aItems).list;
            more = more || x.aNext || x.mHasMore;
          }
          queries = [query, ...corrections];
        }
      }
      setFailed(r.failed && movies.length + anime.length === 0);
      setBucket({ q: query, queries, movies, anime, page: 1, hasMore: more });
      setFetching(false);
      return;
    }

    // Later pages: every active query (typed + corrections) gets the next page.
    const prev = bucketRef.current;
    if (!prev || prev.q !== query) {
      setFetching(false);
      return;
    }
    const rs = await Promise.all(prev.queries.map((c) => fetchPage(c, page)));
    if (id !== reqId.current) return;
    let movies = prev.movies;
    let anime = prev.anime;
    let more = false;
    for (const x of rs) {
      const mm = mergeUnique(movies, x.mItems);
      const aa = mergeUnique(anime, x.aItems);
      movies = mm.list;
      anime = aa.list;
      if (x.aNext || x.mHasMore) more = true;
    }
    setBucket({ ...prev, movies, anime, page, hasMore: more && page < MAX_PAGES });
    setFetching(false);
  }, []);

  useEffect(() => {
    if (!debouncedQ) {
      reqId.current++;
      setBucket(null);
      setFailed(false);
      setFetching(false);
      return;
    }
    loadPage(debouncedQ, 1);
  }, [debouncedQ, loadPage]);

  // ── Typo tolerance ────────────────────────────────────────────
  // When a search finds almost nothing, retry with the corrected spelling and
  // merge those results in ("dimond" -> "diamond").
  const [alt, setAlt] = useState<{
    q: string;
    corrected: string;
    movies: MediaItem[];
    anime: MediaItem[];
  } | null>(null);
  const totalFound = (bucket?.movies.length ?? 0) + (bucket?.anime.length ?? 0);
  const settled = !!bucket && bucket.q === debouncedQ && !fetching;

  useEffect(() => {
    if (!settled || totalFound >= 10) {
      setAlt(null);
      return;
    }
    let cancelled = false;
    (async () => {
      const corrected = await correctSpelling(debouncedQ);
      if (cancelled) return;
      if (!corrected) {
        setAlt(null);
        return;
      }
      const r = await fetchPage(corrected, 1);
      if (cancelled) return;
      setAlt({
        q: debouncedQ,
        corrected,
        movies: r.mItems,
        anime: r.aItems,
      });
    })();
    return () => {
      cancelled = true;
    };
  }, [settled, totalFound, debouncedQ]);

  const activeAlt = alt && alt.q === debouncedQ ? alt : null;

  // Movies are non-anime items, anime are items matching the anime definition
  const allMovies = useMemo(
    () => mergeUnique(bucket?.movies ?? [], activeAlt?.movies ?? []).list,
    [bucket, activeAlt],
  );
  const allAnime = useMemo(
    () => mergeUnique(bucket?.anime ?? [], activeAlt?.anime ?? []).list,
    [bucket, activeAlt],
  );

  // Apply type filter based on the selected tab
  const movies = useMemo(() => {
    if (filters.tab === "anime") return [];
    if (filters.tab === "tv") return allMovies.filter((i) => i.type === "tv");
    if (filters.tab === "movies") return allMovies.filter((i) => i.type === "movie");
    return allMovies;
  }, [allMovies, filters.tab]);

  const anime = useMemo(() => {
    if (filters.tab === "tv" || filters.tab === "movies") return [];
    return allAnime;
  }, [allAnime, filters.tab]);

  // Typo-tolerant prediction engine — supplies "did you mean" plus fuzzy
  // matches when the raw APIs return nothing for a misspelled query.
  const {
    suggestions,
    correction,
    loading: suggestLoading,
  } = useSuggestions(debouncedQ, !!debouncedQ, 0);
  const fuzzyNow = useMemo(() => suggestions.map((s) => s.item), [suggestions]);
  // Keep the last settled fuzzy list so it doesn't flicker between keystrokes.
  const lastFuzzy = useRef(fuzzyNow);
  if (!suggestLoading) lastFuzzy.current = fuzzyNow;
  const fuzzy = lastFuzzy.current;

  // Fuse raw API hits with fuzzy matches and sort by POPULARITY.
  const base = useMemo(() => {
    const query = debouncedQ;
    const all: MediaItem[] = [];
    const seen = new Set<string>();
    for (const item of [...movies, ...anime, ...fuzzy]) {
      const key = `${item.type}-${item.id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      all.push(item);
    }
    let maxPop = 1;
    for (const i of all) maxPop = Math.max(maxPop, i.popularity ?? 0);
    const scored = all.map((item) => {
      const pop = (item.popularity ?? 0) / maxPop;
      return { item, pop, rel: relevance(query, item.title) };
    });
    scored.sort((a, b) => b.pop - a.pop || b.rel - a.rel);
    return scored.map((s) => s.item);
  }, [movies, anime, fuzzy, debouncedQ]);

  // Studio / maturity filters need extra TMDB metadata — fetch it lazily and
  // only when one of those filters is actually engaged.
  const wantsMeta = needsTmdbMeta(filters) && base.length > 0;
  const metaIds = useMemo(
    () =>
      base
        .filter((i) => i.type !== "anime")
        .slice(0, 40)
        .map((i) => `${i.type}:${i.id}`),
    [base],
  );
  const metaQ = useQuery({
    queryKey: ["s_meta", metaIds.join(",")],
    enabled: wantsMeta && metaIds.length > 0,
    staleTime: 1000 * 60 * 30,
    queryFn: async () => {
      const entries = await Promise.all(
        metaIds.map(async (key) => {
          const [type, id] = key.split(":");
          try {
            const meta = await api.titleMeta(type as "movie" | "tv", Number(id));
            return [key, meta] as const;
          } catch {
            return [key, { studios: [], certification: "", genres: [], networks: [] }] as const;
          }
        }),
      );
      return Object.fromEntries(entries);
    },
  });

  const enriched = useMemo(() => {
    const meta = metaQ.data as
      | Record<
          string,
          { studios: string[]; certification: string; genres: string[]; networks: string[] }
        >
      | undefined;
    if (!meta) return base;
    return base.map((item) => {
      const m = meta[`${item.type}:${item.id}`];
      if (!m) return item;
      return {
        ...item,
        studios: m.studios,
        certification: m.certification,
        genres: m.genres.length ? m.genres : item.genres,
        networks: m.networks,
      };
    });
  }, [base, metaQ.data]);

  const bothFailed = failed;
  // Skeletons only on the very first load, never between keystrokes.
  const isLoading = !mounted || (!!debouncedQ && !bucket && !failed);

  const filtered = useMemo(() => applyFilters(enriched, filters), [enriched, filters]);
  const hasActive = activeCount(filters) > 0;

  // ── Infinite scroll ───────────────────────────────────────────
  const [visible, setVisible] = useState(PAGE_SIZE);
  useEffect(() => {
    setVisible(PAGE_SIZE);
  }, [debouncedQ, filters]);

  const sentinelRef = useRef<HTMLDivElement>(null);
  const onNearEnd = useCallback(() => {
    if (visible < filtered.length) {
      setVisible((v) => v + PAGE_SIZE);
    } else if (bucket?.hasMore && !fetching) {
      loadPage(bucket.q, bucket.page + 1);
    }
  }, [visible, filtered.length, bucket, fetching, loadPage]);

  useEffect(() => {
    const el = sentinelRef.current;
    if (!el) return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) onNearEnd();
      },
      { rootMargin: "400px 0px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [onNearEnd]);

  return (
    <div
      className="ww-page-enter min-h-screen"
      style={{
        paddingTop: 100,
        paddingBottom: 80,
        paddingLeft: "2%",
        paddingRight: "2%",
        overflow: "visible",
      }}
    >
      {/* ── Page heading ──────────────────────────────────── */}
      <div className="mb-6 select-none" style={{ marginLeft: "14px", marginTop: "-8px" }}>
        <h1
          style={{
            fontFamily: "var(--font-display)",
            fontSize: "clamp(1.3rem, 2.4vw, 1.9rem)",
            fontWeight: 700,
            color: "#fff",
            lineHeight: 1.05,
            marginBottom: "0.25rem",
          }}
        >
          {q ? (
            <>
              Results for <span style={{ color: "#E50914" }}>"{q}"</span>
            </>
          ) : (
            "Search"
          )}
        </h1>
        <p style={{ color: "#bdbdbd", fontSize: "0.82rem", fontWeight: 500 }}>
          {!q
            ? tvMode
              ? "Type in the search box to find movies, TV shows and anime."
              : "Type in the search bar above to find movies, TV shows and anime."
            : isLoading
              ? "Searching across movies, TV shows and anime…"
              : `${filtered.length} title${filtered.length !== 1 ? "s" : ""} match your filters${
                  bucket && bucket.queries.length > 1
                    ? ` · including results for "${bucket.queries.slice(1).join('", "')}"`
                    : ""
                }`}
        </p>
      </div>

      {tvMode && (
        <form
          className="mx-[14px] mb-8 flex max-w-4xl items-center gap-4 rounded-lg border border-border bg-card p-3 pl-5 focus-within:ring-4 focus-within:ring-ring"
          onSubmit={(event) => {
            event.preventDefault();
            lastTvUrlQ.current = tvQuery;
            void navigate({ to: "/search", search: { q: tvQuery }, replace: true });
          }}
        >
          <SearchIcon className="shrink-0 text-muted-foreground" size={30} aria-hidden="true" />
          <label htmlFor="tv-search-query" className="sr-only">
            Search movies, TV shows and anime
          </label>
          <input
            id="tv-search-query"
            data-tv-focus-key="search-query"
            type="search"
            value={tvQuery}
            onChange={(event) => setTvQuery(event.target.value)}
            placeholder="Search movies, TV shows and anime"
            autoComplete="off"
            className="min-w-0 flex-1 bg-transparent text-2xl text-foreground outline-none placeholder:text-muted-foreground"
          />
          <button
            type="submit"
            className="rounded-md bg-primary px-7 py-3 text-xl font-bold text-primary-foreground"
          >
            Search
          </button>
        </form>
      )}

      {/* ── Did you mean (spelling correction) ────────────── */}
      {q && !isLoading && correction && correction.toLowerCase() !== q.trim().toLowerCase() && (
        <div className="mb-5 text-sm text-white/70">
          Did you mean{" "}
          <button
            onClick={() => navigate({ to: "/search", search: { q: correction }, replace: true })}
            className="font-bold text-[#E50914] underline underline-offset-2 hover:text-[#f6121d]"
          >
            {correction}
          </button>
          ?
        </div>
      )}

      {/* ── Filter toolbar ────────────────────────────────── */}
      {q && !bothFailed && (
        <SearchFilterBar
          filters={rawFilters}
          onChange={setRawFilters}
          resultCount={filtered.length}
          loading={isLoading}
        />
      )}

      {/* ── Both APIs failed ──────────────────────────────── */}
      {q && bothFailed && (
        <div className="flex flex-col items-center justify-center py-24 text-center select-none">
          <div className="mb-4 animate-pulse">
            <Radio size={56} className="text-white" strokeWidth={1.5} />
          </div>
          <h2 className="text-2xl md:text-3xl font-display font-bold text-white mb-2">
            Search Failed
          </h2>
          <p className="mb-7 max-w-[440px] text-sm font-medium text-white">
            TMDB is unreachable right now. Check your connection and try again.
          </p>
          <button
            onClick={() => {
              loadPage(debouncedQ, 1);
            }}
            className="px-6 py-2 bg-white text-black font-black text-sm rounded-[4px] hover:bg-zinc-200 transition active:scale-95"
          >
            Retry
          </button>
        </div>
      )}

      {/* ── Loading skeletons (first load only) ───────────── */}
      {q && isLoading && (
        <div className={cardStyle === "vertical" ? VERTICAL_GRID : HORIZONTAL_GRID}>
          {Array.from({ length: 12 }).map((_, i) => (
            <HorizontalCardSkeleton key={i} portrait={cardStyle === "vertical"} />
          ))}
        </div>
      )}

      {/* ── No results ────────────────────────────────────── */}
      {q && !isLoading && !bothFailed && filtered.length === 0 && (
        <div className="flex flex-col items-center justify-center py-24 text-center select-none">
          <div className="mb-4">
            <Film size={56} className="text-white" strokeWidth={1.5} />
          </div>
          <h2 className="text-2xl md:text-3xl font-display font-bold text-white mb-2">
            {hasActive ? "No titles matched your filters" : "No results"}
          </h2>
          <p className="text-sm text-white mb-7">
            {hasActive
              ? `Nothing for "${q}" with these filters. Try loosening them.`
              : `No titles match "${q}". Try a different keyword.`}
          </p>
          {hasActive && (
            <button
              onClick={() => setRawFilters({ ...DEFAULT_FILTERS })}
              className="px-6 py-2.5 bg-[#E50914] text-white font-black text-sm rounded-lg hover:bg-[#f6121d] transition active:scale-95"
            >
              Reset all filters
            </button>
          )}
        </div>
      )}

      {/* ── Results grid ──────────────────────────────────── */}
      {q && !isLoading && filtered.length > 0 && (
        <div className={cardStyle === "vertical" ? VERTICAL_GRID : HORIZONTAL_GRID}>
          {filtered.slice(0, visible).map((i) => (
            <MediaCard key={`${i.type}-${i.id}`} item={i} fill={true} onOpen={openSearchResult} />
          ))}
        </div>
      )}

      {/* ── Infinite-scroll sentinel + loader ─────────────── */}
      {q && !isLoading && !bothFailed && (
        <div ref={sentinelRef} className="flex justify-center py-10">
          {(fetching || visible < filtered.length || bucket?.hasMore) && (
            <span className="w-6 h-6 border-2 border-white/40 border-t-transparent rounded-full animate-spin" />
          )}
        </div>
      )}

      {/* ── Empty state — no query yet ────────────────────── */}
      {!q && (
        <div className="flex flex-col items-center justify-center py-36 text-center select-none">
          <div className="mb-4">
            <SearchIcon size={64} className="text-white" strokeWidth={1.5} />
          </div>
          <h2 className="text-2xl md:text-3xl font-display font-bold text-white mb-2">
            Discover Content
          </h2>
          <p className="text-sm text-white">
            Explore your favorite movies, TV shows, and anime all in one place.
          </p>
        </div>
      )}
    </div>
  );
}
