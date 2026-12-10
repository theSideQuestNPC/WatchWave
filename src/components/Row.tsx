// =============================================================
// Row.tsx — the row layer.
//
// One component renders every shelf on Movies / TV / Anime:
//   • lazy mount — the row only fetches once it is ~700px from the
//     viewport (IntersectionObserver), so opening a page loads 3 shelves
//   • horizontal infinite paging — the next page appends when the arrow is
//     clicked or when the end of the row comes within ~700px
//   • SWR caching through lib/dataFetch (a query key is fetched once and
//     stays fresh for ROW_STALE_MS, so going back is instant)
//   • Netflix "Top 10" numerals via <MediaCard rank>
//   • hover-only arrows, hidden on touch, next card peeks at the edge
//   • fixed-height skeletons so nothing shifts while data arrives
//
// The row *data* layer lives here too: `makeRowFetcher` wraps a raw page
// source with the page-wide "one row per title" rule.
// =============================================================

import {
  memo,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Link } from "@tanstack/react-router";
import { MediaCard, type CardBadge } from "./MediaCard";
import { ErrorMessage, RowSkeleton } from "./Skeletons";
import { prefetchQuery, useQueries } from "@/lib/dataFetch";
import type { MediaItem } from "@/lib/api";
import { cancelIdleScope, queueIdleTask } from "@/lib/idlePreload";
import { queueCardPreload } from "@/lib/cardPreload";
import { Reveal } from "@/components/Reveal";
import { HolidayRowTitle } from "@/components/HolidayRowTitle";
import { ChristmasModeContext } from "@/lib/christmasModeContext";

const NF_FONT = '"League Spartan Variable", "Inter Variable", system-ui, sans-serif';
const NAV_FONT = '"Inter Variable", system-ui, sans-serif';

/** Hard cap on pages per row (~20 titles each). */
const MAX_PAGES = 6;
/** Row data is treated as fresh for this long — long enough that navigating
 *  back to a page never refetches. */
export const ROW_STALE_MS = 30 * 60 * 1000;
/** Load the next page once the row's end is this close. */
const PAGE_AHEAD_PX = 700;
/**
 * Mount + fetch a row once it is this close to the viewport. Deliberately much
 * larger than one screen: the data should arrive while the user is still two
 * rows above, so scrolling never waits on a request.
 */
const MOUNT_AHEAD_PX = 800;
/** Gap between cards, matching the flex `gap-[12px]` below. */
const CARD_GAP = 12;
/** How far past the viewport cards stay mounted, in screens (each way). */
const OVERSCAN_SCREENS = 1;
/** Rows this short aren't worth windowing. */
const VIRTUALIZE_MIN = 12;

export type FetchPage = (page: number) => Promise<MediaItem[]>;

/** Stable DOM id for a row, so genre chips can scroll straight to it. */
export const rowId = (title: string) => `row-${title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;

/** How many pages a row had loaded, kept across navigations so returning to a
 *  page restores the shelves exactly as they were left. */
const loadedPagesMemory = new Map<string, number>();
const scrollLeftMemory = new Map<string, number>();

/**
 * Right-size tile art. TMDB hands posters over at /w500/; a tile never needs
 * more than /w342/. Posters are only shrunk when the item also has a backdrop
 * to fall back on, so the full-bleed hero (which prefers the backdrop but can
 * fall back to the poster) never ends up with a small image.
 */
function sizedArt(item: MediaItem): MediaItem {
  const poster = item.poster;
  if (!item.backdrop || typeof poster !== "string" || !poster.includes("/t/p/w500/")) {
    return item;
  }
  return { ...item, poster: poster.replace("/t/p/w500/", "/t/p/w342/") };
}

/**
 * Wrap a raw page source so a whole page never repeats a title: every id a row
 * hands to the UI is added to the page-wide `claimed` set, and ids already
 * claimed by an earlier row are dropped. Ids the row claimed itself are always
 * kept, so a re-fetch can never empty its own shelf.
 */
export function makeRowFetcher(
  claimed: Set<string>,
  mine: Set<string>,
  source: (page: number) => Promise<MediaItem[]>,
): FetchPage {
  return async (page) => {
    const raw = await source(page);
    const out: MediaItem[] = [];
    for (const item of raw) {
      const key = `${item.type}-${item.id}`;
      if (!mine.has(key)) {
        if (claimed.has(key)) continue;
        claimed.add(key);
        mine.add(key);
      }
      out.push(sizedArt(item));
    }
    return out;
  };
}

export const Row = memo(function Row({
  title,
  titleNode,
  items = [],
  fetchPage,
  cacheKey,
  big = false,
  portrait = false,
  badge,
  isFirstRow = false,
  continueMode = false,
  exploreKey,
  moreLike = false,
  rank = false,
  limit,
  maxPages,
  lazy = true,
  className = "",
  christmasOrnament,
}: {
  title: string;
  /** Custom heading content. Falls back to `title`. */
  titleNode?: ReactNode;
  /** Static items — used by shelves that already own their data. */
  items?: MediaItem[];
  /** Paged source. When present the row fetches (and appends) on its own. */
  fetchPage?: FetchPage;
  /** Cache namespace; two rows sharing one key share one request. */
  cacheKey?: string;
  big?: boolean;
  portrait?: boolean;
  badge?: CardBadge;
  isFirstRow?: boolean;
  continueMode?: boolean;
  exploreKey?: string;
  moreLike?: boolean;
  /** Draw big Top-10 numerals behind the first ten cards. */
  rank?: boolean;
  /** Additional CSS classes for the row container. */
  className?: string;
  /** Render at most this many cards (Top 10 rows only show ten). */
  limit?: number;
  /** Cap the pages this row may load (Top 10 rows need a single page). */
  maxPages?: number;
  /** Defer mounting + fetching until the row nears the viewport. */
  lazy?: boolean;
  /** Add a small seasonal corner accent to selected home shelves. */
  christmasOrnament?: "ball" | "cane";
}) {
  const christmasMode = useContext(ChristmasModeContext);
  const feed = typeof fetchPage === "function";
  const feedKey = cacheKey ?? title;
  /** This row's idle-queue scope: preloads + deferred mounting. */
  const scope = `row:${feedKey}:${title}`;
  const pageCap = Math.max(1, maxPages ?? MAX_PAGES);

  const sectionRef = useRef<HTMLDivElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);
  const preloadedCardKeys = useRef(new Set<string>());

  const [mounted, setMounted] = useState(!lazy || isFirstRow);
  const [loadedPages, setLoadedPages] = useState(() =>
    feed ? Math.max(1, loadedPagesMemory.get(feedKey) ?? 1) : 0,
  );
  const [atStart, setAtStart] = useState(true);
  const [atEnd, setAtEnd] = useState(false);
  // Windowing + idle preload need to know where the row is scrolled and how
  // wide one card is. Both are updated at most once per animation frame.
  // Stored in viewport-sized buckets so scrolling through each individual card
  // doesn't trigger a React render; the overscan leaves room between updates.
  const [scrollPos, setScrollPos] = useState({ bucket: 0, width: 0 });
  const [inView, setInView] = useState(isFirstRow);
  const stepRef = useRef(0);
  const rafRef = useRef(0);

  // ── Lazy mount: rows below the fold pay nothing until they are needed ──
  useEffect(() => {
    if (mounted) return;
    const el = sectionRef.current;
    if (!el || typeof IntersectionObserver === "undefined") {
      setMounted(true);
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          io.disconnect();
          // Mount through the idle queue: a row is ~20 cards and committing
          // them is React work, so it waits for the idle window instead of
          // landing in the middle of a scroll frame.
          queueIdleTask(scope, "high", () => setMounted(true));
        }
      },
      { rootMargin: `${MOUNT_AHEAD_PX}px 0px` },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [mounted, scope]);

  useEffect(() => {
    if (feed) loadedPagesMemory.set(feedKey, loadedPages);
  }, [feed, feedKey, loadedPages]);

  // ── Page queries. A fixed-length list keeps the hook order stable. ──
  const pages = useMemo(() => Array.from({ length: MAX_PAGES }, (_, i) => i + 1), []);
  const results = useQueries({
    queries: pages.map((page) => ({
      queryKey: ["row", feedKey, page],
      enabled: feed && mounted && page <= loadedPages,
      staleTime: ROW_STALE_MS,
      queryFn: () => (fetchPage as FetchPage)(page),
    })),
  });

  // Flatten + dedupe (6 pages × ~20 titles — cheap enough to do inline).
  const seen = new Set<string>();
  const visible: MediaItem[] = [];
  const push = (item: MediaItem) => {
    const key = `${item.type}-${item.id}`;
    if (seen.has(key)) return;
    seen.add(key);
    visible.push(item);
  };
  if (feed) for (const q of results) (q.data ?? []).forEach(push);
  else items.forEach(push);

  const shown = limit != null ? visible.slice(0, limit) : visible;

  // ── Horizontal windowing ───────────────────────────────────────
  // A row can hold 120 titles (6 pages); mounting all of them means 120 cards
  // × hooks × a hidden hover panel. Only ~3 screens each side of the viewport
  // are mounted, and the rest of the track is two spacer divs of exactly the
  // width the missing cards would have occupied — the scrollbar, the arrow
  // paging and the card positions are unchanged.
  const step = stepRef.current;
  const windowed = step > 0 && scrollPos.width > 0 && shown.length > VIRTUALIZE_MIN;
  let winStart = 0;
  let winEnd = shown.length;
  if (windowed) {
    const firstVisible = Math.max(0, scrollPos.bucket);
    const screen = Math.max(1, Math.ceil(scrollPos.width / step));
    winStart = Math.max(0, firstVisible - screen * OVERSCAN_SCREENS);
    winEnd = Math.min(shown.length, firstVisible + screen * (OVERSCAN_SCREENS + 1) + 1);
  }
  const windowedCards = windowed ? shown.slice(winStart, winEnd) : shown;

  const first = results[0];
  const errored = feed && mounted && visible.length === 0 && !!first?.isError;
  const settling = feed && !errored && visible.length === 0 && (first?.isLoading ?? true);

  const lastPageCount = (results[loadedPages - 1]?.data ?? []).length;
  const hasMore =
    feed &&
    mounted &&
    loadedPages < pageCap &&
    lastPageCount > 0 &&
    (limit == null || visible.length < limit);

  const loadMore = useCallback(() => {
    setLoadedPages((p) => (p < pageCap ? p + 1 : p));
  }, [pageCap]);

  /** Warm the next page as soon as the pointer lands on the arrow. */
  const prefetchNext = useCallback(() => {
    if (!feed || !fetchPage) return;
    // Skip prefetch if tab is hidden (prevents hammering when switching apps)
    if (typeof document !== "undefined" && document.hidden) return;
    const next = loadedPages + 1;
    if (next > pageCap || lastPageCount === 0) return;
    prefetchQuery(["row", feedKey, next], () => fetchPage(next), ROW_STALE_MS);
  }, [feed, fetchPage, loadedPages, pageCap, lastPageCount, feedKey]);

  // ── Scroll bookkeeping: ONE state update per animation frame ──
  // The old listener set three pieces of state on every scroll event (dozens
  // per frame on a trackpad) and re-rendered the row each time. Now the event
  // only schedules a frame, and a value that did not change never re-renders.
  const measure = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    const card = el.querySelector<HTMLElement>("[data-media-card]");
    if (card && card.offsetWidth > 0) stepRef.current = card.offsetWidth + CARD_GAP;
    const left = el.scrollLeft;
    const width = el.clientWidth;
    const step = stepRef.current || 1;
    const cardsPerScreen = Math.max(1, Math.ceil(width / step));
    const bucket = Math.floor(left / (cardsPerScreen * step)) * cardsPerScreen;
    setScrollPos((prev) =>
      prev.bucket === bucket && prev.width === width ? prev : { bucket, width },
    );
    const start = left <= 4;
    setAtStart((prev) => (prev === start ? prev : start));
    const end = left + width >= el.scrollWidth - 4;
    setAtEnd((prev) => (prev === end ? prev : end));
  }, []);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const savedLeft = scrollLeftMemory.get(scope) ?? 0;
    if (savedLeft > 0) {
      requestAnimationFrame(() => {
        el.scrollLeft = Math.min(savedLeft, el.scrollWidth - el.clientWidth);
        measure();
      });
    }
    return () => {
      scrollLeftMemory.set(scope, el.scrollLeft);
      if (scrollLeftMemory.size > 100) {
        const oldest = scrollLeftMemory.keys().next().value;
        if (oldest !== undefined) scrollLeftMemory.delete(oldest);
      }
    };
  }, [scope, mounted, measure, shown.length]);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const schedule = () => {
      if (rafRef.current) return;
      rafRef.current = requestAnimationFrame(() => {
        rafRef.current = 0;
        measure();
      });
    };
    measure();
    el.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule, { passive: true });
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      rafRef.current = 0;
      el.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
    };
  }, [measure, visible.length, mounted]);

  // ── Is this row on screen? (decides whether trailers get preloaded) ──
  useEffect(() => {
    if (!mounted) return;
    const el = sectionRef.current;
    if (!el || typeof IntersectionObserver === "undefined") {
      setInView(true);
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        const seen = entries.some((e) => e.isIntersecting);
        setInView((prev) => (prev === seen ? prev : seen));
      },
      { rootMargin: "200px 0px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [mounted]);

  // ── Infinite horizontal loading ──
  useEffect(() => {
    if (!hasMore) return;
    const root = scrollRef.current;
    const target = endRef.current;
    if (!root || !target || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) loadMore();
      },
      { root, rootMargin: `0px ${PAGE_AHEAD_PX}px 0px 0px` },
    );
    io.observe(target);
    return () => io.disconnect();
  }, [hasMore, loadMore, visible.length, mounted]);

  // ── Idle preload: artwork just ahead of the horizontal viewport ──
  // Details and trailer requests wait until the user actually interacts.
  const preloadSig =
    shown.length > 0
      ? `${shown.length}:${shown[0]?.type}-${shown[0]?.id}:${shown[shown.length - 1]?.id}`
      : "";
  useEffect(() => {
    if (!mounted || shown.length === 0) return;
    // Only the row that is actually near the screen preloads. Without this,
    // every mounted shelf on the page races to warm its own two screens at
    // once — which is the opposite of "nearest to the screen first".
    if (!inView) return;
    const cardStep = stepRef.current || 180;
    const screenPx = scrollPos.width || 1200;
    const perScreen = Math.max(1, Math.ceil(screenPx / cardStep));
    const start = Math.max(0, scrollPos.bucket + perScreen - 2);
    const end = Math.min(shown.length, start + perScreen + 2);
    for (let i = start; i < end; i++) {
      const item = shown[i];
      if (!item) continue;
      const key = `${portrait}:${item.type}:${item.id}`;
      if (preloadedCardKeys.current.has(key)) continue;
      preloadedCardKeys.current.add(key);
      queueCardPreload(scope, item, {
        portrait,
        priority: i < start + 2 ? "normal" : "low",
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mounted, preloadSig, scrollPos.bucket, scrollPos.width, inView, portrait, scope]);

  // Drop this row's queue when the page goes away.
  useEffect(() => () => cancelIdleScope(scope), [scope]);

  const scroll = useCallback(
    (dir: 1 | -1) => {
      const el = scrollRef.current;
      if (!el) return;
      el.scrollBy({ left: el.clientWidth * 0.9 * dir, behavior: "smooth" });
      if (dir === 1 && el.scrollWidth - el.clientWidth - el.scrollLeft < PAGE_AHEAD_PX) loadMore();
    },
    [loadMore],
  );

  // The observer ref sits on a wrapper that renders in *every* state (skeleton,
  // error, empty, content). If it only existed on the loaded markup the row
  // would find no element to watch on its first paint and mount immediately,
  // which is what loading all fifteen shelves at once looked like.
  if (!mounted || (feed && settling)) {
    return (
      <div ref={sectionRef} data-tv-row={`row-${title}`} className="group/row relative">
        <RowSkeleton title={title} big={big} />
      </div>
    );
  }

  if (!visible.length) {
    if (errored) {
      return (
        <div ref={sectionRef} data-tv-row={`row-${title}`} className="group/row relative">
          <ErrorMessage
            title={`Couldn't load "${title}"`}
            message={(first?.error as Error)?.message}
            onRetry={() => first?.refetch()}
          />
        </div>
      );
    }
    // No results — hide the shelf but keep a node for the lazy observer to find
    // (a row that legitimately has nothing must not hold a gap in the page).
    return <div ref={sectionRef} aria-hidden="true" className="h-0 overflow-hidden" />;
  }

  return (
    <div
      ref={sectionRef}
      data-tv-row={`row-${title}`}
      className={`media-card-shelf group/row relative ${isFirstRow ? "mt-6 md:mt-8" : "mt-4 md:mt-6"} ${className}`}
      style={{ overflow: "visible" }}
    >
      {christmasMode && christmasOrnament && (
        <img
          aria-hidden="true"
          className="christmas-row-corner-ornament"
          src={`/images/${christmasOrnament === "ball" ? "ball-xmas.png" : "cane-xmas.png"}`}
          alt=""
          draggable={false}
        />
      )}
      <Reveal>
        {/* ── Header ────────────────────────────────────────────── */}
        <div className="relative z-10 flex items-center gap-3 px-[4%] mb-3 mt-2">
          {/* One heading face for every shelf — the same League Spartan, weight
            and tone the Top 10 row uses, so no row reads as a different
            system. */}
          <h3
            className="pf-row-title pf-shelf-title"
            style={{
              fontFamily: NF_FONT,
              fontWeight: 500,
              margin: 0,
            }}
          >
            <HolidayRowTitle>{titleNode ?? title}</HolidayRowTitle>
          </h3>

          {exploreKey && (
            <Link
              data-tv-explore=""
              to="/browse/$key"
              params={{ key: exploreKey }}
              className="
              group/explore flex items-center gap-0.5 cursor-pointer ml-1
              select-none whitespace-nowrap
              opacity-0 -translate-x-2 pointer-events-none
              group-hover/row:opacity-100 group-hover/row:translate-x-0 group-hover/row:pointer-events-auto
              focus-visible:opacity-100 focus-visible:translate-x-0 focus-visible:pointer-events-auto
              [@media(pointer:coarse)]:opacity-100 [@media(pointer:coarse)]:translate-x-0 [@media(pointer:coarse)]:pointer-events-auto
              hover:text-white transition-all duration-300 ease-out
            "
              style={{
                fontFamily: NAV_FONT,
                fontWeight: 700,
                fontSize: "0.85rem",
                letterSpacing: "0",
                textTransform: "none",
                color: "#e50914",
                textShadow: "none",
              }}
            >
              Explore All
              <ChevronRight size={14} strokeWidth={3} />
            </Link>
          )}
        </div>

        {/* ── Track ─────────────────────────────────────────────── */}
        <div className="relative" style={{ overflow: "visible" }}>
          <button
            onClick={() => scroll(-1)}
            onMouseEnter={prefetchNext}
            aria-label="Scroll left"
            className="
            hidden md:grid place-items-center
            [@media(pointer:coarse)]:hidden
            absolute left-0 top-[7px] bottom-[480px] w-[4%] z-30
            rounded-r-[4px] text-white opacity-0 group-hover/row:opacity-100
            hover:opacity-100 focus-visible:opacity-100 transition-opacity duration-200
          "
            style={{
              visibility: atStart ? "hidden" : "visible",
              background: "linear-gradient(to right, rgba(0,0,0,0.85) 40%, transparent 100%)",
            }}
          >
            <ChevronLeft
              size={32}
              strokeWidth={2.75}
              className="drop-shadow-[0_1px_3px_rgba(0,0,0,0.6)]"
            />
          </button>

          <div
            ref={scrollRef}
            // No `scroll-smooth` here: CSS smooth scrolling on a 9000px track
            // fights scrollBy({behavior:"smooth"}) and makes every wheel tick an
            // animation. The arrows still ask for smooth explicitly.
            className="no-scrollbar catalog-row-scroller"
            style={{ overflowX: "auto", overflowY: "hidden", marginBottom: "-480px" }}
          >
            <div
              className="flex px-[4%] catalog-row-track"
              style={{ gap: "12px", paddingBottom: "480px", paddingTop: "24px" }}
            >
              {/* Spacer standing in for the cards above the window. */}
              {winStart > 0 && (
                <div
                  aria-hidden="true"
                  className="shrink-0 self-stretch"
                  style={{ width: Math.max(0, winStart * step - CARD_GAP) }}
                />
              )}
              {windowedCards.map((item, i) => {
                const index = winStart + i;
                return (
                  <MediaCard
                    key={`${item.type}-${item.id}`}
                    item={item}
                    big={big}
                    portrait={portrait}
                    badge={badge}
                    continueMode={continueMode}
                    moreLike={moreLike}
                    rank={rank && index < 10 ? index + 1 : undefined}
                    // The first six cards of the first row are the page's LCP.
                    priority={isFirstRow && index < 6}
                  />
                );
              })}
              {/* Spacer standing in for the cards below the window. */}
              {winEnd < shown.length && (
                <div
                  aria-hidden="true"
                  className="shrink-0 self-stretch"
                  style={{ width: Math.max(0, (shown.length - winEnd) * step - CARD_GAP) }}
                />
              )}
              {feed && (
                <div ref={endRef} aria-hidden="true" className="w-px shrink-0 self-stretch" />
              )}
            </div>
          </div>

          <button
            onClick={() => scroll(1)}
            onMouseEnter={prefetchNext}
            aria-label="Scroll right"
            className="
            hidden md:grid place-items-center
            [@media(pointer:coarse)]:hidden
            absolute right-0 top-[7px] bottom-[480px] w-[4%] z-30
            rounded-l-[4px] text-white opacity-0 group-hover/row:opacity-100
            hover:opacity-100 focus-visible:opacity-100 transition-opacity duration-200
          "
            style={{
              visibility: atEnd ? "hidden" : "visible",
              background: "linear-gradient(to left, rgba(0,0,0,0.85) 40%, transparent 100%)",
            }}
          >
            <ChevronRight
              size={32}
              strokeWidth={2.75}
              className="drop-shadow-[0_1px_3px_rgba(0,0,0,0.6)]"
            />
          </button>
        </div>
      </Reveal>
    </div>
  );
});
