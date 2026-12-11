// =============================================================
// MediaCard.tsx
// Netflix-style card layout with a hover panel
// + hover engine rewritten for speed (see "HOVER PERFORMANCE" notes below)
// + anime now runs on TMDB data like everything else
// + BACKDROP_OVERRIDES: hand-picked horizontal art per title
// =============================================================

import { useAuth } from "@/lib/authContext";

import {
  useState,
  useRef,
  useCallback,
  useEffect,
  useLayoutEffect as useReactLayoutEffect,
  useMemo,
  memo,
  useSyncExternalStore,
  type ReactNode,
} from "react";

// React warns in dev when `useLayoutEffect` is used under SSR. This app is
// client-only, but keep the console clean anyway.
const useIsoLayoutEffect = typeof window === "undefined" ? useEffect : useReactLayoutEffect;

import {
  Play,
  Plus,
  Check,
  X,
  Info,
  Ban,
  ThumbsUp,
  ThumbsDown,
  Flame,
  RotateCcw,
  Angry,
  Star,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import { useTitleModalActions } from "@/lib/titleModalContext";
import { api, IMG, type MediaItem } from "@/lib/api";
import { useQuery, prefetchQuery } from "@/lib/dataFetch";
import {
  fetchTrailerData,
  trailerQueryKey,
  type TrailerData,
  youtubeNoChromeEmbedUrl,
} from "@/lib/trailer";
import {
  BACKDROP_OVERRIDES,
  cardArtSrcSet,
  resizedBackdrop,
  resizedPoster,
} from "@/lib/cardPreload";
import {
  getTitlePct,
  getLatestProgress,
  getCompletedEpisodesCached,
  getNextUnwatchedEpisode,
  useProgressTick,
} from "@/lib/progressIndex";
import {
  setWatchStatus,
  setInWatchlist,
  useTitleState,
  isOnMyList,
  toggleLike,
  toggleDislike,
} from "@/lib/titleState";
import { getMatchPercentile, cacheItemGenres } from "@/lib/recommendationEngine";
import { storage } from "@/lib/storage";
import { useCardStyle } from "@/lib/cardStyle";
import { useDisplayMode } from "@/lib/displayMode";
import { pickTitleLogoUrl } from "@/lib/titleLogo";

export type CardBadge =
  | "NEW EPISODE"
  | "NEW SEASON"
  | "NEW"
  | "RECENTLY ADDED"
  | "COMING SOON"
  | "UNRELEASED"
  | "TOP 10";

function createSnowCapPath(seedText: string): string {
  let seed = 2166136261;
  for (let index = 0; index < seedText.length; index += 1) {
    seed = Math.imul(seed ^ seedText.charCodeAt(index), 16777619) >>> 0;
  }

  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 0x100000000;
  };
  const segments = 12;
  const heights = Array.from({ length: segments + 1 }, () => 8 + random() * 8);
  let path = `M0 0H100V${heights[segments].toFixed(2)}`;

  for (let index = segments; index > 0; index -= 1) {
    const x = (index / segments) * 100;
    const previousX = ((index - 1) / segments) * 100;
    const controlX = (x + previousX) / 2;
    const controlY = Math.max(3, Math.min(heights[index], heights[index - 1]) - 1 - random() * 2.5);
    path += `Q${controlX.toFixed(2)} ${controlY.toFixed(2)} ${previousX.toFixed(2)} ${heights[index - 1].toFixed(2)}`;
  }

  return `${path}L0 0Z`;
}

// Hand-picked horizontal (16:9) art lives in lib/cardPreload (BACKDROP_OVERRIDES)
// so the preloader and the card always agree on the exact URL.

// One-time CSS for the hover panel / shadow. The panel now animates with a
// mount-time keyframe instead of a state-driven transition, so a card never has
// to be rendered "hidden first" just to be able to fade in.
if (typeof document !== "undefined" && !document.getElementById("pf-hover-css")) {
  const s = document.createElement("style");
  s.id = "pf-hover-css";
  s.textContent = `
@keyframes pf-panel-x { from { opacity: 0; transform: scaleX(0); } to { opacity: 1; transform: scaleX(1); } }
@keyframes pf-panel-y { from { opacity: 0; transform: translateY(-4px) scale(0.98); } to { opacity: 1; transform: translateY(0) scale(1); } }
@keyframes pf-fade-in { from { opacity: 0; } to { opacity: 1; } }`;
  document.head.appendChild(s);
}

// Big rank numeral for the Top-10 variant of this card. Sits in the padding
// gutter left of the art, drops away while the card is hovered. Same look as
// the original Top10Row badge: black fill with a red gradient outline.
// Rendered as stacked HTML text, not SVG: an SVG viewport clips whatever
// exceeds its viewBox, and League Spartan's 900-weight metrics put the digit
// baseline past a 0..180 box — that's what cropped the digits' bottoms. HTML
// text never clips glyph overflow, so the full digit always renders.
function RankNumeral({
  rank,
  dimmed,
  fontSize,
  gutter,
}: {
  rank: number;
  dimmed: boolean;
  /** Measured px size for the digit (see the ResizeObserver on the card). */
  fontSize: number;
  /** Reserved margin to the left of the art that holds the digit. */
  gutter: number;
}) {
  const isDouble = rank >= 10;
  // Stroke + font bearings need a real box — background-clip:text slices
  // anything that paints outside the line box.
  const pad = Math.max(10, Math.round(fontSize * 0.12));
  // Only the last few px tuck under the poster; the rest of the glyph sits
  // in the gutter, same as the fully-visible "1" in the row.
  const overlap = 18;
  return (
    <div
      className="pointer-events-none absolute select-none overflow-visible"
      style={{
        bottom: -Math.round(fontSize * 0.06),
        left: -gutter,
        width: gutter + overlap,
        zIndex: 0,
        opacity: dimmed ? 0.12 : 0.92,
        transform: dimmed ? "translateY(6px) scale(0.96)" : "none",
        transition: "opacity 200ms ease, transform 250ms cubic-bezier(0.25, 0.46, 0.45, 0.94)",
        filter: "drop-shadow(3px 4px 10px rgba(0,0,0,0.95))",
      }}
      aria-hidden
    >
      <span
        className="grid overflow-visible justify-items-end"
        style={{
          fontFamily: '"League Spartan Variable", "Inter Variable", system-ui, sans-serif',
          fontWeight: 900,
          fontSize,
          lineHeight: 1,
          letterSpacing: isDouble ? "-0.06em" : undefined,
          padding: pad,
          boxSizing: "content-box",
        }}
      >
        {/* Outline layer: real text stroke, nothing to clip against */}
        <span
          className="col-start-1 row-start-1 overflow-visible"
          style={{
            color: "#E50914",
            WebkitTextStroke: "7px #E50914",
            paintOrder: "stroke fill",
          }}
        >
          {rank}
        </span>
        {/* Solid near-black fill on top → the gradient shows only as the ring */}
        <span className="col-start-1 row-start-1 overflow-visible" style={{ color: "#0a0a0a" }}>
          {rank}
        </span>
      </span>
    </div>
  );
}

function autoBadge(item: MediaItem, fallback?: CardBadge): CardBadge | undefined {
  const episodic = item.type === "tv" || item.type === "anime";
  const next = (item as MediaItem & { nextEpisodeDate?: string | null }).nextEpisodeDate;
  if (episodic && next) {
    const inDays = (new Date(next).getTime() - Date.now()) / 86400000;
    if (inDays >= -1 && inDays <= 30) return "NEW EPISODE";
  }

  const rawDate = item.releaseDate;
  if (!rawDate) return fallback;

  const days = (Date.now() - new Date(rawDate).getTime()) / 86400000;
  if (days < 0) return "COMING SOON";
  if (episodic && days <= 30) return "NEW EPISODE";
  if (episodic && days <= 90) return fallback ?? "NEW SEASON";
  if (days <= 14) return "NEW";
  if (days <= 60) return fallback ?? "RECENTLY ADDED";
  return fallback;
}

function formatRuntime(minutes?: number): string | null {
  if (!minutes || minutes <= 0) return null;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h > 0 && m > 0) return `${h}h ${m}m`;
  if (h > 0) return `${h}h`;
  return `${m}m`;
}

function fmtTime(sec?: number): string {
  const t = Math.max(0, Math.floor(sec ?? 0));
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const s = t % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

function formatBadgeLabel(label: string): string {
  return label.toLowerCase().replace(/\b\w/g, (letter) => letter.toUpperCase());
}

const POPOUT_SCALE = 1.25;
const HOVER_DEBOUNCE_MS = 50; // short settle so a fast sweep doesn't open every card
const HOVER_PANEL_WIDTH = 400;
const HOVER_PANEL_GAP = 1;
// Height of the ambient progress strip under the artwork (pt-[11px] + 3px bar +
// pb-1). The strip stays mounted so the row never changes height; the hover
// panel subtracts this so it still meets the artwork's bottom edge.
const PROGRESS_STRIP_PX = 18;
const NF_FONT = '"League Spartan Variable", "Inter Variable", system-ui, sans-serif';

// Hover-engine tuning
const WATCHDOG_MS = 100; // while open: re-verify the cursor is really on the card
const SCROLL_SUPPRESS_MS = 150; // after a wheel-scroll close, don't instantly re-open
const SETTLE_MS = 450; // avoid expensive scoring and requests during quick pointer sweeps
const MATCH_TTL_MS = 60_000; // how long a computed Match % is reused

// ═══════════════════════════════════════════════════════════════════
// HOVER PERFORMANCE — what was slow, and what changed
//
//  1. Match % was computed INSIDE the render that opens the card. It walks the
//     whole title-state table, so the more titles you have liked / watched /
//     listed, the longer every open froze. It now runs when the browser is idle,
//     after the pop-out has started, and the result is cached.
//
//  2. The measuring effect for the Top-10 numeral ran on EVERY card (a
//     ResizeObserver, a canvas and several state updates per card, on every
//     resize). It now only runs for ranked cards.
//
//  3. Merely sweeping the mouse across a row mounted + unmounted the whole hover
//     panel for each card passed over ("intent" state). The panel now mounts only
//     when a card really opens.
//
//  4. box-shadow was animated on a scaling card, which repaints a huge blurred
//     shadow every frame. The big shadow is now a separate layer that only fades.
//
//  5. Network requests (detail prefetch, genres, HD/CAM lookup) fired the instant
//     a card opened, so sweeping a row fired a burst of them. They now wait for
//     the card to stay open for SETTLE_MS.
//
//  6. The 100ms watchdog called document.elementFromPoint (forces layout) even
//     while the mouse was moving. It now only checks when the pointer is still.
// ═══════════════════════════════════════════════════════════════════
type PointerPos = { x: number; y: number; known: boolean; t: number };
type PointerWindow = Window & {
  __pfPointer?: PointerPos;
  __pfPointerBound?: boolean;
};
const pointerWindow: PointerWindow | undefined = typeof window !== "undefined" ? window : undefined;
const pointer: PointerPos = pointerWindow
  ? (pointerWindow.__pfPointer ??= { x: -1, y: -1, known: false, t: 0 })
  : { x: -1, y: -1, known: false, t: 0 };

if (pointerWindow && !pointerWindow.__pfPointerBound) {
  pointerWindow.__pfPointerBound = true;
  pointerWindow.addEventListener(
    "pointermove",
    (e: PointerEvent) => {
      pointer.x = e.clientX;
      pointer.y = e.clientY;
      pointer.known = true;
      pointer.t = performance.now();
    },
    { passive: true, capture: true },
  );
}

const hoverMQ =
  typeof window !== "undefined" && typeof window.matchMedia === "function"
    ? window.matchMedia("(hover: hover) and (pointer: fine)")
    : null;
const canHover = () => !!hoverMQ?.matches;

// One shared breakpoint subscription instead of a timer and resize listener per tile.
let mobileQuery: MediaQueryList | null = null;
function getMobileQuery() {
  if (!mobileQuery && typeof window !== "undefined")
    mobileQuery = window.matchMedia("(max-width: 767px)");
  return mobileQuery;
}
function subscribeMobile(callback: () => void) {
  const query = getMobileQuery();
  query?.addEventListener("change", callback);
  return () => query?.removeEventListener("change", callback);
}
const getMobileSnapshot = () => getMobileQuery()?.matches ?? false;
const getServerMobileSnapshot = () => false;

/** Is the cursor (right now) over `el` or anything inside it (incl. the popup)? */
function pointerIsOver(el: Element | null): boolean {
  if (!el || !pointer.known) return false;
  const hit = document.elementFromPoint(pointer.x, pointer.y);
  return !!hit && el.contains(hit);
}

/** Run `fn` when the browser is idle (falls back to a short timeout). */
function whenIdle(fn: () => void): () => void {
  const w = window as Window & {
    requestIdleCallback?: (callback: () => void, options?: { timeout: number }) => number;
    cancelIdleCallback?: (handle: number) => void;
  };
  if (typeof w.requestIdleCallback === "function") {
    const id = w.requestIdleCallback(fn, { timeout: 400 });
    return () => w.cancelIdleCallback?.(id);
  }
  const id = window.setTimeout(fn, 60);
  return () => window.clearTimeout(id);
}

// Match % cache. A hit is only reused if the title's own like/dislike state is
// the same object it was computed with, so liking something refreshes it.
const matchCache = new Map<string, { v: number; t: number; s: unknown }>();

// One shared canvas context for measuring rank digits.
let measureCtx: CanvasRenderingContext2D | null | undefined;
function measureGlyph(font: string, text: string, fallback: number): number {
  try {
    if (measureCtx === undefined) measureCtx = document.createElement("canvas").getContext("2d");
    if (measureCtx) {
      measureCtx.font = font;
      return measureCtx.measureText(text).width;
    }
  } catch {
    /* canvas unavailable */
  }
  return fallback;
}

type HoverOwner = { close: () => void };
let activeOwner: HoverOwner | null = null; // only ONE card may be hovered at a time

// ═══════════════════════════════════════════════════════════════════
// ONE shared hover guard for the whole page. A single passive listener set
// lives at module level for the lifetime of the tab and only forwards events to
// the one open card. Idle cards cost nothing.
// ═══════════════════════════════════════════════════════════════════
interface HoverGuard {
  owner: HoverOwner;
  openedAt: number;
  isOver: () => boolean;
  contains: (node: Node | null) => boolean;
  close: (suppressMs?: number) => void;
}
let hoverGuard: HoverGuard | null = null;
let guardWatchdog: ReturnType<typeof setInterval> | null = null;
let guardBound = false;

function startHoverGuard(gate: HoverGuard) {
  stopHoverGuard();
  hoverGuard = gate;
  bindHoverGuard();
  // Only the OPEN card is re-verified, and only while the pointer is still:
  // while it moves, the native mouseleave already closes the card on time.
  guardWatchdog = setInterval(() => {
    if (!hoverGuard) return;
    if (performance.now() - pointer.t < WATCHDOG_MS) return;
    if (!hoverGuard.isOver()) hoverGuard.close();
  }, WATCHDOG_MS);
}

function stopHoverGuard() {
  if (guardWatchdog !== null) {
    clearInterval(guardWatchdog);
    guardWatchdog = null;
  }
  hoverGuard = null;
}

function endHoverGuard(owner: HoverOwner) {
  if (hoverGuard?.owner === owner) stopHoverGuard();
}

function bindHoverGuard() {
  if (guardBound || typeof window === "undefined") return;
  guardBound = true;
  const opts = { capture: true, passive: true } as const;

  // No page `scroll` listener on purpose: a card opening shifts the row (the
  // side panel widens it) and that fires scroll events on the row itself, which
  // would close the card the instant it opened. The watchdog re-checks the real
  // cursor, so scrolling under a still pointer is still handled in ~100ms.
  const closeOnScroll = () => hoverGuard?.close(SCROLL_SUPPRESS_MS);
  window.addEventListener("wheel", closeOnScroll, opts);
  window.addEventListener("touchmove", closeOnScroll, opts);
  window.addEventListener("resize", () => hoverGuard?.close(), { passive: true });
  window.addEventListener("blur", () => hoverGuard?.close());
  window.addEventListener("keydown", (e: KeyboardEvent) => {
    if (e.key === "Escape") hoverGuard?.close();
  });
  document.addEventListener(
    "pointerdown",
    (e) => {
      if (hoverGuard && !hoverGuard.contains(e.target as Node)) hoverGuard.close();
    },
    true,
  );
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) hoverGuard?.close();
  });
  document.documentElement.addEventListener("mouseleave", () => hoverGuard?.close());
}

// ═══════════════════════════════════════════════════════════════════
// ONE shared IntersectionObserver for card visibility.
// ═══════════════════════════════════════════════════════════════════
const visibleCallbacks = new Map<Element, () => void>();
let visibleObserver: IntersectionObserver | null = null;

function observeVisible(el: Element, cb: () => void): () => void {
  if (typeof IntersectionObserver === "undefined") {
    cb();
    return () => {};
  }
  if (!visibleObserver) {
    visibleObserver = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const fn = visibleCallbacks.get(entry.target);
          visibleCallbacks.delete(entry.target);
          visibleObserver?.unobserve(entry.target);
          fn?.();
        }
      },
      { rootMargin: "200px" },
    );
  }
  visibleCallbacks.set(el, cb);
  visibleObserver.observe(el);
  return () => {
    visibleCallbacks.delete(el);
    visibleObserver?.unobserve(el);
  };
}

export const MediaCard = memo(function MediaCard({
  item,
  big = false,
  portrait = false,
  badge,
  continueMode = false,
  fill = false,
  forceLandscape = false,
  hoverBelow = false,
  moreLike = false,
  rank,
  priority = false,
  onOpen,
}: {
  item: MediaItem;
  big?: boolean;
  portrait?: boolean;
  badge?: CardBadge;
  continueMode?: boolean;
  fill?: boolean;
  /** Keep this card landscape regardless of the user's poster preference. */
  forceLandscape?: boolean;
  hoverBelow?: boolean;
  moreLike?: boolean;
  /** Top-10 rank: renders the numbered-card variant (numeral beside the art). */
  rank?: number;
  /** Above-the-fold art: load immediately with fetchpriority="high". */
  priority?: boolean;
  onOpen?: (item: MediaItem, originRect?: DOMRect) => void;
}) {
  const { user } = useAuth();
  const [listHover, setListHover] = useState(false);
  const [likeOpen, setLikeOpen] = useState(false);
  const [dislikeOpen, setDislikeOpen] = useState(false);
  // ONE shared progress subscription for every card (lib/progressIndex).
  const storageTick = useProgressTick(item.type, item.id);
  const { open: openTitleModal } = useTitleModalActions();
  const { cardStyle } = useCardStyle();
  const { resolved: displayMode } = useDisplayMode();
  const tvMode = displayMode === "tv";
  const snowCapPath = useMemo(
    () => createSnowCapPath(`${item.type}:${item.id}`),
    [item.id, item.type],
  );
  const usePortrait = !forceLandscape && !continueMode && cardStyle === "vertical";
  const tag = autoBadge(item, badge);
  const roundedStatusTag = tag === "RECENTLY ADDED" || tag === "COMING SOON";
  const openCard = () => {
    const originRect = cardRef.current?.getBoundingClientRect();
    if (onOpen) {
      onOpen(item, originRect);
    } else {
      openTitleModal(item.type, item.id, originRect, false, false, undefined, item);
    }
  };

  const cont = item as MediaItem & {
    progress?: number;
    position?: number;
    duration?: number;
    season?: number;
    episode?: number;
    seasonsCount?: number;
    episodesCount?: number;
    runtimeMinutes?: number;
    genres?: string[];
    genre_ids?: number[];
    rating?: number;
    isCam?: boolean;
    quality?: string;
    updatedAt?: number;
  };

  const rating = typeof cont.rating === "number" && cont.rating > 0 ? cont.rating : null;
  // Anime items carry type "tv"/"movie" plus an isAnime flag after the TMDB
  // migration, so the badge has to come from the flag rather than the type.
  const itemIsAnime = item.isAnime ?? item.type === "anime";
  const isEpisodic = item.type === "tv" || item.type === "anime" || itemIsAnime;
  const isTvCard = item.type === "tv";
  const titleState = useTitleState(item.type, item.id);

  // Live resume context, mirroring the details page (TitleModal) exactly: the
  // newest progress row wins, a completed newest row advances to the next
  // episode at 0:00, and the Continue Watching row is authoritative when fresh.
  const live = useMemo(() => {
    void storageTick; // re-read storage each time progress/completion changes
    if (continueMode) {
      const s = isTvCard ? (cont.season ?? 0) : 0;
      const e = isEpisodic ? (cont.episode ?? 0) : 0;
      const row = storage.getProgress(item.type, item.id, s, e);
      return {
        season: cont.season ?? 0,
        episode: cont.episode ?? 0,
        position: row?.position ?? cont.position ?? 0,
        duration: row?.duration ?? cont.duration ?? 0,
      };
    }
    return getLatestProgress(item.type, item.id);
  }, [
    continueMode,
    isTvCard,
    isEpisodic,
    item.type,
    item.id,
    cont.season,
    cont.episode,
    cont.position,
    cont.duration,
    storageTick,
  ]);

  const progressPosition = live?.position ?? cont.position ?? 0;
  const progressDuration = live?.duration ?? cont.duration ?? 0;
  const hasContinueProgress = continueMode || progressPosition > 10;
  const progressRatio =
    progressDuration > 0 ? progressPosition / progressDuration : (cont.progress ?? 0);
  const progressPct = hasContinueProgress ? Math.min(100, Math.max(0, progressRatio * 100)) : 0;

  const resumeSeason = isTvCard ? live?.season || 1 : 0;
  const resumeEpisode = isEpisodic ? live?.episode || 1 : 0;
  // "Resume" only for real, unfinished progress — a completed newest episode
  // falls through to "Continue to <next>", exactly like the details page.
  const showResume = continueMode || (!!live && live.position > 10);
  const isUnreleasedMovie = item.type === "movie" && tag === "COMING SOON";

  // First unwatched episode after any watched ones — mirrors the details page.
  const nextUnwatchedEpisode = useMemo(() => {
    void storageTick; // re-scan completion flags when anything is marked watched
    if (!isEpisodic) return null;
    const s = isTvCard ? live?.season || 1 : 0;
    return getNextUnwatchedEpisode(getCompletedEpisodesCached(item.type, item.id, s), s);
  }, [isEpisodic, isTvCard, item.type, item.id, live?.season, storageTick]);
  const showRewatch =
    (titleState?.watchStatus === "watched" && (!isEpisodic || !nextUnwatchedEpisode)) ||
    (item.type === "movie" && storage.isCompleted("movie", item.id, 0, 0));

  const epMarker = (season: number, episode: number) =>
    isTvCard ? `S${season || 1}:E${episode}` : `E${episode}`;
  const resumeParts = [
    isEpisodic ? epMarker(resumeSeason, resumeEpisode) : null,
    live && live.position > 0 ? fmtTime(live.position) : null,
  ].filter(Boolean);
  const playLabel = isUnreleasedMovie
    ? "Coming Soon"
    : showRewatch && !showResume
      ? `Rewatch ${item.title}`
      : showResume
        ? `Resume${resumeParts.length > 0 ? ` ${resumeParts.join(" · ")}` : ""}`
        : nextUnwatchedEpisode
          ? `Continue to ${epMarker(nextUnwatchedEpisode.season, nextUnwatchedEpisode.episode)}`
          : isEpisodic
            ? `Play ${epMarker(resumeSeason, resumeEpisode)}`
            : `Play ${item.title}`;
  // Resume and continue states stay red.
  const redPlay = showResume || !!nextUnwatchedEpisode || showRewatch;

  // Progress bar percentage — a map lookup now, not a full progress scan.
  const ambientPct = continueMode || !item?.id ? 0 : getTitlePct(item.type, item.id);

  const inList = isOnMyList(titleState);
  const isLiked = !!titleState?.liked;
  const likeKind = titleState?.likeKind;
  const isDisliked = !!titleState?.disliked;
  const dislikeKind = titleState?.dislikeKind;

  // ─────────────────────────────────────────────────────────────
  // HOVER STATE — single-owner, cursor-verified
  // ─────────────────────────────────────────────────────────────
  const [isHovered, setIsHovered] = useState(false);
  // True once the card has stayed open for SETTLE_MS: only then do we spend
  // network on genres / detail prefetch.
  const [hoverSettled, setHoverSettled] = useState(false);
  const [transformOrigin, setTransformOrigin] = useState("center center");
  const [hoverSide, setHoverSide] = useState<"left" | "right">("right");
  const [hoverPanelHeight, setHoverPanelHeight] = useState(0);

  // Match % is computed OFF the opening render (see HOVER PERFORMANCE #1).
  const [matchPct, setMatchPct] = useState<number | null>(null);
  useEffect(() => {
    const reset = () => {
      matchCache.clear();
      setMatchPct(null);
    };
    window.addEventListener("ww-match-score-reset", reset);
    return () => window.removeEventListener("ww-match-score-reset", reset);
  }, []);
  useEffect(() => {
    if (user?.isGuest || continueMode || !hoverSettled) return;
    const key = `${item.type}:${item.id}`;
    const hit = matchCache.get(key);
    if (hit && hit.s === titleState && Date.now() - hit.t < MATCH_TTL_MS) {
      setMatchPct(hit.v);
      return;
    }
    return whenIdle(() => {
      cacheItemGenres(item);
      const v = getMatchPercentile(item);
      matchCache.set(key, { v, t: Date.now(), s: titleState });
      setMatchPct(v);
    });
  }, [continueMode, hoverSettled, item, titleState, user?.isGuest]);

  // Mark the card "settled" after a real dwell.
  useEffect(() => {
    if (!isHovered) return;
    const t = setTimeout(() => setHoverSettled(true), SETTLE_MS);
    return () => clearTimeout(t);
  }, [isHovered]);

  // Warm the details-page data once the user is clearly interested.
  useEffect(() => {
    if (!hoverSettled || moreLike) return;
    // Skip prefetch if tab is hidden (prevents hammering when switching apps)
    if (typeof document !== "undefined" && document.hidden) return;
    prefetchQuery(
      item.type === "anime" ? ["da", item.id] : ["d", item.type, item.id],
      () => (item.type === "anime" ? api.animeDetail(item.id) : api.detail(item.type, item.id)),
      5 * 60 * 1000,
      0,
    );
  }, [hoverSettled, moreLike, item.type, item.id]);

  // Use the new trailer.ts system for trailers
  const trailerQ = useQuery<TrailerData | undefined>({
    queryKey: trailerQueryKey(item),
    queryFn: () => (item ? fetchTrailerData(item) : Promise.resolve(undefined)),
    enabled: !tvMode && isHovered && hoverSettled && !continueMode && !moreLike && !usePortrait,
    staleTime: 60 * 60 * 1000,
    retry: 1,
  });

  const trailerKey = item.trailerKey || trailerQ.data?.key;
  const [trailerReady, setTrailerReady] = useState(false);
  const isMobile = useSyncExternalStore(
    subscribeMobile,
    getMobileSnapshot,
    getServerMobileSnapshot,
  );

  useEffect(() => {
    setTrailerReady(false);
    if (tvMode || !isHovered || !hoverSettled || !trailerKey) return;
    // Faster delay on mobile (500ms), slower on desktop (2s)
    const delay = isMobile ? 500 : 2000;
    const timer = setTimeout(() => setTrailerReady(true), delay);
    return () => clearTimeout(timer);
  }, [isHovered, hoverSettled, trailerKey, isMobile, tvMode]);

  const cardRef = useRef<HTMLDivElement>(null);
  const popupRef = useRef<HTMLDivElement>(null);
  const dislikeRef = useRef<HTMLDivElement>(null);
  const likeRef = useRef<HTMLDivElement>(null);

  const openTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hoveredRef = useRef(false); // true ONLY while the card is actually open (mirrors isHovered)
  const suppressUntilRef = useRef(0);
  const openedAtRef = useRef(0);
  const ownerRef = useRef<HoverOwner>({ close: () => {} });

  const clearTimers = useCallback(() => {
    if (openTimerRef.current) {
      clearTimeout(openTimerRef.current);
      openTimerRef.current = null;
    }
  }, []);

  // ★ the ONE hard-reset for all hover state
  const closeHover = useCallback(
    (suppressMs = 0) => {
      clearTimers();
      if (suppressMs) suppressUntilRef.current = Date.now() + suppressMs;
      if (activeOwner === ownerRef.current) activeOwner = null;
      endHoverGuard(ownerRef.current);
      hoveredRef.current = false;
      setIsHovered(false);
      setHoverSettled(false);
      setDislikeOpen(false);
      setLikeOpen(false);
    },
    [clearTimers],
  );
  ownerRef.current.close = () => closeHover();

  // ★ open — but only if the cursor is STILL on this card
  const openHover = useCallback(() => {
    const card = cardRef.current;
    if (!card || tvMode || !pointerIsOver(card)) return;
    if (Date.now() < suppressUntilRef.current) return;

    if (activeOwner && activeOwner !== ownerRef.current) activeOwner.close();
    activeOwner = ownerRef.current;

    const rect = card.getBoundingClientRect();
    const rightSpace = window.innerWidth - rect.right;
    const leftSpace = rect.left;
    const fitsRight = rightSpace >= HOVER_PANEL_WIDTH + HOVER_PANEL_GAP;
    const fitsLeft = leftSpace >= HOVER_PANEL_WIDTH + HOVER_PANEL_GAP;
    setHoverSide(fitsRight || (!fitsLeft && rightSpace >= leftSpace) ? "right" : "left");
    setHoverPanelHeight(rect.height);
    const isLeftEdge = rect.left < window.innerWidth * 0.06;
    const isRightEdge = window.innerWidth - rect.right < window.innerWidth * 0.06;
    setTransformOrigin(isLeftEdge ? "left center" : isRightEdge ? "right center" : "center center");

    openedAtRef.current = Date.now();
    hoveredRef.current = true;
    setIsHovered(true);
    // Hand the ONE shared guard the identity of the open card.
    const owner = ownerRef.current;
    startHoverGuard({
      owner,
      openedAt: openedAtRef.current,
      isOver: () => pointerIsOver(cardRef.current),
      contains: (node) => !!cardRef.current?.contains(node),
      close: (ms) => {
        if (ownerRef.current === owner) closeHover(ms);
      },
    });
  }, [closeHover, tvMode]);

  // mouseenter + mousemove both (idempotent) → re-arms hover after a scroll-close
  const scheduleOpen = useCallback(
    (e: React.MouseEvent) => {
      // "More Like This" cards are static: no popup, no scale, no trailer.
      if (moreLike || tvMode) return;

      pointer.x = e.clientX;
      pointer.y = e.clientY;
      pointer.known = true;
      pointer.t = performance.now();

      if (hoveredRef.current || openTimerRef.current) return;
      if (!canHover() || Date.now() < suppressUntilRef.current) return;

      // Plain timer, no React state: sweeping across a row costs nothing.
      // mouseleave cancels it if the pointer moves on before it fires.
      openTimerRef.current = setTimeout(() => {
        openTimerRef.current = null;
        openHover();
      }, HOVER_DEBOUNCE_MS);
    },
    [openHover, moreLike, tvMode],
  );

  const handleMouseLeave = useCallback(
    (e: React.MouseEvent) => {
      if (moreLike || tvMode) return;
      pointer.x = e.clientX;
      pointer.y = e.clientY;
      pointer.known = true;
      pointer.t = performance.now();

      // never opened → just cancel the pending open
      if (openTimerRef.current) {
        clearTimeout(openTimerRef.current);
        openTimerRef.current = null;
      }
      if (!hoveredRef.current) return;

      // The popup is a DOM child of the card, so card→popup never fires this
      // and there is nothing to wait for: close on the spot.
      closeHover();
    },
    [closeHover, moreLike, tvMode],
  );

  const handleCardFocus = (event: React.FocusEvent<HTMLDivElement>) => {
    if (!tvMode || moreLike || event.target !== event.currentTarget) return;
    const card = cardRef.current;
    if (!card) return;
    const rect = card.getBoundingClientRect();
    const rightSpace = window.innerWidth - rect.right;
    const leftSpace = rect.left;
    const fitsRight = rightSpace >= HOVER_PANEL_WIDTH + HOVER_PANEL_GAP;
    const fitsLeft = leftSpace >= HOVER_PANEL_WIDTH + HOVER_PANEL_GAP;
    setHoverSide(fitsRight || (!fitsLeft && rightSpace >= leftSpace) ? "right" : "left");
    setHoverPanelHeight(rect.height);
    setIsHovered(true);
  };

  const handleCardBlur = (event: React.FocusEvent<HTMLDivElement>) => {
    if (tvMode && !event.currentTarget.contains(event.relatedTarget as Node | null)) {
      closeHover();
    }
  };

  // release everything on unmount
  useEffect(() => {
    const owner = ownerRef.current;
    return () => {
      clearTimers();
      if (activeOwner === owner) activeOwner = null;
      endHoverGuard(owner);
    };
  }, [clearTimers]);

  // close the like / dislike menus when clicking anywhere else
  useEffect(() => {
    if (!dislikeOpen && !likeOpen) return;
    const onDown = (e: PointerEvent) => {
      if (!dislikeRef.current?.contains(e.target as Node)) setDislikeOpen(false);
      if (!likeRef.current?.contains(e.target as Node)) setLikeOpen(false);
    };
    document.addEventListener("pointerdown", onDown, true);
    return () => document.removeEventListener("pointerdown", onDown, true);
  }, [dislikeOpen, likeOpen]);

  const handleToggleList = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    void setInWatchlist(item, !inList);
  };

  const sideHover = usePortrait && !continueMode && !hoverBelow;
  const isRanked = rank != null;
  const [loadedArtwork, setLoadedArtwork] = useState<string | null>(null);
  const [failedArtwork, setFailedArtwork] = useState<string | null>(null);
  const widthCls = moreLike
    ? "w-[220px] md:w-[280px] lg:w-[330px]"
    : fill
      ? "w-full"
      : usePortrait
        ? "w-[130px] md:w-[155px] lg:w-[180px]"
        : big
          ? "w-[250px] md:w-[300px] lg:w-[360px]"
          : "w-[180px] md:w-[230px] lg:w-[270px]";

  // Ranked cards size their numeral from the card's measured height, in real px
  // — never a viewport-relative unit.
  const r = rank as number;
  const [rankFont, setRankFont] = useState(0);
  const [rankGutter, setRankGutter] = useState(r >= 10 ? 54 : 36);
  const isDouble = r >= 10;

  const ratio = usePortrait ? "aspect-[2/3]" : "aspect-video";

  const releaseYear = item.releaseDate ? new Date(item.releaseDate).getFullYear() : null;

  const isTmdb = item.type === "movie" || item.type === "tv";
  const isAnime = itemIsAnime;

  // Lazily reveal far-off cards through the ONE shared observer above.
  const [isVisible, setIsVisible] = useState(priority);
  useEffect(() => {
    if (priority) {
      setIsVisible(true);
      return;
    }
    const el = cardRef.current;
    if (!el) return;
    return observeVisible(el, () => setIsVisible(true));
  }, [priority]);

  // Rank-numeral measurement. ONLY ranked cards need this — it used to run
  // (ResizeObserver + canvas + state updates) on every card on the page.
  useIsoLayoutEffect(() => {
    if (!isRanked) return;
    const roRef: { current: ResizeObserver | null } = { current: null };

    const apply = (_w: number, h: number) => {
      // Size the digit from the card HEIGHT — the dimension it must fit inside.
      // League Spartan 900 digits are ~0.66em of ink (+7px stroke). Targeting ink
      // ≈ 58% (single) / 54% (double) of the art height keeps the glyph's top
      // below the card's top edge, so the row strip's overflow can't slice it.
      const target = (isDouble ? 0.5 : 0.54) * h - 4;
      const f = Math.round(Math.max(88, Math.min(target / 0.72, isDouble ? 180 : 200)));
      setRankFont(f);
      // Gutter = full glyph width minus a small tuck under the poster, so
      // wide digits (2, 5, 0, 10) stay as complete as the skinny "1".
      const fallbackW = f * (isDouble ? 1.18 : r === 1 ? 0.48 : 0.78);
      const glyphW = measureGlyph(
        `900 ${f}px "League Spartan Variable", "Inter Variable", system-ui, sans-serif`,
        String(r),
        fallbackW,
      );
      const strokePad = 14;
      const overlap = 18;
      setRankGutter(Math.round(glyphW + strokePad - overlap));
    };

    const el = cardRef.current;
    if (!el) return;

    const rect = el.getBoundingClientRect();
    apply(rect.width, rect.height);

    if (typeof ResizeObserver === "undefined") return;
    roRef.current = new ResizeObserver(([entry]) =>
      apply(entry.contentRect.width, entry.contentRect.height),
    );
    roRef.current.observe(el);
    return () => roRef.current?.disconnect();
  }, [isRanked, isDouble, r]);

  const logoQ = useQuery<Awaited<ReturnType<typeof api.cardArt>>>({
    queryKey: ["card-art", item.type, item.id],
    queryFn: () => api.cardArt(item.type as "movie" | "tv", item.id),
    enabled: isVisible && isTmdb && !!item.id && !usePortrait,
    staleTime: 24 * 60 * 60 * 1000,
  });
  // Community-voted wordmark, wordmark-shaped only — boxy title-treatment tiles
  // render as opaque stickers, so those fall back to the bold-text title.
  const tmdbLogoUrl = pickTitleLogoUrl(logoQ.data?.logos);

  // Use TMDB logo for all types (anime now uses TMDB data)
  const logoUrl = tmdbLogoUrl;

  // TMDB tags the artwork that has the title text baked in with a language code
  // and leaves textless art null, so an English-tagged backdrop already reads as
  // scene + wordmark. The landscape card can therefore drop its own logo
  // overlay when we have one. This rides on the same /images payload the hover
  // logo needs, so it costs no extra request.
  const enBackdropUrl = useMemo(() => {
    const backdrops: { file_path?: string; iso_639_1?: string | null }[] =
      logoQ.data?.backdrops || [];
    const path = backdrops.find((b) => b.iso_639_1 === "en" && b.file_path)?.file_path;
    return path ? `${IMG}/w780${path}` : undefined;
  }, [logoQ.data]);

  // Hand-picked horizontal art wins over everything (horizontal cards only).
  const overrideUrl = !usePortrait ? BACKDROP_OVERRIDES[`${item.type}:${item.id}`] : undefined;

  // Landscape cards use the English title-bearing backdrop; don't briefly show
  // the textless generic backdrop while the images request is in flight.
  const rawImg = overrideUrl ?? (usePortrait ? item.poster : enBackdropUrl);
  const img = usePortrait ? resizedPoster(rawImg) : resizedBackdrop(rawImg);
  const artPending = !usePortrait && !overrideUrl && isTmdb && !logoQ.data && !logoQ.error;
  const imageLoaded = !!img && loadedArtwork === img;
  const imageFailed = !!img && failedArtwork === img;
  const showArtworkSkeleton = artPending || (!!img && !imageLoaded && !imageFailed);

  // Hover-only data waits for a real dwell (hoverSettled), not the first frame.
  const needsGenreFetch = (!cont.genres || cont.genres.length === 0) && isTmdb;
  const genreQ = useQuery<{ genres: { id: number; name: string }[] }>({
    queryKey: ["tmdb-genres", item.type],
    queryFn: async () => {
      const endpoint = item.type === "movie" ? "genre/movie/list" : "genre/tv/list";
      // Always go through the server-side proxy: the TMDB key must never be
      // shipped to the client.
      const res = await fetch(`/api/public/tmdb/${endpoint}`);
      if (!res.ok) return { genres: [] };
      return res.json();
    },
    enabled: hoverSettled && needsGenreFetch,
    staleTime: 7 * 24 * 60 * 60 * 1000,
  });

  let displayGenres: string[] = cont.genres?.filter(Boolean).slice(0, 3) ?? [];
  if (displayGenres.length === 0 && cont.genre_ids && genreQ.data?.genres) {
    const genreMap = new Map<number, string>(
      genreQ.data.genres.map((genre) => [genre.id, genre.name]),
    );
    displayGenres = cont.genre_ids
      .map((id) => genreMap.get(id))
      .filter((name): name is string => Boolean(name))
      .slice(0, 3);
  }

  const realRuntime = formatRuntime(cont.runtimeMinutes);
  const durationText = itemIsAnime
    ? cont.episodesCount
      ? `${cont.episodesCount} Episodes`
      : realRuntime || "Anime"
    : item.type === "tv"
      ? cont.seasonsCount
        ? `${cont.seasonsCount} ${cont.seasonsCount === 1 ? "Season" : "Seasons"}`
        : cont.episodesCount
          ? `${cont.episodesCount} Episodes`
          : "TV Series"
      : realRuntime;

  const chips: { label: string; tone: "red" | "gold" | "dark" | "green" }[] = [];
  if (!continueMode && ambientPct >= 95) chips.push({ label: "Watched", tone: "green" });

  const chipTone: Record<string, string> = {
    red: "bg-[#E50914] text-white",
    gold: "bg-amber-400 text-black",
    dark: "bg-black/70 backdrop-blur-md text-white border border-white/20",
    green: "bg-emerald-500 text-black",
  };

  return (
    <div
      ref={cardRef}
      data-media-card=""
      data-media-type={item.type}
      data-media-id={item.id}
      data-media-title={item.title}
      data-media-overview={item.overview}
      data-media-poster={item.poster}
      data-media-backdrop={item.backdrop}
      data-media-year={item.year}
      data-media-rating={item.rating}
      data-media-anime={item.isAnime}
      data-tv-focus-key={`media:${item.type}:${item.id}`}
      data-card-portrait={usePortrait || undefined}
      data-card-motion={continueMode ? "off" : "on"}
      data-card-revealed={isVisible ? "true" : "false"}
      role="button"
      tabIndex={0}
      onClick={(e) => {
        e.preventDefault();
        openCard();
      }}
      onKeyDown={(e) => {
        if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) {
          e.preventDefault();
          openCard();
        }
      }}
      onFocus={handleCardFocus}
      onBlur={handleCardBlur}
      onMouseEnter={tvMode ? undefined : scheduleOpen}
      onMouseMove={tvMode ? undefined : scheduleOpen}
      onMouseLeave={tvMode ? undefined : handleMouseLeave}
      className={`group relative self-start ${fill ? "" : "shrink-0"} ${widthCls} select-none font-display ${isRanked ? "" : `rounded-[14px] ${continueMode || hasContinueProgress ? "" : "bg-[#2c2f37]"}`}`}
      style={{
        // Ranked numerals sit behind the art (z0); keep idle cards at z1 so
        // neighbors can softly cover the digit. Hover still lifts above all.
        zIndex: isHovered ? 50 : 1,
        // For ranked cards, keep transformOrigin stable ("center center") to prevent
        // the card from shifting up/down on hover when transformOrigin changes.
        // For non-ranked cards, use the dynamic transformOrigin for proper panel alignment.
        transformOrigin: isRanked ? "center center" : transformOrigin,
        // Idle cards stay untransformed so the rank glyph isn't clipped by a
        // transformed containing block inside the row's overflow-x scroller.
        transform: isHovered ? `scale(${POPOUT_SCALE})` : "none",
        willChange: isHovered ? "transform" : "auto",
        // Static: the big hover shadow is a separate fading layer below, so no
        // shadow is ever animated on a scaling element.
        boxShadow: continueMode || hasContinueProgress ? "none" : "0 4px 12px rgba(0,0,0,0.6)",
        transition: "transform 150ms cubic-bezier(0.25, 1, 0.5, 1)",
        overflow: "visible",
        // Margin equals the actual gutter: hold for the hover side-panel, or
        // the rank's gutter when idle so the digit has room to its left.
        marginRight:
          sideHover && isHovered && hoverSide === "right" ? HOVER_PANEL_WIDTH + HOVER_PANEL_GAP : 0,
        // Ranked: the numeral lives in a margin gutter so the art itself stays
        // EXACTLY the trending-card size (padding would shrink the artwork).
        marginLeft: isRanked
          ? rankGutter
          : sideHover && isHovered && hoverSide === "left"
            ? HOVER_PANEL_WIDTH + HOVER_PANEL_GAP
            : 0,
      }}
    >
      {/* Big hover shadow: its own layer, opacity-only animation. */}
      {isHovered && (
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 rounded-[14px]"
          style={{
            boxShadow: "0px 12px 25px rgba(0,0,0,0.95)",
            animation: "pf-fade-in 150ms ease-out both",
          }}
        />
      )}

      {/* Ranked variant — big numeral behind the poster, peeking from the left. */}
      {isRanked && (
        <RankNumeral rank={rank} dimmed={isHovered} fontSize={rankFont} gutter={rankGutter} />
      )}

      <div
        className={`relative z-[1] ${ratio} w-full overflow-hidden ${!sideHover && isHovered ? "rounded-t-[14px]" : "rounded-[14px]"} ${isRanked || continueMode ? "bg-[#2c2f37]" : ""}`}
        style={
          continueMode || hasContinueProgress
            ? { boxShadow: "0 4px 12px rgba(0,0,0,0.6)" }
            : undefined
        }
      >
        {showArtworkSkeleton && <div aria-hidden="true" className="absolute inset-0 skeleton" />}
        {img && !imageFailed ? (
          <img
            src={img}
            srcSet={cardArtSrcSet(img, usePortrait)}
            sizes={
              fill
                ? "(max-width: 768px) 45vw, 28vw"
                : moreLike
                  ? "(max-width: 768px) 220px, (max-width: 1024px) 280px, 330px"
                  : usePortrait
                    ? "(max-width: 768px) 130px, (max-width: 1024px) 155px, 180px"
                    : big
                      ? "(max-width: 768px) 250px, (max-width: 1024px) 300px, 360px"
                      : "(max-width: 768px) 180px, (max-width: 1024px) 230px, 270px"
            }
            alt={item.title}
            // Intrinsic size matching the card's aspect ratio so no layout shift
            // is possible even if the container is ever restyled.
            width={usePortrait ? 780 : 1280}
            height={usePortrait ? 1170 : 720}
            loading={priority ? "eager" : "lazy"}
            fetchPriority={priority ? "high" : "low"}
            decoding="async"
            draggable={false}
            onLoad={() => setLoadedArtwork(img)}
            onError={() => setFailedArtwork(img)}
            className={`absolute inset-0 h-full w-full transition-opacity duration-300 ${imageLoaded ? "opacity-100" : "opacity-0"} ${isAnime && usePortrait ? "object-fill" : "object-cover"}`}
          />
        ) : isAnime && !usePortrait && item.poster && !artPending ? (
          // No banner: blurred cover as a clean backdrop, title on top.
          <div className="absolute inset-0 overflow-hidden bg-[#1c1c1c]">
            <img
              src={item.poster}
              alt=""
              loading="lazy"
              decoding="async"
              draggable={false}
              className="absolute inset-0 h-full w-full scale-125 object-cover blur-xl brightness-75"
            />
          </div>
        ) : (
          <div
            className="absolute inset-0 grid place-items-center p-2 text-center text-sm text-zinc-300 leading-[0.95]"
            style={{
              fontFamily: NF_FONT,
              fontWeight: 600,
              textTransform: "none",
              letterSpacing: "0.01em",
            }}
          >
            {item.title}
          </div>
        )}

        <svg
          aria-hidden="true"
          data-card-snow=""
          className="pointer-events-none absolute inset-x-0 top-0 z-[8] h-3 w-full"
          viewBox="0 0 100 18"
          preserveAspectRatio="none"
        >
          <path d={snowCapPath} fill="#f5f8fc" stroke="#dce8f5" strokeWidth="0.7" />
        </svg>

        {isHovered && hoverSettled && trailerKey && trailerReady && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 z-[2] overflow-hidden"
          >
            <iframe
              src={youtubeNoChromeEmbedUrl(trailerKey)}
              title={`${item.title} trailer`}
              loading="lazy"
              allow="autoplay; encrypted-media"
              referrerPolicy="strict-origin-when-cross-origin"
              className="absolute inset-0 h-full w-full scale-[1.08] border-0"
            />
          </div>
        )}

        {/* Descriptive chip stack — top-left */}
        {chips.length > 0 && (
          <div
            className="absolute top-0 left-0 z-10 flex max-w-[62%] flex-wrap gap-1 opacity-90"
            style={{ fontFamily: "var(--font-display)" }}
          >
            {chips.slice(0, 3).map((c) => (
              <span
                key={c.label}
                className={`rounded-br-[3px] px-1.5 py-[2px] text-[0.5rem] md:text-[0.55rem] font-black leading-none tracking-[0.09em] shadow-[0_2px_6px_rgba(0,0,0,0.6)] ${chipTone[c.tone]}`}
              >
                {c.label === "Watching" ? (
                  <span className="flex items-center gap-0.5">
                    <RotateCcw size={8} strokeWidth={3} />
                    Resume
                  </span>
                ) : (
                  c.label
                )}
              </span>
            ))}
          </div>
        )}

        {/* Status tags stay on the bottom edge; resume progress is shown below the artwork. */}
        {tag && !usePortrait && (
          <div
            className={`absolute bottom-0 left-1/2 z-10 hidden max-md:flex -translate-x-1/2 overflow-hidden ${
              roundedStatusTag ? "rounded-t-md" : ""
            }`}
            style={{ fontFamily: NF_FONT }}
          >
            <span
              className={`whitespace-nowrap ${roundedStatusTag ? "rounded-tl-md" : ""} font-bold text-[0.3rem] md:text-[0.35rem] leading-none px-1 md:px-1.5 py-[1px] ${
                tag === "COMING SOON"
                  ? "bg-black text-white"
                  : tag === "UNRELEASED"
                    ? "bg-black/75 text-white"
                    : "bg-[#E50914] text-white"
              }`}
              style={{
                textRendering: "optimizeLegibility",
                WebkitFontSmoothing: "antialiased",
                MozOsxFontSmoothing: "grayscale",
              }}
            >
              {formatBadgeLabel(tag)}
            </span>
            <span
              className={`whitespace-nowrap ${roundedStatusTag ? "rounded-tr-md" : ""} font-bold text-[0.3rem] md:text-[0.35rem] leading-none px-1 md:px-1.5 py-[1px] bg-white text-black`}
              style={{
                textRendering: "optimizeLegibility",
                WebkitFontSmoothing: "antialiased",
                MozOsxFontSmoothing: "grayscale",
              }}
            >
              {tag === "COMING SOON" || tag === "UNRELEASED" ? "Soon" : "Watch"}
            </span>
          </div>
        )}

        {/* Continue Watching section */}
        {continueMode && (
          <>
            <button
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                setWatchStatus(item, null);
              }}
              data-tv-action="continue-remove"
              aria-label="Remove from Continue Watching"
              className="absolute top-2 right-2 z-10 grid place-items-center w-7 h-7 shrink-0 aspect-square rounded-full bg-black/70 hover:bg-black text-white border border-white/25 hover:border-white opacity-0 group-hover:opacity-100 transition-colors duration-200"
            >
              <X size={14} strokeWidth={3} />
            </button>
          </>
        )}

        {!hasContinueProgress && ambientPct >= 2 && (
          <div className="absolute inset-x-0 bottom-0 z-[4] h-[3px] bg-white/25 pointer-events-none">
            <div className="h-full bg-[#E50914]" style={{ width: `${ambientPct}%` }} />
          </div>
        )}
      </div>

      {/* Keep this strip MOUNTED while hovered (just invisible): unmounting it
          shortened the whole row by its height and made the shelves below jump
          up by ~18px whenever a card with progress was hovered. Its height is
          PROGRESS_STRIP_PX, which the hover panel subtracts (below) so the
          invisible band never shows up as a gap above the panel. */}
      {hasContinueProgress && (
        <div
          aria-hidden={isHovered || undefined}
          className={`flex w-full flex-col items-center pt-[11px] pb-1 pointer-events-none transition-opacity duration-150 ${
            isHovered ? "opacity-0" : "opacity-100"
          }`}
        >
          <div
            className="h-[3px] w-[82%] overflow-hidden rounded-full bg-white/30"
            aria-label={`Playback progress ${Math.round(progressPct)} percent`}
          >
            <div
              className="h-full bg-[#E50914]"
              style={{ width: `${Math.max(2, progressPct)}%` }}
            />
          </div>
        </div>
      )}

      {/* Hover Card Content
          (DOM child of the card → moving card→popup never fires a leave)

          Mounted only when the card really opens, and animated by a mount-time
          keyframe (see pf-panel-x / pf-panel-y at the top of the file), so a
          sweep across a row never mounts a panel. */}
      {isHovered && (
        <div
          ref={popupRef}
          data-tv-card-panel=""
          style={{
            position: "absolute",
            // Sit right under the artwork, not under the card box: the invisible
            // progress strip below the art is still in flow, so subtract it.
            top: sideHover ? 0 : `calc(100% - ${hasContinueProgress ? PROGRESS_STRIP_PX : 0}px)`,
            left: sideHover
              ? hoverSide === "right"
                ? "100%"
                : `-${HOVER_PANEL_WIDTH + HOVER_PANEL_GAP}px`
              : 0,
            right: "auto",
            width: sideHover ? HOVER_PANEL_WIDTH : "100%",
            maxWidth: sideHover ? HOVER_PANEL_WIDTH : "100%",
            height: "auto",
            minHeight: sideHover ? hoverPanelHeight || 0 : continueMode ? "210px" : 0,
            overflow: "visible",
            // Softer, slightly grey black — a touch lighter than the artwork's
            // bed so the panel reads as its own surface, not a hole.
            background: "#1d1d1d",
            padding: "clamp(12px, 1.6vw, 16px)",
            borderTop: "1px solid rgba(255,255,255,0.08)",
            transformOrigin: sideHover
              ? hoverSide === "right"
                ? "left center"
                : "right center"
              : "center top",
            animation: sideHover
              ? "pf-panel-x 160ms cubic-bezier(0.25, 1, 0.5, 1) both"
              : "pf-panel-y 160ms cubic-bezier(0.25, 1, 0.5, 1) both",
            willChange: "transform, opacity",
            boxShadow: "0 14px 28px rgba(0,0,0,0.95)",
            zIndex: 20,
            borderRadius: sideHover
              ? hoverSide === "right"
                ? "0 10px 10px 0"
                : "10px 0 0 10px"
              : "0 0 10px 10px",
          }}
          className="flex flex-col gap-2 font-sans"
        >
          {/* Action Buttons Row */}
          <div className="flex flex-wrap items-center gap-2 md:gap-2.5">
            <button
              type="button"
              disabled={isUnreleasedMovie}
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                if (isUnreleasedMovie) return;
                // Direct play: resume from the exact next episode only in the
                // "Continue to" state; when resuming real progress we let the
                // player's own latest-progress lookup pick the episode.
                const ep = showRewatch
                  ? { season: isTvCard ? 1 : 0, episode: 1 }
                  : !showResume && nextUnwatchedEpisode
                    ? {
                        season: nextUnwatchedEpisode.season,
                        episode: nextUnwatchedEpisode.episode,
                      }
                    : undefined;
                openTitleModal(
                  item.type,
                  item.id,
                  cardRef.current?.getBoundingClientRect(),
                  true,
                  // Teleport straight into the player from the hover card.
                  // The details sheet still mounts and gets at least one paint;
                  // the highlight wipe covers it instantly so the user never sits
                  // on the details page.
                  true,
                  ep,
                  item,
                );
              }}
              className={`inline-flex h-12 min-w-[260px] flex-[1_1_260px] items-center justify-center gap-2 rounded-[5px] px-3 text-sm font-bold shadow-sm transition ${
                isUnreleasedMovie
                  ? "cursor-not-allowed bg-[#555] text-white/55 shadow-none"
                  : redPlay
                    ? "bg-[#E50914] text-white"
                    : "bg-white text-black"
              }`}
            >
              {!isUnreleasedMovie && (
                <Play size={18} fill={redPlay ? "white" : "black"} strokeWidth={0} />
              )}
              <span className="truncate max-w-[260px]">{playLabel}</span>
            </button>

            <button
              type="button"
              onClick={handleToggleList}
              onMouseEnter={tvMode ? undefined : () => setListHover(true)}
              onMouseLeave={tvMode ? undefined : () => setListHover(false)}
              onFocus={tvMode ? () => setListHover(true) : undefined}
              onBlur={tvMode ? () => setListHover(false) : undefined}
              aria-label={inList ? "Remove from My List" : "Add to My List"}
              className="grid place-items-center h-10 w-10 shrink-0 rounded-full bg-[#292929] text-white transition hover:bg-[#303030]"
              style={{ border: 0 }}
            >
              {inList ? (
                listHover ? (
                  <X size={15} strokeWidth={3} />
                ) : (
                  <Check size={15} strokeWidth={3} />
                )
              ) : (
                <Plus size={20} strokeWidth={2.5} />
              )}
            </button>

            {/* Like — two strengths (mirrors the details page: thumb / love-it) */}
            <div ref={likeRef} className="relative inline-flex shrink-0">
              <button
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setLikeOpen((o) => !o);
                }}
                aria-label={isLiked ? "Change like" : "Like"}
                aria-expanded={likeOpen}
                className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-[#292929] text-white transition hover:bg-[#303030]"
                style={{
                  backgroundColor: isLiked
                    ? likeKind === "fire"
                      ? "rgba(249,115,22,0.55)"
                      : "#E50914"
                    : undefined,
                }}
              >
                {isLiked && likeKind === "fire" ? (
                  <Flame size={17} strokeWidth={2.5} className="text-white" />
                ) : (
                  <ThumbsUp size={18} strokeWidth={2.5} className="text-white" />
                )}
              </button>
              {likeOpen && (
                <div
                  role="menu"
                  className="absolute bottom-[calc(100%+6px)] right-0 z-[100] flex items-center gap-1 rounded-full border border-white/15 bg-zinc-950/95 p-1 shadow-2xl backdrop-blur"
                >
                  <button
                    onClick={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      toggleLike(item, "thumb");
                      setLikeOpen(false);
                    }}
                    title="Like"
                    aria-label="Like"
                    className={`grid place-items-center w-8 h-8 rounded-full transition ${isLiked && likeKind === "thumb" ? "bg-[#E50914] text-white" : "text-zinc-300 hover:bg-white/10"}`}
                  >
                    <ThumbsUp size={14} strokeWidth={2.5} />
                  </button>
                  <button
                    onClick={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      toggleLike(item, "fire");
                      setLikeOpen(false);
                    }}
                    title="Love it"
                    aria-label="Love it"
                    className={`grid place-items-center w-8 h-8 rounded-full transition ${isLiked && likeKind === "fire" ? "bg-orange-500 text-white" : "text-orange-300 hover:bg-white/10"}`}
                  >
                    <Flame size={14} strokeWidth={2.5} />
                  </button>
                </div>
              )}
            </div>

            {/* Dislike — two strengths */}
            <div ref={dislikeRef} className="relative inline-flex shrink-0">
              <button
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setDislikeOpen((o) => !o);
                }}
                aria-label={isDisliked ? "Change dislike" : "Dislike"}
                aria-expanded={dislikeOpen}
                className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-[#292929] text-white transition hover:bg-[#303030]"
                style={{
                  backgroundColor: isDisliked
                    ? dislikeKind === "disgust"
                      ? "rgba(220,38,38,0.5)"
                      : "#ef4444"
                    : undefined,
                }}
              >
                {dislikeKind === "disgust" ? (
                  <Angry size={13} strokeWidth={2.5} className="text-white" />
                ) : (
                  <ThumbsDown size={18} strokeWidth={2.5} className="text-white" />
                )}
              </button>
              {dislikeOpen && (
                <div
                  role="menu"
                  className="absolute bottom-[calc(100%+6px)] right-0 z-[100] flex items-center gap-1 rounded-full border border-white/15 bg-zinc-950/95 p-1 shadow-2xl backdrop-blur"
                >
                  <button
                    onClick={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      toggleDislike(item, "normal");
                      setDislikeOpen(false);
                    }}
                    title="Dislike"
                    aria-label="Dislike"
                    className={`grid place-items-center w-8 h-8 rounded-full transition ${dislikeKind === "normal" ? "bg-red-500 text-white" : "text-zinc-300 hover:bg-white/10"}`}
                  >
                    <Ban size={14} strokeWidth={2.5} />
                  </button>
                  <button
                    onClick={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      toggleDislike(item, "disgust");
                      setDislikeOpen(false);
                    }}
                    title="Disgust"
                    aria-label="Disgust"
                    className={`grid place-items-center w-8 h-8 rounded-full transition ${dislikeKind === "disgust" ? "bg-red-700 text-white" : "text-red-300 hover:bg-white/10"}`}
                  >
                    <Angry size={12} strokeWidth={2.5} />
                  </button>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                openTitleModal(
                  item.type,
                  item.id,
                  cardRef.current?.getBoundingClientRect(),
                  false,
                  false,
                  undefined,
                  item,
                );
              }}
              aria-label={`Open details for ${item.title}`}
              className="grid place-items-center h-10 w-10 shrink-0 rounded-full bg-[#292929] text-white transition hover:bg-[#303030]"
            >
              <Info size={19} strokeWidth={2.5} />
            </button>
          </div>

          {!continueMode && !user?.isGuest && (
            <div className="flex items-center gap-0.5 text-xs font-semibold text-white">
              <img
                src="/assets/icon-64.png"
                alt="WatchWave"
                width={32}
                height={32}
                className="w-3.5 h-3.5 object-contain"
              />
              {/* Filled in when the browser is idle; the slot is reserved so nothing shifts. */}
              <span
                style={{
                  opacity: matchPct != null && matchPct >= 70 ? 1 : 0,
                  transition: "opacity 120ms ease",
                }}
              >
                {matchPct ?? 0}%
              </span>
            </div>
          )}

          <div className="flex items-center gap-1.5 whitespace-nowrap text-[0.68rem] font-bold text-white">
            {item.certification && (
              <span className="rounded-[2px] bg-[#4a4a4a] px-0.5 py-0 text-[6px] font-black leading-none text-white">
                {item.certification}
              </span>
            )}
            {releaseYear && <span>{releaseYear}</span>}
            {durationText && <span>{durationText}</span>}
            {rating && (
              <span className="ml-0.5 inline-flex items-center gap-0.5 text-red-500">
                <Star size={11} fill="currentColor" strokeWidth={2.5} />
                {rating.toFixed(1)}
              </span>
            )}
          </div>

          {item.overview && (
            <p className="line-clamp-3 text-[0.75rem] leading-[1.3] font-sans font-medium text-white">
              {item.overview}
            </p>
          )}

          {/* Genres section */}
          {displayGenres.length > 0 && (
            <div className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-1 overflow-visible pt-0.5 font-sans text-[clamp(0.65rem,0.9vw,0.75rem)] font-bold tracking-normal text-white">
              {displayGenres.map((g, idx) => (
                <div key={g} className="flex min-w-0 max-w-full items-center gap-1.5">
                  <span className="break-words">{g}</span>
                  {idx < displayGenres.length - 1 && (
                    <span className="text-zinc-600 font-black text-[0.7rem]">•</span>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
});

// =============================================================
// MediaRow — Netflix-style slider row with edge arrows
//   <MediaRow title="Trending Now" options={{}}>
//     {items.map((i) => <MediaCard key={`${i.type}-${i.id}`} item={i} />)}
//   </MediaRow>
//
// If a row's cards drop their popup BELOW the card (hoverBelow /
// landscape), pass bottomRoom={230} so the popup isn't clipped.
// =============================================================

// Handle width == row side padding, exactly like Netflix (the handle
// sits in the gutter and overlaps the "peek" of the next/prev card).
const ROW_PAD = "clamp(40px, 4vw, 64px)";
// Vertical breathing room so the 1.07x pop-out isn't clipped.
const V_PAD = 24;
// Netflix handle colors: hsla(0, 0%, 8%, .5) → hsla(0, 0%, 8%, .7) on hover
const HANDLE_BG = "rgba(20, 20, 20, 0.5)";
const HANDLE_BG_HOVER = "rgba(20, 20, 20, 0.7)";

const padOf = (el: HTMLElement) => parseFloat(getComputedStyle(el).paddingLeft) || 0;

// ─────────────────────────────────────────────────────────────
// Handle (the arrow + backdrop)
// ─────────────────────────────────────────────────────────────
function Handle({
  dir,
  disabled,
  onClick,
  bottomRoom,
}: {
  dir: "left" | "right";
  disabled: boolean;
  onClick: () => void;
  bottomRoom: number;
}) {
  const [hover, setHover] = useState(false);
  const isLeft = dir === "left";
  const Icon = isLeft ? ChevronLeft : ChevronRight;

  return (
    <button
      type="button"
      aria-label={isLeft ? "Previous titles" : "Next titles"}
      aria-hidden={disabled}
      tabIndex={disabled ? -1 : 0}
      onClick={onClick}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      onBlur={() => setHover(false)}
      className={[
        "absolute z-[60] flex items-center justify-center text-white outline-none",
        "transition-[opacity,background-color] duration-200 motion-reduce:transition-none",
        "[@media(pointer:coarse)]:hidden",
        isLeft ? "left-0 rounded-r-[4px]" : "right-0 rounded-l-[4px]",
        disabled
          ? "pointer-events-none opacity-0"
          : "opacity-0 group-hover/row:opacity-100 focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-white/80",
      ].join(" ")}
      style={{
        top: V_PAD,
        bottom: V_PAD + bottomRoom,
        width: ROW_PAD,
        backgroundColor: hover ? HANDLE_BG_HOVER : HANDLE_BG,
      }}
    >
      <Icon
        size={40}
        strokeWidth={2.75}
        className="drop-shadow-[0_1px_3px_rgba(0,0,0,0.6)] motion-reduce:transition-none"
        style={{
          transform: hover ? "scale(1.3)" : "scale(1)",
          transition: "transform 150ms cubic-bezier(0.25, 1, 0.5, 1)",
        }}
      />
    </button>
  );
}

// ─────────────────────────────────────────────────────────────
// Row
// ─────────────────────────────────────────────────────────────
type SliderState = { canLeft: boolean; canRight: boolean; pages: number; page: number };

export function MediaRow({
  title,
  children,
  bottomRoom = 0,
  className = "",
}: {
  title?: string;
  children: ReactNode;
  bottomRoom?: number;
  className?: string;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const raf = useRef(0);
  const [s, setS] = useState<SliderState>({ canLeft: false, canRight: false, pages: 1, page: 0 });

  const measure = useCallback(() => {
    const el = scroller.current;
    if (!el) return;
    const view = el.clientWidth - padOf(el) * 2;
    const max = el.scrollWidth - el.clientWidth;
    const canLeft = el.scrollLeft > 4;
    const canRight = el.scrollLeft < max - 4;
    const pages = max > 4 && view > 0 ? Math.ceil(max / view) + 1 : 1;
    let page = view > 0 ? Math.round(el.scrollLeft / view) : 0;
    if (!canRight) page = pages - 1;
    page = Math.max(0, Math.min(pages - 1, page));
    setS((prev) =>
      prev.canLeft === canLeft &&
      prev.canRight === canRight &&
      prev.pages === pages &&
      prev.page === page
        ? prev
        : { canLeft, canRight, pages, page },
    );
  }, []);

  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const onScroll = () => {
      cancelAnimationFrame(raf.current);
      raf.current = requestAnimationFrame(measure);
    };
    el.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    const ro = new ResizeObserver(onScroll);
    ro.observe(el);
    // rows are usually filled after a fetch → re-measure when cards are added/removed
    const mo = new MutationObserver(onScroll);
    mo.observe(el, { childList: true });
    measure();
    return () => {
      cancelAnimationFrame(raf.current);
      el.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      ro.disconnect();
      mo.disconnect();
    };
  }, [measure]);

  // Scroll one "page", snapping so a card always lands right after the left handle.
  const go = useCallback((dir: 1 | -1) => {
    const el = scroller.current;
    if (!el) return;
    const pad = padOf(el);
    const view = el.clientWidth - pad * 2;
    const max = el.scrollWidth - el.clientWidth;
    const from = el.scrollLeft;
    const snaps = (Array.from(el.children) as HTMLElement[]).map((k) => k.offsetLeft - pad);
    if (snaps.length === 0) return;

    const desired = from + dir * view;
    let target = snaps.reduce(
      (best, x) => (Math.abs(x - desired) < Math.abs(best - desired) ? x : best),
      snaps[0],
    );

    // always make progress
    if (dir === 1 && target <= from + 4) target = snaps.find((x) => x > from + 4) ?? max;
    if (dir === -1 && target >= from - 4)
      target = [...snaps].reverse().find((x) => x < from - 4) ?? 0;

    target = Math.max(0, Math.min(max, target));
    el.scrollTo({ left: target, behavior: "smooth" });
  }, []);

  return (
    <section
      className={`group/row relative ${className}`}
      style={{ marginBottom: bottomRoom ? -bottomRoom : undefined }}
    >
      {(title || s.pages > 1) && (
        <div
          className="mb-1 flex items-end justify-between"
          style={{ paddingLeft: ROW_PAD, paddingRight: ROW_PAD }}
        >
          {title ? (
            <h2 className="text-[clamp(1.1rem,1.4vw,1.5rem)] font-bold leading-tight text-[#e5e5e5] transition-colors hover:text-white">
              {title}
            </h2>
          ) : (
            <span />
          )}

          {s.pages > 1 && (
            <div
              className="mb-1 flex items-center gap-[2px] opacity-0 transition-opacity duration-200 group-hover/row:opacity-100 motion-reduce:transition-none"
              aria-hidden
            >
              {Array.from({ length: s.pages }).map((_, i) => (
                <span
                  key={i}
                  className={`h-[2px] w-3 ${i === s.page ? "bg-[#aaa]" : "bg-[#4d4d4d]"}`}
                />
              ))}
            </div>
          )}
        </div>
      )}

      <div className="relative">
        <Handle dir="left" disabled={!s.canLeft} onClick={() => go(-1)} bottomRoom={bottomRoom} />
        <Handle dir="right" disabled={!s.canRight} onClick={() => go(1)} bottomRoom={bottomRoom} />

        <div
          ref={scroller}
          // pointer-events trick: the padded gutter/room never blocks stuff behind it,
          // only the cards themselves catch the pointer.
          className="relative flex gap-2 overflow-x-auto overflow-y-hidden overscroll-x-contain pointer-events-none [&>*]:pointer-events-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          style={{
            paddingLeft: ROW_PAD,
            paddingRight: ROW_PAD,
            paddingTop: V_PAD,
            paddingBottom: V_PAD + bottomRoom,
          }}
        >
          {children}
        </div>
      </div>
    </section>
  );
}
