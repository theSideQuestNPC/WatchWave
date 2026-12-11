import { ChristmasShelves } from "@/components/ChristmasShelves";
// =============================================================
// routes/index.tsx
// The HOME page ("/"). Renders:
//   1. The big Hero banner at the top (with trailer + title art)
//   2. A stack of horizontally scrolling Rows below it
//      (Trending, New Releases, Top 10, My List, etc.)
// =============================================================

import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { ChevronDown } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

import { useQuery } from "@/lib/dataFetch";
import { api, type MediaItem } from "@/lib/api";
import { Hero, HeroSkeleton } from "@/components/Hero";
import { Row } from "@/components/Row";
import { DeferredSection } from "@/components/DeferredSection";
import { Top10Row } from "@/components/Top10Row";
import { HighMatchRow } from "@/components/HighMatchRow";
import { BrandRow } from "@/components/BrandRow";
import { AwardsRow } from "@/components/AwardsRow";
import { LiveChannelsRow } from "@/components/LiveChannelsRow";
import { CollectionsHomeRow } from "@/components/CollectionsHomeRow";

import { RowSkeleton, ErrorMessage } from "@/components/Skeletons";
import { GenreRow } from "@/components/GenreRow";

import { useLocalSync, storage } from "@/lib/storage";
import { mostWatchedByType } from "@/lib/progress";
import { useContinueRow } from "@/lib/continueWatching";
import { SectionBoundary } from "@/components/states/SectionBoundary";
import { getAllTitleStates, type TitleState } from "@/lib/titleState";
import { useActiveProfile } from "@/lib/profileDb";
import {
  FRANCHISE_CATEGORIES,
  NOSTALGIA_CATEGORIES,
  PRODUCTION_CATEGORIES,
  STUDIO_CATEGORIES,
  fetchCategoryMedia,
  type BrandCategory,
} from "@/lib/categories";
import { markReturnTarget, useRestoreScrollPoint } from "@/lib/navReturn";
import { useHomeRowPreferences } from "@/lib/homeRowPreferences";
import { useUserCollections } from "@/lib/userCollections";
import { getMatchPercentile } from "@/lib/recommendationEngine";
import { useExperimentalFeatures } from "@/lib/experimentalFeatures";
import { isRecentHeroItem, selectPersonalizedHeroItems } from "@/lib/heroSelection";

// Cache home data for 5 minutes so navigating back feels instant
const STALE_5M = 5 * 60 * 1000;
const CHRISTMAS_MOVIE_KEYWORD_ID = 207317; // TMDB's Christmas keyword

export const Route = createFileRoute("/")({
  ssr: false,
  component: Home,
  head: () => ({
    meta: [
      { title: "WatchWave — Home" },
      {
        name: "description",
        content:
          "Discover movies, TV shows, anime, live TV, and live sports with personalized WatchWave features.",
      },
      { property: "og:title", content: "WatchWave — Home" },
      {
        property: "og:description",
        content:
          "Discover movies, TV shows, anime, live TV, and live sports with personalized WatchWave features.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
});

const ROW_DEFS: {
  key: string;
  title: string;
  fn: () => Promise<MediaItem[]>;
  badge?: "NEW EPISODE" | "NEW SEASON" | "NEW" | "RECENTLY ADDED" | "COMING SOON";
}[] = [
  { key: "nowPlaying", title: "New Wave", fn: () => api.nowPlaying(), badge: "NEW" },
  { key: "popularTv", title: "Popular TV Shows", fn: () => api.popularTv(1), badge: "NEW EPISODE" },
  { key: "topMovies", title: "Critically Acclaimed Films", fn: () => api.topMovies() },
  {
    key: "seasonalAnime",
    title: "This Season's Anime",
    fn: () => api.seasonalAnime(),
    badge: "NEW EPISODE",
  },
  { key: "airingTv", title: "Airing Now", fn: () => api.airingTv(), badge: "NEW EPISODE" },
  { key: "topAnime", title: "Top Anime of All Time", fn: () => api.topAnime() },
  { key: "upcoming", title: "Coming Soon", fn: () => api.upcoming(), badge: "COMING SOON" },
];

function titleStateToItem(t: TitleState): MediaItem {
  return {
    id: t.id,
    type: t.type,
    title: t.title,
    overview: t.overview ?? "",
    poster: t.poster ?? "",
    backdrop: t.backdrop ?? "",
    year: t.year,
    rating: t.rating,
  };
}

function getHomeTitleStates(): TitleState[] {
  // Strictly the active profile's own states — never merge caches from other
  // profiles, each profile has its own My List.
  return getAllTitleStates();
}

const HEADING_FONT = '"League Spartan Variable", "Inter Variable", system-ui, sans-serif';

// ── Hero billboard mix ──────────────────────────────────────
// The hero used to be page 1 of the weekly trending list, so every visit
// showed the same handful of brand-new titles. It now draws from three pools
// (this week, today, all-time greats) and starts at a different point of that
// pool on each visit, so there is always something to explore.
const HERO_SLOTS = 7;
// Everything at or before this year counts as an older classic for the mix.
const HERO_CLASSIC_CUTOFF = 2010;
const HERO_ROTATION_KEY = "ww.hero.rotation.v1";

/** Two current titles for every older classic, so the billboard stays current
 *  without turning into a list of this week's releases. */
function mixHeroPool(fresh: MediaItem[], classics: MediaItem[]): MediaItem[] {
  const pool: MediaItem[] = [];
  let f = 0;
  let c = 0;
  while (f < fresh.length || c < classics.length) {
    for (let i = 0; i < 2 && f < fresh.length; i += 1) pool.push(fresh[f++]);
    if (c < classics.length) pool.push(classics[c++]);
  }
  return pool;
}

/** Reads the visit counter and bumps it, so each visit starts elsewhere in the
 *  pool while a single visit keeps a stable billboard. */
function readHeroRotation(): number {
  if (typeof window === "undefined") return 0;
  try {
    const current = Number(window.sessionStorage.getItem(HERO_ROTATION_KEY) || "0") || 0;
    window.sessionStorage.setItem(HERO_ROTATION_KEY, String(current + 1));
    return current;
  } catch {
    return 0;
  }
}

function ShelfSelect({
  prefix,
  value,
  options,
  onChange,
}: {
  prefix: string;
  value: string;
  options: { id: string; label: string; detail?: string }[];
  onChange: (id: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [menuPosition, setMenuPosition] = useState({ left: 12, top: 12 });
  const selected = options.find((option) => option.id === value);

  useEffect(() => {
    if (!open) return;
    const updatePosition = () => {
      const rect = triggerRef.current?.getBoundingClientRect();
      if (!rect) return;
      const width = Math.min(320, window.innerWidth - 24);
      setMenuPosition({
        left: Math.max(12, Math.min(rect.left, window.innerWidth - width - 12)),
        top: rect.bottom + 10,
      });
    };
    const closeOnOutside = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!rootRef.current?.contains(target) && !menuRef.current?.contains(target)) setOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    updatePosition();
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, true);
    document.addEventListener("pointerdown", closeOnOutside);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
      document.removeEventListener("pointerdown", closeOnOutside);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [open]);

  return (
    <div ref={rootRef} className="relative inline-flex max-w-full items-center gap-2">
      <span>{prefix}</span>
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
        className="inline-flex max-w-[min(60vw,420px)] items-center gap-1 border-0 bg-transparent p-0 text-left font-semibold text-white underline decoration-white/60 underline-offset-4 transition hover:text-white/80"
        style={{ fontFamily: HEADING_FONT, fontSize: "inherit" }}
      >
        <span className="truncate">{selected?.label ?? "Choose"}</span>
        <ChevronDown
          aria-hidden="true"
          size={18}
          className={`shrink-0 transition-transform ${open ? "rotate-180" : ""}`}
        />
      </button>
      {open &&
        createPortal(
          <>
            <button
              type="button"
              aria-label="Close selection menu"
              aria-hidden="true"
              tabIndex={-1}
              onClick={() => setOpen(false)}
              className="home-shelf-menu-backdrop fixed inset-0 z-[299] bg-black/40 sm:bg-transparent"
            />
            <div
              ref={menuRef}
              role="menu"
              className="home-shelf-menu fixed z-[300] w-[min(320px,calc(100vw-24px))] max-h-[min(60vh,420px)] overflow-y-auto rounded-2xl border border-white/10 bg-[#181818]/95 p-1.5 shadow-[0_24px_60px_-12px_rgba(0,0,0,0.85)] backdrop-blur-xl"
              style={{ left: menuPosition.left, top: menuPosition.top }}
            >
              {options.map((option) => (
                <button
                  key={option.id}
                  type="button"
                  role="menuitemradio"
                  aria-checked={option.id === value}
                  onClick={() => {
                    onChange(option.id);
                    setOpen(false);
                  }}
                  className={`flex min-h-11 w-full items-center justify-between gap-4 rounded-lg px-3.5 py-2.5 text-left text-sm text-white transition-colors hover:bg-white/[0.08] focus-visible:bg-white/[0.08] focus-visible:outline-none ${
                    option.id === value ? "bg-white/[0.06]" : ""
                  }`}
                >
                  <span className="min-w-0 truncate font-medium">{option.label}</span>
                  {option.detail && (
                    <span className="shrink-0 text-xs text-white/50">{option.detail}</span>
                  )}
                </button>
              ))}
            </div>
          </>,
          document.body,
        )}
    </div>
  );
}

function HomeMyListRow() {
  const items = useLocalSync(() =>
    getHomeTitleStates()
      .filter((t) => t.inWatchlist)
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .map(titleStateToItem),
  );
  return items.length > 0 ? <Row title="My List" items={items} big={true} /> : null;
}

function RecommendedRow() {
  const watched = useLocalSync(() => storage.getHistory());
  const continuing = useLocalSync(() => storage.getContinue());
  const watchedStates = useLocalSync(() =>
    getHomeTitleStates()
      .filter((state) => Boolean(state.watchStatus))
      .sort((a, b) => b.updatedAt - a.updatedAt),
  );
  const liked = useLocalSync(() => storage.getLiked());
  const mostWatched = useLocalSync(() =>
    (["movie", "tv", "anime"] as const)
      .map((type) => mostWatchedByType(type))
      .filter((item): item is MediaItem => Boolean(item)),
  );
  const seeds = useMemo(() => {
    const unique = new Map<string, { item: MediaItem; source: "Watched" | "Liked" }>();
    const watchedCandidates = [
      ...continuing,
      ...watched,
      ...mostWatched,
      ...watchedStates.map((state) => titleStateToItem(state)),
    ];
    const watchedCount: Record<MediaItem["type"], number> = { movie: 0, tv: 0, anime: 0 };
    for (const item of watchedCandidates) {
      if (!item.poster || watchedCount[item.type] >= 10) continue;
      const key = `${item.type}_${item.id}`;
      if (unique.has(key)) continue;
      unique.set(key, { item, source: "Watched" });
      watchedCount[item.type] += 1;
    }
    for (const item of liked) {
      if (!item.poster) continue;
      const key = `${item.type}_${item.id}`;
      if (!unique.has(key) && watchedCount[item.type] < 10) {
        unique.set(key, { item, source: "Liked" });
        watchedCount[item.type] += 1;
      }
    }
    return Array.from(unique.values());
  }, [continuing, watched, mostWatched, watchedStates, liked]);
  const [selectedKey, setSelectedKey] = useState("");
  const selected = seeds.find(({ item }) => `${item.type}_${item.id}` === selectedKey) ?? seeds[0];
  const seed = selected?.item ?? null;
  const known = useLocalSync(() => new Set(getHomeTitleStates().map((t) => `${t.type}_${t.id}`)));

  const q = useQuery({
    queryKey: ["recommendations-personalized", seed?.type, seed?.id ?? 0],
    queryFn: () => (seed ? api.recommendations(seed.type, seed.id) : Promise.resolve([])),
    enabled: !!seed,
    staleTime: STALE_5M,
    retry: 1,
  });

  const items = useMemo(
    () =>
      (q.data ?? [])
        .filter((it: MediaItem) => it.poster && !known.has(`${it.type}_${it.id}`))
        .slice(0, 30),
    [q.data, known],
  );

  if (!seed || items.length === 0) return null;
  const options = seeds.map(({ item, source }) => ({
    id: `${item.type}_${item.id}`,
    label: item.title,
    detail: `${source} · ${item.type === "tv" ? "TV show" : item.type}`,
  }));
  const prefix = selected?.source === "Liked" ? "Because you liked" : "Because you watched";
  const titleNode = (
    <ShelfSelect
      prefix={prefix}
      value={`${seed.type}_${seed.id}`}
      options={options}
      onChange={setSelectedKey}
    />
  );
  return (
    <SectionBoundary title="Recommended for you">
      <Row title={`${prefix} ${seed.title}`} titleNode={titleNode} items={items} big={true} />
    </SectionBoundary>
  );
}

function TopOnRow() {
  const services = STUDIO_CATEGORIES.filter((category) => category.watch_provider);
  const [selectedId, setSelectedId] = useState("netflix");
  const selected = services.find((service) => service.id === selectedId) ?? services[0];
  const query = useQuery({
    queryKey: ["top-on-provider", selected.id],
    queryFn: () => fetchCategoryMedia(selected),
    staleTime: STALE_5M,
    retry: 1,
  });
  const options = services.map((service) => ({
    id: service.id,
    label: service.name,
    detail: "Streaming",
  }));

  if (query.isLoading && !query.data) return <RowSkeleton title={`Top on ${selected.name}`} />;
  if (query.isError)
    return (
      <ErrorMessage
        title={`Couldn't load Top on ${selected.name}`}
        onRetry={() => query.refetch()}
      />
    );
  if (!query.data?.length) return null;

  const titleNode: ReactNode = (
    <ShelfSelect prefix="Top on" value={selected.id} options={options} onChange={setSelectedId} />
  );
  return (
    <SectionBoundary title={`Top on ${selected.name}`}>
      <Row title={`Top on ${selected.name}`} titleNode={titleNode} items={query.data} big />
    </SectionBoundary>
  );
}

function DiscoveryRow({ definition }: { definition: (typeof ROW_DEFS)[number] }) {
  const q = useQuery({
    queryKey: [definition.key],
    queryFn: definition.fn,
    staleTime: STALE_5M,
    retry: 1,
  });
  if (q.isLoading) return <RowSkeleton title={definition.title} big count={4} />;
  if (q.isError)
    return (
      <ErrorMessage title={`Couldn't load "${definition.title}"`} onRetry={() => q.refetch()} />
    );
  return (
    <SectionBoundary title={definition.title}>
      <Row
        title={definition.title}
        items={q.data ?? []}
        badge={definition.badge}
        big
        exploreKey={definition.key}
      />
    </SectionBoundary>
  );
}

function HolidayMovieRow() {
  const activeProfile = useActiveProfile();
  const fetchPage = useCallback(
    (page: number) =>
      api
        .byKeyword("movie", CHRISTMAS_MOVIE_KEYWORD_ID, page, {
          sortBy: "vote_average.desc",
          minVoteCount: 500,
          releaseDateLte: new Date().toISOString().slice(0, 10),
        })
        .then((items) => items.filter((item) => item.poster)),
    [],
  );

  return (
    <SectionBoundary title="The Holiday Reel">
      <Row
        title="The Holiday Reel"
        fetchPage={fetchPage}
        cacheKey={`home-christmas-movies:${activeProfile?.id ?? "unselected"}`}
        big
        limit={25}
        maxPages={5}
        className="holiday-gift-row"
      />
    </SectionBoundary>
  );
}

function HomeScrollReveal({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        setVisible(true);
        observer.unobserve(element);
      },
      { rootMargin: "0px 0px -8% 0px", threshold: 0.01 },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  return (
    <div
      ref={ref}
      className={`home-scroll-reveal transition-[opacity,translate] duration-700 ease-out motion-reduce:translate-y-0 motion-reduce:transition-none motion-reduce:opacity-100 ${
        visible ? "opacity-100" : "translate-y-5 opacity-0"
      }`}
      style={{ transitionTimingFunction: "cubic-bezier(0.22, 1, 0.36, 1)" }}
    >
      {children}
    </div>
  );
}

function Home() {
  const navigate = useNavigate();
  const homeRowPreferences = useHomeRowPreferences();
  const userCollections = useUserCollections();
  const experimentalFeatures = useExperimentalFeatures();
  const [matchRevision, setMatchRevision] = useState(0);
  const personalizedHeroEnabled =
    experimentalFeatures.enabled && experimentalFeatures.personalizedHero;
  const [heroRotation] = useState(readHeroRotation);
  // Coming back from a category page lands on the exact row the user left.
  useRestoreScrollPoint();

  useEffect(() => {
    if (!experimentalFeatures.enabled || !experimentalFeatures.personalizedHero) return;
    const refreshMatches = () => setMatchRevision((revision) => revision + 1);
    window.addEventListener("pf-title-state", refreshMatches);
    window.addEventListener("pf-storage", refreshMatches);
    window.addEventListener("pf-active-profile", refreshMatches);
    return () => {
      window.removeEventListener("pf-title-state", refreshMatches);
      window.removeEventListener("pf-storage", refreshMatches);
      window.removeEventListener("pf-active-profile", refreshMatches);
    };
  }, [experimentalFeatures.enabled, experimentalFeatures.personalizedHero]);
  const trending = useQuery({
    queryKey: ["trending"],
    // Mix anime into the Trending Now row so anime titles aren't buried
    // at the bottom of the page.
    queryFn: async () => {
      const [tmdb, anime] = await Promise.all([
        api.trending("week"),
        api.seasonalAnime().catch(() => [] as MediaItem[]),
      ]);
      const picks = (anime ?? []).filter((a) => a.poster).slice(0, 5);
      if (!picks.length) return tmdb ?? [];
      const base = [...(tmdb ?? [])];
      // Interleave anime picks roughly evenly through the list
      const step = Math.max(2, Math.floor(base.length / (picks.length + 1)));
      let ai = 0;
      for (let i = 0; i < base.length; i++) {
        if (ai < picks.length && (i + 1) % step === 0) base.splice(i, 0, picks[ai++]);
      }
      while (ai < picks.length) base.push(picks[ai++]);
      return base;
    },
    staleTime: STALE_5M,
    retry: 1,
  });

  const heroAnime = useQuery({
    queryKey: ["hero-anime"],
    queryFn: () => api.heroAnime(),
    staleTime: STALE_5M,
    retry: 1,
  });

  // Today's trending picks — extra breadth on top of the weekly list.
  const heroToday = useQuery({
    queryKey: ["hero-today"],
    queryFn: () => api.trending("day"),
    staleTime: STALE_5M,
    retry: 1,
  });

  // All-time greats. /movie/top_rated page 1 is full of 70s–2000s classics, so
  // the hero can mix really old, well-loved films with this week's releases.
  const heroClassics = useQuery({
    queryKey: ["hero-classics"],
    queryFn: () => api.topMovies(),
    staleTime: 12 * 60 * 60 * 1000,
    retry: 1,
    enabled: !personalizedHeroEnabled,
  });

  const top10 = useQuery({
    queryKey: ["top10-today"],
    // Today's Top 10 spans all three catalogs — movies, series and anime.
    queryFn: async () => {
      const [tmdb, anime] = await Promise.all([
        api.trending("day"),
        api.seasonalAnime().catch(() => []),
      ]);
      const picks = (anime ?? []).filter((a) => a.poster).slice(0, 3);
      const base = [...(tmdb ?? [])];
      picks.forEach((a, i) => base.splice(Math.min(base.length, 2 + i * 3), 0, a));
      return base.slice(0, 10);
    },
    staleTime: STALE_5M,
    retry: 1,
  });

  // Personalized mode only ranks recent releases; the classic/popular pools
  // remain available for the non-personalized mix.
  const heroSelection = useMemo(() => {
    const seen = new Set<string>();
    const unique = (items: (MediaItem | undefined)[]): MediaItem[] => {
      const out: MediaItem[] = [];
      for (const it of items) {
        if (!it || it.id == null || !it.type) continue;
        const key = `${it.type}_${it.id}`;
        if (seen.has(key)) continue;
        seen.add(key);
        out.push(it);
      }
      return out;
    };

    const fresh = unique([...(trending.data ?? []), ...(heroToday.data ?? [])]);
    if (personalizedHeroEnabled) {
      const recentAnime = unique((heroAnime.data ?? []).filter((item) => isRecentHeroItem(item)));
      return {
        items: selectPersonalizedHeroItems(
          [...fresh, ...recentAnime],
          getMatchPercentile,
          Date.now(),
          HERO_SLOTS,
        ),
        scoreRevision: matchRevision,
      };
    }

    const classics = unique(
      (heroClassics.data ?? []).filter((it: MediaItem) => {
        const year = Number(it.year);
        return Number.isFinite(year) && year > 0 && year <= HERO_CLASSIC_CUTOFF;
      }),
    );
    const anime = unique((heroAnime.data ?? []).slice(0, 2));

    const pool = mixHeroPool(fresh, classics);
    if (anime.length) {
      const step = Math.max(2, Math.floor(pool.length / (anime.length + 1)));
      anime.forEach((entry, i) => pool.splice(Math.min(pool.length, (i + 1) * step), 0, entry));
    }
    if (!pool.length) return { items: [], scoreRevision: matchRevision };

    // Step a few titles per visit (not one) so the billboard visibly changes.
    const start = (heroRotation * 3) % pool.length;
    return {
      items: [...pool.slice(start), ...pool.slice(0, start)].slice(0, HERO_SLOTS),
      scoreRevision: matchRevision,
    };
  }, [
    trending.data,
    heroToday.data,
    heroClassics.data,
    heroAnime.data,
    heroRotation,
    personalizedHeroEnabled,
    matchRevision,
  ]);
  const heroItems = heroSelection.items;

  const profile = useActiveProfile();
  const cont = useContinueRow(profile?.id ?? null);

  const openCategory = (category: BrandCategory) => {
    // Arming the return target is what makes Back feel like closing a popup:
    // it pops history (restoring the exact scroll) instead of pushing a route.
    markReturnTarget();
    navigate({ to: "/explore", search: { category: category.id } });
  };

  const openAward = (award: { id: string }) => {
    markReturnTarget();
    navigate({ to: "/awards", search: { award: award.id } });
  };

  const homeRows: Record<string, ReactNode> = {
    continueWatching:
      cont.length > 0 ? (
        <Row
          title={profile?.name ? `Continue Watching for ${profile.name}` : "Continue Watching"}
          items={cont}
          continueMode
          big
          lazy={false}
          className="!mt-0"
        />
      ) : null,
    top10: top10.data?.length ? <Top10Row title="Top 10 in My Country" items={top10.data} /> : null,
    liveTv: (
      <DeferredSection placeholderHeight={0}>
        <LiveChannelsRow variant="home" />
      </DeferredSection>
    ),
    trending: trending.isLoading ? (
      <RowSkeleton title="Pure Heart Hits" />
    ) : (
      <Row title="Pure Heart Hits" items={trending.data ?? []} big exploreKey="trending" />
    ),
    holidayReel: <HolidayMovieRow />,
    myList: <HomeMyListRow />,
    userCollections: (
      <CollectionsHomeRow
        collections={userCollections}
        onCollectionClick={(collection) =>
          void navigate({ to: "/collections", search: { collection } })
        }
        onAddCollection={() => void navigate({ to: "/categories", search: { create: true } })}
      />
    ),
    services: <BrandRow title="Services" categories={STUDIO_CATEGORIES} onSelect={openCategory} />,
    productions: (
      <BrandRow title="Productions" categories={PRODUCTION_CATEGORIES} onSelect={openCategory} />
    ),
    topOnService: (
      <DeferredSection>
        <TopOnRow />
      </DeferredSection>
    ),
    recommended: (
      <DeferredSection>
        <RecommendedRow />
      </DeferredSection>
    ),
    forYou: (
      <>
        <DeferredSection>
          <HighMatchRow />
        </DeferredSection>
        <ChristmasShelves variant="home" shelf="family" />
      </>
    ),
    genres: (
      <DeferredSection>
        <GenreRow />
      </DeferredSection>
    ),
    newWave: (
      <DeferredSection fallback={<RowSkeleton title={ROW_DEFS[0].title} big count={4} />}>
        <DiscoveryRow definition={ROW_DEFS[0]} />
      </DeferredSection>
    ),
    popularTv: (
      <DeferredSection fallback={<RowSkeleton title={ROW_DEFS[1].title} big count={4} />}>
        <DiscoveryRow definition={ROW_DEFS[1]} />
      </DeferredSection>
    ),
    topMovies: (
      <DeferredSection fallback={<RowSkeleton title={ROW_DEFS[2].title} big count={4} />}>
        <DiscoveryRow definition={ROW_DEFS[2]} />
      </DeferredSection>
    ),
    seasonalAnime: (
      <DeferredSection fallback={<RowSkeleton title={ROW_DEFS[3].title} big count={4} />}>
        <DiscoveryRow definition={ROW_DEFS[3]} />
      </DeferredSection>
    ),
    awards: (
      <DeferredSection>
        <AwardsRow onSelect={openAward} />
      </DeferredSection>
    ),
    airingTv: (
      <DeferredSection fallback={<RowSkeleton title={ROW_DEFS[4].title} big count={4} />}>
        <DiscoveryRow definition={ROW_DEFS[4]} />
      </DeferredSection>
    ),
    nostalgia: (
      <>
        <BrandRow title="Nostalgia" categories={NOSTALGIA_CATEGORIES} onSelect={openCategory} />
        <ChristmasShelves variant="home" shelf="comedy" />
      </>
    ),
    topAnime: (
      <DeferredSection fallback={<RowSkeleton title={ROW_DEFS[5].title} big count={4} />}>
        <DiscoveryRow definition={ROW_DEFS[5]} />
      </DeferredSection>
    ),
    franchises: (
      <BrandRow title="Franchises" categories={FRANCHISE_CATEGORIES} onSelect={openCategory} />
    ),
    upcoming: (
      <DeferredSection fallback={<RowSkeleton title={ROW_DEFS[6].title} big count={4} />}>
        <DiscoveryRow definition={ROW_DEFS[6]} />
      </DeferredSection>
    ),
  };
  return (
    <main className="min-h-screen">
      <SectionBoundary title="Featured">
        {trending.isLoading ? (
          <HeroSkeleton />
        ) : trending.isError || !trending.data?.length ? (
          <div className="pt-24">
            <ErrorMessage
              title="Couldn't load featured titles"
              message="Check your connection and try again."
              onRetry={() => trending.refetch()}
            />
          </div>
        ) : (
          <Hero items={heroItems} />
        )}
      </SectionBoundary>

      <div className="relative space-y-4 pt-25 sm:-mt-[30px] sm:pt-0">
        {homeRowPreferences.order.map((id) =>
          homeRowPreferences.hidden.includes(id) ? null : id === "continueWatching" ? (
            <div key={id}>{homeRows[id]}</div>
          ) : (
            <HomeScrollReveal key={id}>{homeRows[id]}</HomeScrollReveal>
          ),
        )}
      </div>
    </main>
  );
}
