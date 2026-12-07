import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@/lib/dataFetch";
import { toast } from "sonner";
import {
  AlertTriangle,
  Bell,
  BellRing,
  Calendar,
  Check,
  ChevronLeft,
  ChevronDown,
  ChevronRight,
  Film,
  RefreshCw,
  X,
} from "lucide-react";
import { api, type MediaItem } from "@/lib/api";
import { addTracked, getTrackedList, removeTracked, subscribeTracked } from "@/lib/tracking";
import type { TrackedTitle } from "@/lib/tracking";
import { useTitleModalActions } from "@/lib/titleModalContext";
import { useEpisodeSpoilerState } from "@/lib/spoilerShield";
import { useAllTitles, type TitleState } from "@/lib/titleState";
import { getEnglishCollectionBackdrop } from "@/lib/collectionArtwork";

export const Route = createFileRoute("/upcoming")({
  head: () => ({
    meta: [
      { title: "Upcoming & New — Movies, Shows & Anime" },
      {
        name: "description",
        content: "Countdown to the newest movies, TV series and anime releases.",
      },
      { property: "og:title", content: "Upcoming & New — Movies, Shows & Anime" },
      { property: "og:description", content: "Countdown to the newest movies, TV series and anime releases." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: UpcomingPage,
});

/* ── Helpers ──────────────────────────────────────────────────────────── */

// Horizontal padding that respects the safe area on notched phones.
const SAFE_X =
  "pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] " +
  "md:pl-[max(3rem,env(safe-area-inset-left))] md:pr-[max(3rem,env(safe-area-inset-right))]";

const RELEASE_FONT = '"Inter Variable", system-ui, sans-serif';

/** How many date groups render at first, and how many more each time you reach the bottom. */
const DAYS_PER_PAGE = 10;
type ReleaseLimit = 5 | 10 | 25 | 50 | "all";
type ReleaseTypeFilter = "all" | MediaItem["type"];

const RELEASE_LIMIT_OPTIONS: {
  id: ReleaseLimit;
  label: string;
  detail: string;
}[] = [
  { id: 5, label: "Top 5", detail: "per day" },
  { id: 10, label: "Popular", detail: "Top 10 per day" },
  { id: 25, label: "Top 25", detail: "per day" },
  { id: 50, label: "Top 50", detail: "per day" },
  { id: "all", label: "All releases", detail: "No limit" },
];

const RELEASE_TYPE_OPTIONS: { id: ReleaseTypeFilter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "movie", label: "Movies" },
  { id: "tv", label: "TV Shows" },
  { id: "anime", label: "Anime" },
];

function parseToLocalMidnight(dateStr: string | undefined | null): Date | null {
  if (!dateStr) return null;
  const cleanStr = dateStr.split("T")[0];
  const parts = cleanStr.split("-");
  if (parts.length === 3) {
    return new Date(+parts[0], +parts[1] - 1, +parts[2], 0, 0, 0, 0);
  }
  const d = new Date(dateStr);
  d.setHours(0, 0, 0, 0);
  return d;
}

function toYMD(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function useTrackedList(): TrackedTitle[] {
  const [list, setList] = useState<TrackedTitle[]>(() => getTrackedList());
  useEffect(() => subscribeTracked(() => setList(getTrackedList())), []);
  return list;
}

function titleStateToItem(title: TitleState): MediaItem {
  return {
    id: title.id,
    type: title.type,
    title: title.title,
    overview: title.overview ?? "",
    poster: title.poster ?? "",
    backdrop: title.backdrop ?? "",
    year: title.year,
    rating: title.rating,
  };
}

type Row = MediaItem & {
  computedDate: Date;
  daysLeft: number;
  displayEpisode?: string;
};

/** Reads an optional string field off an item without needing it on the MediaItem type. */
function optionalString(item: MediaItem, key: string): string | undefined {
  const value = (item as unknown as Record<string, unknown>)[key];
  return typeof value === "string" && value ? value : undefined;
}

/** Use the title's backdrop rather than episode-specific artwork. */
function thumbnailFor(r: Row): string | undefined {
  return r.backdrop || r.poster || undefined;
}

function episodeNameFor(r: Row): string | undefined {
  return optionalString(r, "nextEpisodeName") || optionalString(r, "nextEpisodeTitle");
}

/* ── Page ─────────────────────────────────────────────────────────────── */

function UpcomingPage() {
  const { open: openTitleModal } = useTitleModalActions();
  const [mounted, setMounted] = useState(false);
  const [visibleDays, setVisibleDays] = useState(DAYS_PER_PAGE);
  const [catalogPage, setCatalogPage] = useState(1);
  const [releaseLimit, setReleaseLimit] = useState<ReleaseLimit>(10);
  const [releaseDate, setReleaseDate] = useState("all");
  const [releaseType, setReleaseType] = useState<ReleaseTypeFilter>("all");
  const [movieItems, setMovieItems] = useState<MediaItem[]>([]);
  const [airingItems, setAiringItems] = useState<MediaItem[]>([]);
  const [seasonalItems, setSeasonalItems] = useState<MediaItem[]>([]);
  const [premiereItems, setPremiereItems] = useState<MediaItem[]>([]);
  const trackedList = useTrackedList();
  const [trackedBackdrops, setTrackedBackdrops] = useState<Record<string, string>>({});
  const allTitles = useAllTitles();
  const myListTitles = useMemo(
    () => allTitles.filter((title) => title.inWatchlist).map(titleStateToItem),
    [allTitles],
  );
  const myListKey = useMemo(
    () => myListTitles.map((item) => `${item.type}:${item.id}`).sort(),
    [myListTitles],
  );
  const myListUpcomingQ = useQuery({
    queryKey: ["upcoming-my-list-week", myListKey],
    queryFn: () => api.upcomingFromMyList(myListTitles),
    enabled: myListTitles.length > 0,
    retry: 1,
  });

  const upMoviesQ = useQuery({
    queryKey: catalogPage === 1 ? ["upcoming-movies-v3"] : ["upcoming-movies-v3", catalogPage],
    queryFn: () => api.upcoming(catalogPage),
    retry: 1,
  });
  const airingTvQ = useQuery({
    queryKey:
      catalogPage === 1 ? ["upcoming-airing-tv-v2"] : ["upcoming-airing-tv-v2", catalogPage],
    queryFn: () => api.airingTv(catalogPage),
    retry: 1,
  });
  const seasonalQ = useQuery({
    queryKey: catalogPage === 1 ? ["upcoming-seasonal"] : ["upcoming-seasonal", catalogPage],
    queryFn: () => api.seasonalAnime(catalogPage),
    retry: 1,
  });
  const tvPremieresQ = useQuery({
    queryKey: ["upcoming-tv-premieres-page-v2", catalogPage],
    queryFn: () => api.tvPremieresPage(catalogPage),
    retry: 1,
  });
  const animePremieresQ = useQuery({
    queryKey: ["upcoming-anime-premieres-v2", catalogPage],
    queryFn: () => api.animePremieres(catalogPage),
    retry: 1,
  });

  useEffect(() => setMounted(true), []);

  useEffect(() => {
    let active = true;
    setTrackedBackdrops(
      Object.fromEntries(
        trackedList.map((title) => [`${title.type}:${title.id}`, title.backdrop ?? ""]),
      ),
    );
    void Promise.all(
      trackedList.map(async (title) => {
        const key = `${title.type}:${title.id}`;
        try {
          const backdrop = await getEnglishCollectionBackdrop(title.type, Number(title.id));
          return [key, backdrop || title.backdrop || ""] as const;
        } catch (error) {
          console.warn("[upcoming] Couldn't load English tracked-title backdrop", error);
          return [key, title.backdrop || ""] as const;
        }
      }),
    ).then((entries) => {
      if (active) setTrackedBackdrops(Object.fromEntries(entries));
    });
    return () => {
      active = false;
    };
  }, [trackedList]);

  const { isFetching: moviesLoading, refetch: refetchMovies } = upMoviesQ;
  const { isFetching: airingLoading, refetch: refetchAiring } = airingTvQ;
  const { isFetching: seasonalLoading, refetch: refetchSeasonal } = seasonalQ;
  const { isFetching: premieresLoading, refetch: refetchPremieres } = tvPremieresQ;
  const { isFetching: animeLoading, refetch: refetchAnime } = animePremieresQ;
  const pageLoading =
    moviesLoading || airingLoading || seasonalLoading || premieresLoading || animeLoading;
  const anyLoading = pageLoading;
  useEffect(() => {
    if (!mounted || !anyLoading) return;
    let attempts = 0;
    const check = () => {
      if (attempts >= 3) return;
      attempts++;
      if (moviesLoading) void refetchMovies();
      if (airingLoading) void refetchAiring();
      if (seasonalLoading) void refetchSeasonal();
      if (premieresLoading) void refetchPremieres();
      if (animeLoading) void refetchAnime();
      if (pageLoading) {
        setTimeout(check, 10000);
      }
    };
    const t = setTimeout(check, 10000);
    return () => clearTimeout(t);
  }, [
    mounted,
    anyLoading,
    catalogPage,
    pageLoading,
    moviesLoading,
    refetchMovies,
    airingLoading,
    refetchAiring,
    seasonalLoading,
    refetchSeasonal,
    premieresLoading,
    refetchPremieres,
    animeLoading,
    refetchAnime,
  ]);

  const appendUnique = (previous: MediaItem[], additions: MediaItem[] | undefined) => {
    if (!additions?.length) return previous;
    const items = new Map(previous.map((item) => [`${item.type}-${item.id}`, item]));
    for (const item of additions) items.set(`${item.type}-${item.id}`, item);
    return [...items.values()];
  };
  useEffect(() => setMovieItems((items) => appendUnique(items, upMoviesQ.data)), [upMoviesQ.data]);
  useEffect(() => setAiringItems((items) => appendUnique(items, airingTvQ.data)), [airingTvQ.data]);
  useEffect(
    () => setSeasonalItems((items) => appendUnique(items, seasonalQ.data)),
    [seasonalQ.data],
  );
  useEffect(
    () => setPremiereItems((items) => appendUnique(items, tvPremieresQ.data)),
    [tvPremieresQ.data],
  );
  useEffect(
    () => setPremiereItems((items) => appendUnique(items, animePremieresQ.data)),
    [animePremieresQ.data],
  );

  const today = useMemo(() => {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    return d;
  }, []);
  const trackedItems = useMemo(
    () =>
      trackedList.flatMap((title): Row[] => {
        const computedDate = parseToLocalMidnight(title.releaseDate);
        const id = Number(title.id);
        if (!computedDate || !Number.isFinite(id)) return [];
        return [
          {
            id,
            type: title.type,
            title: title.title,
            overview: "",
            poster: title.poster ?? "",
            backdrop: trackedBackdrops[`${title.type}:${title.id}`] ?? title.backdrop ?? "",
            computedDate,
            daysLeft: Math.round((computedDate.getTime() - today.getTime()) / 86400000),
          },
        ];
      }),
    [trackedList, today, trackedBackdrops],
  );

  const processItems = useCallback(
    (items: MediaItem[]): Row[] => {
      const rows: Row[] = [];
      for (const it of items) {
        const targetDate = parseToLocalMidnight(it.nextEpisodeDate);
        const displayEpisode =
          it.type !== "movie"
            ? `Season ${it.nextEpisodeSeason ?? 1}, Episode ${it.nextEpisodeNumber ?? 1}`
            : undefined;

        const finalDate = targetDate || parseToLocalMidnight(it.releaseDate);
        if (!finalDate) continue;

        const diffTime = finalDate.getTime() - today.getTime();
        const daysLeft = Math.round(diffTime / 86400000);

        rows.push({ ...it, computedDate: finalDate, daysLeft, displayEpisode });
      }
      return rows;
    },
    [today],
  );

  const movies = useMemo(
    () => processItems(movieItems).filter((i) => i.type === "movie" && i.daysLeft >= 0),
    [movieItems, processItems],
  );
  const tv = useMemo(
    () => processItems(airingItems).filter((i) => i.type === "tv" && i.daysLeft >= 0),
    [airingItems, processItems],
  );
  const anime = useMemo(
    () =>
      processItems([...seasonalItems, ...premiereItems]).filter(
        (i) => i.type === "anime" && i.daysLeft >= 0,
      ),
    [seasonalItems, premiereItems, processItems],
  );
  const premieres = useMemo(
    () => processItems(premiereItems).filter((i) => i.type === "tv" && i.daysLeft >= 0),
    [premiereItems, processItems],
  );
  const todayKey = toYMD(today);
  const weekEnd = new Date(today);
  weekEnd.setDate(weekEnd.getDate() + 6);
  const weekEndKey = toYMD(weekEnd);
  const myListThisWeek = useMemo(
    () =>
      processItems(myListUpcomingQ.data ?? [])
        .filter((item) => {
          const date = toYMD(item.computedDate);
          return date >= todayKey && date <= weekEndKey;
        })
        .sort(
          (a, b) =>
            a.computedDate.getTime() - b.computedDate.getTime() || a.title.localeCompare(b.title),
        ),
    [myListUpcomingQ.data, processItems, todayKey, weekEndKey],
  );

  // Everything in one list, deduped (a show can be on the air and premiering),
  // then grouped by release day, soonest first.
  const dayGroups = useMemo(() => {
    const seen = new Set<string>();
    const merged: Row[] = [];
    for (const r of [...movies, ...tv, ...anime, ...premieres]) {
      const key = `${r.type}-${r.id}-${toYMD(r.computedDate)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      merged.push(r);
    }
    merged.sort(
      (a, b) =>
        a.computedDate.getTime() - b.computedDate.getTime() || a.title.localeCompare(b.title),
    );

    const map = new Map<string, { date: Date; daysLeft: number; items: Row[] }>();
    for (const r of merged) {
      const key = toYMD(r.computedDate);
      const group = map.get(key);
      if (group) group.items.push(r);
      else map.set(key, { date: r.computedDate, daysLeft: r.daysLeft, items: [r] });
    }
    return [...map.values()];
  }, [movies, tv, anime, premieres]);
  const visibleDayGroups = useMemo(
    () =>
      dayGroups
        .map((group) => ({
          ...group,
          items: group.items.filter(
            (item) =>
              (releaseType === "all" || item.type === releaseType) &&
              (releaseDate === "all" || toYMD(item.computedDate) === releaseDate),
          ),
        }))
        .filter((group) => group.items.length > 0),
    [dayGroups, releaseDate, releaseType],
  );

  const loading =
    !mounted ||
    (dayGroups.length === 0 &&
      myListThisWeek.length === 0 &&
      (pageLoading || (myListTitles.length > 0 && myListUpcomingQ.isLoading)));
  const errored =
    dayGroups.length === 0 &&
    myListThisWeek.length === 0 &&
    upMoviesQ.isError &&
    airingTvQ.isError &&
    seasonalQ.isError &&
    tvPremieresQ.isError &&
    animePremieresQ.isError;

  const sentinelRef = useRef<HTMLDivElement>(null);
  const hasMoreDays = visibleDays < dayGroups.length;
  const hasMorePages = catalogPage < 500;
  const requestedPage = useRef(1);
  const loadNextPage = useCallback(() => {
    if (pageLoading || catalogPage >= 500 || requestedPage.current !== catalogPage) return;
    requestedPage.current = catalogPage + 1;
    setCatalogPage(requestedPage.current);
  }, [catalogPage, pageLoading]);
  useEffect(() => {
    const node = sentinelRef.current;
    if (!node || (!hasMoreDays && !hasMorePages)) return;
    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          if (hasMoreDays) {
            setVisibleDays((n) => n + DAYS_PER_PAGE);
          } else loadNextPage();
        }
      },
      { rootMargin: "0px" },
    );
    io.observe(node);
    return () => io.disconnect();
  }, [hasMoreDays, hasMorePages, loadNextPage, visibleDays, catalogPage]);

  return (
    <div className="ww-page-enter pt-20 md:pt-24 min-h-[100dvh] bg-[#09090b]">
      <div className={`pb-[calc(4rem+env(safe-area-inset-bottom))] ${SAFE_X}`}>
        {loading ? (
          <UpcomingSkeleton />
        ) : errored ? (
          <div className="flex items-center gap-3 rounded-xl border border-white/10 bg-white/5 px-5 py-4">
            <AlertTriangle className="text-[var(--brand)] shrink-0" size={18} />
            <p className="text-sm text-white/70">Couldn't load upcoming releases right now.</p>
            <button
              type="button"
              onClick={() => {
                void upMoviesQ.refetch();
                void airingTvQ.refetch();
                void seasonalQ.refetch();
                void tvPremieresQ.refetch();
                void animePremieresQ.refetch();
              }}
              className="ml-auto flex items-center gap-1.5 text-sm font-semibold px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white transition-colors"
            >
              <RefreshCw size={14} /> Retry
            </button>
          </div>
        ) : (
          <div className="space-y-10 md:space-y-12">
            {dayGroups.length > 0 && (
              <div className="no-scrollbar flex max-w-full items-center gap-2 overflow-x-auto pb-1">
                <ReleaseDateMenu value={releaseDate} onChange={setReleaseDate} />
                <div
                  role="group"
                  aria-label="Filter releases by type"
                  className="flex shrink-0 items-center gap-1 rounded-full bg-[#1d1d1f] p-1 shadow-[inset_0_1px_0_rgba(255,255,255,0.12),0_8px_24px_rgba(0,0,0,0.28)]"
                  style={{ fontFamily: RELEASE_FONT }}
                >
                  {RELEASE_TYPE_OPTIONS.map((option) => (
                    <button
                      key={option.id}
                      type="button"
                      aria-pressed={releaseType === option.id}
                      onClick={() => setReleaseType(option.id)}
                      className={`shrink-0 rounded-full px-4 py-2 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white ${
                        releaseType === option.id
                          ? "bg-gradient-to-b from-[#555557] to-[#373739] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.22)]"
                          : "text-white/65 hover:bg-white/[0.07] hover:text-white"
                      }`}
                    >
                      {option.label}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  disabled={releaseDate === "all" && releaseType === "all" && releaseLimit === 10}
                  onClick={() => {
                    setReleaseDate("all");
                    setReleaseType("all");
                    setReleaseLimit(10);
                  }}
                  className="inline-flex min-h-10 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-3 text-sm font-semibold text-white/70 transition hover:bg-white/[0.08] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white disabled:cursor-default disabled:opacity-40 disabled:hover:bg-transparent"
                >
                  <X size={14} />
                  Clear filters
                </button>
                <ReleaseLimitMenu value={releaseLimit} onChange={setReleaseLimit} />
              </div>
            )}
            <MyListThisWeek
              titlesCount={myListTitles.length}
              items={myListThisWeek}
              loading={myListUpcomingQ.isLoading}
              error={myListUpcomingQ.isError}
              onRetry={() => void myListUpcomingQ.refetch()}
              trackedItems={trackedItems}
              trackedList={trackedList}
              openTitleModal={openTitleModal}
            />
            {visibleDayGroups.length === 0 ? (
              <div className="flex items-center gap-3 py-6 text-sm text-white">
                {dayGroups.length === 0
                  ? "Nothing else is scheduled right now. Check back soon."
                  : "No releases match these filters. Try another date or type."}
              </div>
            ) : null}
            {visibleDayGroups.slice(0, visibleDays).map((group) => (
              <DaySection
                key={toYMD(group.date)}
                date={group.date}
                daysLeft={group.daysLeft}
                items={group.items}
                releaseLimit={releaseLimit}
                trackedList={trackedList}
                openTitleModal={openTitleModal}
              />
            ))}
            {(hasMoreDays || hasMorePages) && (
              <div ref={sentinelRef} className="h-px" aria-hidden="true" />
            )}
            {hasMorePages && !pageLoading && (
              <button
                type="button"
                onClick={loadNextPage}
                className="mx-auto block rounded-lg bg-white/[0.08] px-4 py-2 text-sm font-semibold text-white/75 transition hover:bg-white/[0.14] hover:text-white"
              >
                Load more releases
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function ReleaseLimitMenu({
  value,
  onChange,
}: {
  value: ReleaseLimit;
  onChange: (value: ReleaseLimit) => void;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [popupPosition, setPopupPosition] = useState({ top: 0, right: 0 });
  const selected = RELEASE_LIMIT_OPTIONS.find((option) => option.id === value);
  const selectedLabel = selected
    ? `${selected.label} · ${selected.detail}`
    : "Popular · Top 10 per day";

  useEffect(() => {
    if (!open) return;
    const closeOnOutside = (event: PointerEvent) => {
      if (!ref.current?.contains(event.target as Node)) setOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    const closeOnScroll = () => setOpen(false);
    document.addEventListener("pointerdown", closeOnOutside);
    document.addEventListener("keydown", closeOnEscape);
    document.addEventListener("scroll", closeOnScroll, true);
    return () => {
      document.removeEventListener("pointerdown", closeOnOutside);
      document.removeEventListener("keydown", closeOnEscape);
      document.removeEventListener("scroll", closeOnScroll, true);
    };
  }, [open]);

  return (
    <div ref={ref} className="relative z-20 shrink-0">
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => {
          if (!open) {
            const rect = triggerRef.current?.getBoundingClientRect();
            if (rect)
              setPopupPosition({ top: rect.bottom + 8, right: window.innerWidth - rect.right });
          }
          setOpen((current) => !current);
        }}
        className="inline-flex min-h-10 shrink-0 items-center gap-2 whitespace-nowrap rounded-full px-3.5 py-2 text-sm font-semibold text-white/90 shadow-[0_12px_30px_rgba(0,0,0,0.35),inset_0_1px_0_rgba(255,255,255,0.12)] transition hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
        style={{
          fontFamily: RELEASE_FONT,
          background: "linear-gradient(180deg, #343436 0%, #272729 28%, #1d1d1f 100%)",
        }}
      >
        <span>Release threshold</span>
        <span className="text-xs font-medium text-white/60">{selectedLabel}</span>
        <ChevronDown
          size={15}
          aria-hidden="true"
          className={`text-white/60 transition-transform ${open ? "rotate-180" : ""}`}
        />
      </button>
      {open && (
        <div
          role="menu"
          aria-label="Releases shown per day"
          className="fixed z-[1000] w-[min(280px,calc(100vw-32px))] rounded-2xl p-1.5 shadow-[0_24px_60px_-12px_rgba(0,0,0,0.85),inset_0_1px_0_rgba(255,255,255,0.12)]"
          style={{
            top: popupPosition.top,
            right: popupPosition.right,
            background: "linear-gradient(180deg, #303032 0%, #202022 24%, #18181a 100%)",
          }}
        >
          {RELEASE_LIMIT_OPTIONS.map((option) => (
            <button
              key={option.id}
              type="button"
              role="menuitemradio"
              aria-checked={option.id === value}
              onClick={() => {
                onChange(option.id);
                setOpen(false);
              }}
              className={`flex min-h-11 w-full items-center justify-between gap-3 rounded-lg px-3.5 py-2.5 text-left text-sm text-white transition-colors hover:bg-white/[0.08] focus-visible:bg-white/[0.08] focus-visible:outline-none ${
                option.id === value ? "bg-white/[0.06]" : ""
              }`}
              style={{ fontFamily: RELEASE_FONT }}
            >
              <span className="min-w-0 truncate font-medium">{option.label}</span>
              <span className="flex shrink-0 items-center gap-2 text-xs text-white/50">
                {option.detail}
                {option.id === value && <Check size={14} className="text-white/80" />}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function ReleaseDateMenu({ value, onChange }: { value: string; onChange: (date: string) => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [popupPosition, setPopupPosition] = useState({ top: 0, left: 0 });
  const [displayMonth, setDisplayMonth] = useState(() => {
    const selected = value === "all" ? new Date() : new Date(`${value}T12:00:00`);
    return new Date(selected.getFullYear(), selected.getMonth(), 1);
  });
  const selectedLabel =
    value === "all" ? "All dates" : new Date(`${value}T12:00:00`).toLocaleDateString();
  const daysInMonth = new Date(
    displayMonth.getFullYear(),
    displayMonth.getMonth() + 1,
    0,
  ).getDate();
  const firstWeekday = new Date(displayMonth.getFullYear(), displayMonth.getMonth(), 1).getDay();
  const calendarDays = [
    ...Array.from({ length: firstWeekday }, () => null),
    ...Array.from({ length: daysInMonth }, (_, index) => index + 1),
  ];
  const today = toYMD(new Date());

  useEffect(() => {
    if (value === "all") return;
    const selected = new Date(`${value}T12:00:00`);
    setDisplayMonth(new Date(selected.getFullYear(), selected.getMonth(), 1));
  }, [value]);

  useEffect(() => {
    if (!open) return;
    const closeOnOutside = (event: PointerEvent) => {
      if (!ref.current?.contains(event.target as Node)) setOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    const closeOnScroll = () => setOpen(false);
    document.addEventListener("pointerdown", closeOnOutside);
    document.addEventListener("keydown", closeOnEscape);
    document.addEventListener("scroll", closeOnScroll, true);
    return () => {
      document.removeEventListener("pointerdown", closeOnOutside);
      document.removeEventListener("keydown", closeOnEscape);
      document.removeEventListener("scroll", closeOnScroll, true);
    };
  }, [open]);

  return (
    <div ref={ref} className="relative z-20 shrink-0">
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => {
          if (!open) {
            const rect = triggerRef.current?.getBoundingClientRect();
            if (rect) setPopupPosition({ top: rect.bottom + 8, left: rect.left });
          }
          setOpen((current) => !current);
        }}
        className="inline-flex min-h-10 shrink-0 items-center gap-2 whitespace-nowrap rounded-full px-4 py-2 text-sm font-semibold text-white/90 shadow-[0_8px_22px_rgba(0,0,0,0.3),inset_0_1px_0_rgba(255,255,255,0.14)] transition hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
        style={{
          fontFamily: RELEASE_FONT,
          background: "linear-gradient(180deg, #39393b 0%, #2b2b2d 32%, #202022 100%)",
        }}
      >
        <Calendar size={15} className="text-white" />
        <span>{selectedLabel}</span>
        <ChevronDown
          size={15}
          aria-hidden="true"
          className={`text-white/80 transition-transform ${open ? "rotate-180" : ""}`}
        />
      </button>
      {open && (
        <div
          role="dialog"
          aria-label="Choose a release date"
          className="fixed z-[1000] w-[min(300px,calc(100vw-32px))] rounded-2xl p-3 shadow-[0_24px_60px_-12px_rgba(0,0,0,0.85),inset_0_1px_0_rgba(255,255,255,0.12)]"
          style={{
            top: popupPosition.top,
            left: popupPosition.left,
            background: "linear-gradient(180deg, #333335 0%, #222224 28%, #19191b 100%)",
            fontFamily: RELEASE_FONT,
          }}
        >
          <div className="mb-3 flex items-center justify-between">
            <button
              type="button"
              aria-label="Previous month"
              onClick={() =>
                setDisplayMonth((month) => new Date(month.getFullYear(), month.getMonth() - 1, 1))
              }
              className="grid h-9 w-9 place-items-center rounded-full text-white/70 transition hover:bg-white/[0.1] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
            >
              <ChevronLeft size={17} />
            </button>
            <div className="text-sm font-semibold text-white">
              {displayMonth.toLocaleDateString(undefined, { month: "long", year: "numeric" })}
            </div>
            <button
              type="button"
              aria-label="Next month"
              onClick={() =>
                setDisplayMonth((month) => new Date(month.getFullYear(), month.getMonth() + 1, 1))
              }
              className="grid h-9 w-9 place-items-center rounded-full text-white/70 transition hover:bg-white/[0.1] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
            >
              <ChevronRight size={17} />
            </button>
          </div>
          <div className="mb-1 grid grid-cols-7 text-center text-[11px] font-semibold uppercase text-white/40">
            {["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"].map((day) => (
              <span key={day} className="py-2">
                {day}
              </span>
            ))}
          </div>
          <div className="grid grid-cols-7 gap-y-1 text-center">
            {calendarDays.map((day, index) => {
              if (day === null) return <span key={`blank-${index}`} aria-hidden="true" />;
              const date = new Date(displayMonth.getFullYear(), displayMonth.getMonth(), day);
              const dateKey = toYMD(date);
              const selected = value === dateKey;
              return (
                <button
                  key={dateKey}
                  type="button"
                  aria-label={date.toLocaleDateString(undefined, {
                    weekday: "long",
                    month: "long",
                    day: "numeric",
                    year: "numeric",
                  })}
                  aria-pressed={selected}
                  onClick={() => {
                    onChange(dateKey);
                    setOpen(false);
                  }}
                  className={`mx-auto grid h-9 w-9 place-items-center rounded-full text-sm transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white ${
                    selected
                      ? "bg-white text-[#171719] font-bold"
                      : dateKey === today
                        ? "border border-white/40 text-white"
                        : "text-white/75 hover:bg-white/[0.12] hover:text-white"
                  }`}
                >
                  {day}
                </button>
              );
            })}
          </div>
          <div className="mt-3 border-t border-white/[0.08] pt-2">
            <button
              type="button"
              aria-pressed={value === "all"}
              onClick={() => {
                onChange("all");
                setOpen(false);
              }}
              className="flex min-h-10 w-full items-center justify-between rounded-lg px-2.5 text-left text-sm font-medium text-white/75 transition hover:bg-white/[0.08] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
            >
              All dates
              {value === "all" && <Check size={14} className="text-white" />}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/* ── One day ──────────────────────────────────────────────────────────── */

// Cards keep a fixed minimum width, so a day with one release shows one card
// at its normal size instead of stretching across the whole row.
const GRID_STYLE = {
  gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 300px), 1fr))",
};

function dayHeading(date: Date, daysLeft: number) {
  const label =
    daysLeft <= 0
      ? "Today"
      : daysLeft === 1
        ? "Tomorrow"
        : date.toLocaleDateString(undefined, { weekday: "long" });
  const sameYear = date.getFullYear() === new Date().getFullYear();
  const sub = date.toLocaleDateString(
    undefined,
    sameYear
      ? { month: "long", day: "numeric" }
      : { month: "long", day: "numeric", year: "numeric" },
  );
  return { label, sub };
}

function MyListThisWeek({
  titlesCount,
  items,
  loading,
  error,
  onRetry,
  trackedItems,
  trackedList,
  openTitleModal,
}: {
  titlesCount: number;
  items: Row[];
  loading: boolean;
  error: boolean;
  onRetry: () => void;
  trackedItems: Row[];
  trackedList: TrackedTitle[];
  openTitleModal: (type: MediaItem["type"], id: number) => void;
}) {
  return (
    <section aria-label="Coming this week from My List">
      <div className="mb-4 flex items-baseline justify-between gap-3">
        <h2
          className="text-2xl font-bold leading-none text-white md:text-[28px]"
          style={{ fontFamily: RELEASE_FONT }}
        >
          Coming This Week from My List
        </h2>
      </div>
      {loading ? (
        <div className="flex gap-4 overflow-hidden">
          {[0, 1, 2].map((index) => (
            <div key={index} className="w-[min(84vw,340px)] shrink-0">
              <div className="aspect-video rounded-xl skeleton" />
              <div className="mt-3 h-4 w-2/3 rounded skeleton" />
              <div className="mt-2 h-3.5 w-1/2 rounded skeleton" />
            </div>
          ))}
        </div>
      ) : error ? (
        <div className="flex items-center gap-3 rounded-xl border border-white/10 bg-white/5 px-4 py-3 text-sm text-white/70">
          <span>Couldn’t load your upcoming list.</span>
          <button type="button" onClick={onRetry} className="ml-auto font-semibold text-white">
            Try again
          </button>
        </div>
      ) : items.length > 0 ? (
        <div className="no-scrollbar flex gap-4 overflow-x-auto pb-2">
          {items.map((item) => (
            <div
              key={`${item.type}-${item.id}-${toYMD(item.computedDate)}`}
              className="w-[min(84vw,340px)] shrink-0"
            >
              <ReleaseCard
                row={item}
                tracked={trackedList.some(
                  (title) => title.type === item.type && title.id === String(item.id),
                )}
                onOpen={() => openTitleModal(item.type, item.id)}
              />
            </div>
          ))}
        </div>
      ) : (
        <p className="py-3 text-sm font-medium text-white">
          {titlesCount > 0
            ? "Nothing from your list is scheduled for the next 7 days."
            : "Add movies, shows, or anime to My List to see your upcoming releases here."}
        </p>
      )}
      {trackedItems.length > 0 && (
        <div className="mt-6">
          <h3
            className="mb-4 text-xl font-bold leading-none text-white"
            style={{ fontFamily: RELEASE_FONT }}
          >
            Tracked
          </h3>
          <div className="grid gap-x-4 gap-y-8" style={GRID_STYLE}>
            {trackedItems.map((item) => (
              <ReleaseCard
                key={`${item.type}-${item.id}-${toYMD(item.computedDate)}`}
                row={item}
                tracked
                onOpen={() => openTitleModal(item.type, item.id)}
              />
            ))}
          </div>
        </div>
      )}
    </section>
  );
}

function DaySection({
  date,
  daysLeft,
  items,
  releaseLimit,
  trackedList,
  openTitleModal,
}: {
  date: Date;
  daysLeft: number;
  items: Row[];
  releaseLimit: ReleaseLimit;
  trackedList: TrackedTitle[];
  openTitleModal: (type: MediaItem["type"], id: number) => void;
}) {
  const { label, sub } = dayHeading(date, daysLeft);
  const visibleItems =
    releaseLimit === "all"
      ? items
      : [...items]
          .sort(
            (a, b) => (b.popularity ?? -1) - (a.popularity ?? -1) || a.title.localeCompare(b.title),
          )
          .slice(0, releaseLimit);
  return (
    <section>
      <h2 className="flex items-baseline gap-3 mb-4">
        <span
          className="text-2xl md:text-[28px] font-bold text-white leading-none"
          style={{ fontFamily: RELEASE_FONT }}
        >
          {label}
        </span>
        <span className="text-sm font-bold text-white/70" style={{ fontFamily: RELEASE_FONT }}>
          {sub}
        </span>
        <span className="ml-auto text-xs font-bold text-white/45">
          {releaseLimit !== "all" && items.length > releaseLimit
            ? `${visibleItems.length} of ${items.length} releases`
            : `${items.length} ${items.length === 1 ? "release" : "releases"}`}
        </span>
      </h2>
      <div className="grid gap-x-4 gap-y-8" style={GRID_STYLE}>
        {visibleItems.map((r) => {
          const tracked = trackedList.some((t) => t.type === r.type && t.id === String(r.id));
          return (
            <ReleaseCard
              key={`${r.type}-${r.id}`}
              row={r}
              tracked={tracked}
              onOpen={() => openTitleModal(r.type, r.id)}
            />
          );
        })}
      </div>
    </section>
  );
}

/* ── Card ─────────────────────────────────────────────────────────────── */

function ReleaseCard({
  row: r,
  tracked,
  onOpen,
}: {
  row: Row;
  tracked: boolean;
  onOpen: () => void;
}) {
  const art = thumbnailFor(r);
  const episodeNumber = r.nextEpisodeNumber ?? 1;
  const episodeSeason = r.nextEpisodeSeason ?? 1;
  const spoiler = useEpisodeSpoilerState(r.type, r.id, episodeSeason, episodeNumber);
  const spoilerHidden = r.type !== "movie" && spoiler.hidden;
  const dateLabel = r.computedDate.toLocaleDateString(undefined, {
    month: "long",
    day: "numeric",
  });
  const subtitle =
    r.type === "movie"
      ? `Releases ${dateLabel}`
      : [
          r.displayEpisode,
          spoilerHidden ? "Hidden to avoid spoilers" : episodeNameFor(r),
          !episodeNameFor(r) || spoilerHidden ? dateLabel : null,
        ]
          .filter(Boolean)
          .join(" · ");

  return (
    <div className="ww-card-enter group min-w-0">
      <button
        type="button"
        onClick={onOpen}
        aria-label={`Open ${r.title}`}
        className="relative block w-full aspect-video rounded-xl overflow-hidden bg-[#161617] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
      >
        {art ? (
          <img
            src={art}
            alt=""
            loading="lazy"
            decoding="async"
            className="h-full w-full object-cover transition duration-300 group-hover:scale-[1.04]"
          />
        ) : (
          <span className="grid h-full w-full place-items-center text-white/25">
            <Film size={28} />
          </span>
        )}
      </button>

      <div className="mt-3 flex items-start gap-3">
        <button
          type="button"
          onClick={onOpen}
          className="min-w-0 flex-1 text-left focus-visible:outline-none focus-visible:underline"
        >
          <span
            className="block text-base font-bold text-white leading-snug line-clamp-2"
            style={{ fontFamily: RELEASE_FONT }}
          >
            {r.title}
          </span>
          <span
            className="mt-0.5 block truncate text-sm font-bold text-white/65"
            style={{ fontFamily: RELEASE_FONT }}
          >
            {subtitle}
          </span>
        </button>
        <ReminderButton row={r} tracked={tracked} />
      </div>
      {spoilerHidden && (
        <button
          type="button"
          aria-label={`Reveal episode ${episodeNumber}`}
          onClick={spoiler.reveal}
          className="mt-1 rounded-md bg-[#2d2d2d] px-2.5 py-1 text-[13px] font-bold text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
        >
          Reveal
        </button>
      )}
    </div>
  );
}

/* ── Reminder button ──────────────────────────────────────────────────── */

function ReminderButton({ row, tracked }: { row: Row; tracked: boolean }) {
  return (
    <button
      type="button"
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        if (tracked) {
          removeTracked(row.type, String(row.id));
          toast("Reminder removed", { description: `You won't be reminded about ${row.title}.` });
          return;
        }
        const res = addTracked({
          type: row.type,
          id: String(row.id),
          title: row.title,
          poster: row.poster,
          backdrop: row.backdrop,
          releaseDate: toYMD(row.computedDate),
        });
        if (res === "full") {
          toast.error("Reminder limit reached", {
            description: "You can set reminders for up to 10 titles. Remove one first.",
          });
        } else if (res === "added") {
          toast.success(`Reminder set for ${row.title}`);
        }
      }}
      title={tracked ? "Remove reminder" : "Remind me"}
      aria-label={tracked ? `Remove reminder for ${row.title}` : `Remind me about ${row.title}`}
      aria-pressed={tracked}
      className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-white shadow-[0_8px_22px_rgba(0,0,0,0.3),inset_0_1px_0_rgba(255,255,255,0.2)] transition-[filter,transform] hover:brightness-125 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
      style={{ background: "linear-gradient(180deg, #555557 0%, #38383a 38%, #242426 100%)" }}
    >
      {tracked ? (
        <BellRing size={18} strokeWidth={1.8} className="text-white" />
      ) : (
        <Bell size={18} strokeWidth={1.8} className="text-white" />
      )}
    </button>
  );
}

/* ── Loading skeleton ─────────────────────────────────────────────────── */

function UpcomingSkeleton() {
  return (
    <div className="space-y-10">
      {[0, 1].map((g) => (
        <div key={g}>
          <div className="mb-4 h-7 w-48 rounded skeleton" />
          <div className="grid gap-x-4 gap-y-8" style={GRID_STYLE}>
            {Array.from({ length: g === 0 ? 5 : 3 }).map((_, i) => (
              <div key={i}>
                <div className="aspect-video rounded-xl skeleton" />
                <div className="mt-3 h-4 w-2/3 rounded skeleton" />
                <div className="mt-2 h-3.5 w-1/2 rounded skeleton" />
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
