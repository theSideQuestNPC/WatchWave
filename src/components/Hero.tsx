// =============================================================
// Hero.tsx
// Inset rounded hero card on a flat, title-coloured backdrop.
// =============================================================

import { Play, Info, VolumeX, Volume2, Plus, Check } from "lucide-react";
import { quietYouTubeHandlers } from "@/lib/trailerPlayback";
import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type WheelEvent as ReactWheelEvent,
} from "react";
import { useQuery } from "@/lib/dataFetch";
import { api, type AnimeArtwork, type MediaItem } from "@/lib/api";
import { getHeroImageSource, getResponsiveTmdbSrcSet } from "@/lib/heroImage";
import { registerYouTubeIframe, sendYouTubeCommand } from "@/lib/youtubeApi";
import { pickTitleLogoUrl } from "@/lib/titleLogo";
import { setInWatchlist, useTitleState } from "@/lib/titleState";
import { cacheItemGenres } from "@/lib/recommendationEngine";
import { useTitleModalActions, useTitleModalState } from "@/lib/titleModalContext";
import { useTrailerPlayback } from "@/lib/useTrailerPlayback";
import { usePlayerPreferences } from "@/lib/playerPreferences";
import { fetchTrailerData, trailerQueryKey, youtubeNoChromeEmbedUrl } from "@/lib/trailer";
import { hasTrailerEnded } from "@/lib/trailerEnded";
import { useAmbientTheme, useAnimatedTheme } from "@/lib/ambientTheme";
import { useContinuousAmbient } from "@/lib/continuousAmbient";
import { useExperimentalFeatures } from "@/lib/experimentalFeatures";

const NF_HERO_FONT = '"Inter Variable", system-ui, sans-serif';

// ── Tunables ────────────────────────────────────────────────
const MAX_SLIDES = 7;
const ENABLE_TRAILER = true;
const TRAILER_LOAD_MS = 800;
const TRAILER_PLAY_MS = 400;
// If a slide shows no trailer playback progress within this window — no
// trailer at all, a blocked/age-gated embed, or a dead video — move on.
const TRAILER_START_TIMEOUT_MS = 7_000;
// Mobile auto-rotate interval (10 seconds)
const MOBILE_SLIDE_INTERVAL_MS = 10_000;

function formatAnimeHeroFallbackTitle(title: string): string {
  const normalized = title.toLowerCase();
  return normalized ? normalized.charAt(0).toUpperCase() + normalized.slice(1) : title;
}

function themeKey(item: Pick<MediaItem, "type" | "id">): string {
  return `${item.type}:${item.id}`;
}

function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState(() =>
    typeof window !== "undefined" && typeof window.matchMedia === "function"
      ? window.matchMedia("(prefers-reduced-motion: reduce)").matches
      : false,
  );
  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const onChange = () => setReduced(mq.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);
  return reduced;
}

// ─────────────────────────────────────────────────────────────
// My List toggle
// ─────────────────────────────────────────────────────────────
function HeroListButton({ item, trailerPlaying }: { item: MediaItem; trailerPlaying: boolean }) {
  const state = useTitleState(item.type, item.id);
  const inList = !!state?.inWatchlist;
  return (
    <button
      type="button"
      onClick={() => setInWatchlist(item, !inList)}
      aria-pressed={inList}
      aria-label={inList ? "Remove from My List" : "Add to My List"}
      className="flex shrink-0 items-center justify-center aspect-square rounded-full text-white bg-[rgba(109,109,110,0.7)] hover:bg-[rgba(109,109,110,0.45)] backdrop-blur-sm active:scale-95 h-[44px] w-[44px] min-h-[44px] min-w-[44px] sm:h-12 sm:w-12 sm:min-h-0 sm:min-w-0 transition-all shadow-md select-none focus-visible:ring-4 focus-visible:ring-white"
      style={{ boxShadow: trailerPlaying ? "0 -7px 18px rgba(0,0,0,0.48)" : undefined }}
    >
      {inList ? (
        <Check size={22} className="sm:size-7" />
      ) : (
        <Plus size={22} className="sm:size-7" />
      )}
    </button>
  );
}

export function HeroActions({
  item,
  trailerPlaying,
  muted,
  onToggleMute,
  showMobileMute = false,
}: {
  item: MediaItem;
  trailerPlaying: boolean;
  muted?: boolean;
  onToggleMute?: () => void;
  showMobileMute?: boolean;
}) {
  const { open: openModal } = useTitleModalActions();
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const releaseDate = item.releaseDate
    ? new Date(`${item.releaseDate.slice(0, 10)}T00:00:00`)
    : null;
  const isUnreleasedMovie =
    item.type === "movie" &&
    releaseDate !== null &&
    Number.isFinite(releaseDate.getTime()) &&
    releaseDate > today;

  return (
    <div className="flex w-full items-center gap-3 sm:w-auto">
      <button
        type="button"
        disabled={isUnreleasedMovie}
        onClick={() => openModal(item.type, item.id, undefined, true)}
        className={`flex h-14 min-w-0 flex-[1.22] items-center justify-center gap-2 rounded-[4px] px-4 text-[17px] transition-all select-none focus-visible:ring-4 focus-visible:ring-white active:brightness-90 sm:h-12 sm:flex-none sm:gap-2 sm:px-6 sm:text-[18px] lg:text-[20px] ${
          isUnreleasedMovie
            ? "cursor-not-allowed bg-[#555] text-white/55"
            : "bg-white text-black hover:bg-[#e6e6e6] active:scale-95"
        }`}
        style={{
          fontFamily: NF_HERO_FONT,
          fontWeight: trailerPlaying ? 700 : 600,
          letterSpacing: "0.02em",
          boxShadow:
            trailerPlaying && !isUnreleasedMovie ? "0 -7px 18px rgba(0,0,0,0.48)" : undefined,
        }}
      >
        {!isUnreleasedMovie && (
          <>
            <Play size={20} className="sm:hidden" fill="black" strokeWidth={0} aria-hidden="true" />
            <Play
              size={24}
              className="hidden sm:block"
              fill="black"
              strokeWidth={0}
              aria-hidden="true"
            />
          </>
        )}
        {isUnreleasedMovie ? `Coming Soon` : `Play`}
      </button>

      <div className="contents sm:flex sm:flex-none sm:items-center sm:gap-3">
        <button
          type="button"
          onClick={() => openModal(item.type, item.id)}
          className="flex h-14 min-w-0 flex-1 items-center justify-center gap-2 rounded-[4px] bg-[#6d6d6e] px-4 text-[17px] text-white transition-all select-none hover:bg-[#868687] active:scale-95 active:brightness-90 focus-visible:ring-4 focus-visible:ring-white sm:h-12 sm:flex-none sm:gap-2 sm:px-6 sm:text-[18px] lg:text-[20px]"
          style={{
            fontFamily: NF_HERO_FONT,
            fontWeight: trailerPlaying ? 700 : 600,
            letterSpacing: "0.02em",
            boxShadow: trailerPlaying ? "0 -7px 18px rgba(0,0,0,0.48)" : undefined,
          }}
        >
          <Info size={24} className="hidden sm:block" aria-hidden="true" />
          <span className="sm:hidden">More Info</span>
          <span className="hidden sm:inline">More Info</span>
        </button>

        {/* Mobile mute — icon only, compact */}
        {showMobileMute && onToggleMute && (
          <button
            type="button"
            onClick={onToggleMute}
            aria-label={muted ? "Unmute video" : "Mute video"}
            className="flex sm:hidden shrink-0 items-center justify-center h-11 w-11 rounded-full text-white/80 hover:text-white bg-[rgba(109,109,110,0.7)] hover:bg-[rgba(109,109,110,0.45)] active:scale-95 transition-all"
          >
            {muted ? (
              <VolumeX size={20} strokeWidth={2.5} />
            ) : (
              <Volume2 size={20} strokeWidth={2.5} />
            )}
          </button>
        )}

        <div className="hidden sm:block">
          <HeroListButton item={item} trailerPlaying={trailerPlaying} />
        </div>
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────
// Skeleton loader
//
// The shape of the real stack — title, meta line, one paragraph line, the
// action row and the slide bars — pinned bottom-left inside the same inset
// rounded card the loaded hero uses. Shared with the home page so every hero
// waits behind the identical placeholder.
// ─────────────────────────────────────────────────────────────
export function HeroSkeleton() {
  return (
    <div
      className="ww-hero-wrap relative isolate w-full pb-0 pt-0 sm:pb-12 sm:pt-[76px]"
      aria-hidden="true"
    >
      <div
        className="ww-hero-surface relative mx-0 flex h-[100dvh] animate-pulse flex-col justify-end overflow-hidden rounded-none bg-[#1b1b1b] sm:mx-[4%] sm:block sm:h-[82vh] sm:min-h-[640px] sm:rounded-[18px] md:h-[clamp(640px,84vh,900px)]"
        style={{
          boxShadow: "0 18px 50px rgba(0,0,0,0.8)",
        }}
      >
        <div className="relative flex min-h-[220px] shrink-0 flex-col items-center gap-3 px-[18px] pb-[calc(var(--safe-bottom,0px)+26px)] pt-4 sm:absolute sm:inset-x-auto sm:bottom-10 sm:left-10 sm:min-h-0 sm:items-start sm:p-0">
          <div className="h-8 sm:h-12 w-56 sm:w-72 rounded bg-white/10" />
          <div className="h-4 w-40 rounded bg-white/10" />
          <div className="h-9 w-full max-w-[420px] rounded bg-white/10 sm:h-4" />
          <div className="mt-1 flex w-full gap-3 sm:w-auto sm:gap-3">
            <div className="h-14 flex-[1.22] rounded-[4px] bg-white/10 sm:h-12 sm:w-28 sm:flex-none" />
            <div className="h-14 flex-1 rounded-[4px] bg-white/10 sm:h-12 sm:w-32 sm:flex-none" />
          </div>
          <div className="mt-1 hidden gap-1.5 sm:flex">
            <div className="h-[3px] w-6 sm:w-8 rounded-full bg-white/10" />
            <div className="h-[3px] w-6 sm:w-8 rounded-full bg-white/10" />
            <div className="h-[3px] w-6 sm:w-8 rounded-full bg-white/10" />
          </div>
        </div>
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────
// Hero
// ─────────────────────────────────────────────────────────────
export function Hero({ items }: { items: MediaItem[] }) {
  const reduceMotion = usePrefersReducedMotion();
  const { preferences } = usePlayerPreferences();

  const [muted, setMuted] = useState(preferences.trailersStartMuted);
  const [trailerPlaying, setTrailerPlaying] = useState(false);
  const [trailerVisible, setTrailerVisible] = useState(false);
  const [iframeLoaded, setIframeLoaded] = useState(false);
  const [index, setIndex] = useState(0);
  const [hovered, setHovered] = useState(false);
  const [tabHidden, setTabHidden] = useState(
    typeof document !== "undefined" ? document.hidden : false,
  );

  // Which of the title's candidate trailers is currently loaded. Bumped when
  // the embed reports an error (region lock / embedding disabled) so we try
  // the next video instead of giving up on the title.
  const [altIdx, setAltIdx] = useState(0);
  const altIdxRef = useRef(0);
  altIdxRef.current = altIdx;
  const keysRef = useRef<string[]>([]);

  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const heroCardRef = useRef<HTMLDivElement | null>(null);
  const { active: activeTitle } = useTitleModalState();
  const trailerAllowed = useTrailerPlayback(heroCardRef, !!activeTitle);
  useEffect(() => {
    if (!trailerAllowed) return;
    const restore = quietYouTubeHandlers();
    return restore;
  }, [trailerAllowed]);
  useEffect(() => {
    setMuted(preferences.trailersStartMuted);
  }, [preferences.trailersStartMuted]);
  useEffect(() => {
    if (!trailerAllowed) {
      setMuted(true);
      setTrailerVisible(false);
      // The embed is removed while covered or offscreen. Forget its progress
      // and hover so the returning trailer is watched afresh and a slide whose
      // new embed stays silent still rotates instead of freezing.
      trailerProgressRef.current = false;
      setHovered(false);
    }
  }, [trailerAllowed]);
  const pointerStartX = useRef<number | null>(null);
  const wheelAccumRef = useRef(0);
  const wheelCooldownRef = useRef(0);
  const [isMobileView, setIsMobileView] = useState(
    () => typeof window !== "undefined" && window.innerWidth < 768,
  );
  const isMobileViewRef = useRef(isMobileView);

  const slides = (items || []).filter((i) => i?.id != null && i?.type).slice(0, MAX_SLIDES);
  // Safe index handles negative values correctly for infinite looping.
  const safeIndex =
    slides.length > 0 ? ((index % slides.length) + slides.length) % slides.length : 0;
  const item = slides[safeIndex] ?? null;
  // Phones use a textless poster (no baked-in title) so the title logo sits on top.
  const textlessQ = useQuery({
    queryKey: ["hero-textless-poster", item?.type, item?.id],
    queryFn: async () => {
      const r = await api.images(item!.type as "movie" | "tv", item!.id);
      const p = (r?.posters || []).find((x: { iso_639_1?: string | null }) => !x.iso_639_1);
      return p?.file_path ? `https://image.tmdb.org/t/p/w780${p.file_path}` : "";
    },
    enabled: isMobileView && !!item && item.type !== "anime",
    staleTime: 24 * 60 * 60 * 1000,
  });
  const heroSrc = isMobileView
    ? textlessQ.data || (textlessQ.isLoading ? "" : item?.backdrop || item?.poster || "")
    : getHeroImageSource(item?.backdrop, item?.poster, false);

  // One flat colour per title, sampled from its poster + backdrop (see
  // lib/ambientTheme). The animated value eases from one title's colour to the
  // next; it is always a single solid colour, never a gradient.
  const targetTheme = useAmbientTheme(item, true);
  const activeTheme = useAnimatedTheme(targetTheme, 0);
  useContinuousAmbient(activeTheme.theme);
  const experimentalFeatures = useExperimentalFeatures();

  useEffect(() => {
    if (item) cacheItemGenres(item);
  }, [item]);

  useEffect(() => {
    const onVis = () => setTabHidden(document.hidden);
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, []);

  const [slots, setSlots] = useState<[string, string]>([heroSrc, ""]);
  const [activeSlot, setActiveSlot] = useState<0 | 1>(0);
  const slotsRef = useRef<[string, string]>([heroSrc, ""]);
  const activeSlotRef = useRef<0 | 1>(0);
  const pendingSlotRef = useRef<{ slot: 0 | 1; src: string } | null>(null);

  useEffect(() => {
    if (!heroSrc) return;
    const cur = activeSlotRef.current;
    if (slotsRef.current[cur] === heroSrc) return;

    if (!slotsRef.current[0] && !slotsRef.current[1]) {
      const first: [string, string] = [heroSrc, ""];
      slotsRef.current = first;
      setSlots(first);
      return;
    }

    const next = (1 - cur) as 0 | 1;
    let cancelled = false;
    const img = new Image();
    img.src = heroSrc;
    const commit = () => {
      if (cancelled) return;
      const s: [string, string] = [...slotsRef.current] as [string, string];
      s[next] = heroSrc;
      slotsRef.current = s;
      pendingSlotRef.current = { slot: next, src: heroSrc };
      setSlots(s);
    };
    if (img.complete && img.naturalWidth > 0) commit();
    else {
      img.onload = commit;
      // If the incoming image fails, leave the current backdrop untouched.
      // Promoting a broken/empty slot makes the hero briefly show its black base.
      img.onerror = () => {
        cancelled = true;
      };
    }
    return () => {
      cancelled = true;
    };
  }, [heroSrc]);

  const goToSlide = (i: number) => {
    if (slides.length < 2) return;
    setIndex(((i % slides.length) + slides.length) % slides.length);
  };
  const goNext = () => goToSlide(safeIndex + 1);
  const goPrev = () => goToSlide(safeIndex - 1);

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    pointerStartX.current = e.clientX;
  };
  const onPointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (pointerStartX.current == null) return;
    const dx = e.clientX - pointerStartX.current;
    pointerStartX.current = null;
    if (slides.length < 2 || Math.abs(dx) < 50) return;
    if (dx < 0) goNext();
    else goPrev();
  };
  const onPointerEnter = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.pointerType === "mouse") setHovered(true);
  };
  const onPointerLeave = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.pointerType === "mouse") setHovered(false);
  };

  const onWheel = (e: ReactWheelEvent<HTMLDivElement>) => {
    if (slides.length < 2) return;
    const { deltaX, deltaY } = e;
    if (Math.abs(deltaX) <= Math.abs(deltaY) || Math.abs(deltaX) < 8) return;
    e.preventDefault();
    const now = Date.now();
    if (now < wheelCooldownRef.current) return;
    wheelAccumRef.current += deltaX;
    if (Math.abs(wheelAccumRef.current) >= 90) {
      if (wheelAccumRef.current < 0) goNext();
      else goPrev();
      wheelAccumRef.current = 0;
      wheelCooldownRef.current = now + 600;
    } else {
      setTimeout(() => {
        wheelAccumRef.current *= 0.5;
      }, 200);
    }
  };

  // True once the current slide's trailer has actually reported playback.
  const trailerProgressRef = useRef(false);
  // True once every candidate trailer for the slide has errored.
  const trailerErrorRef = useRef(false);

  useEffect(() => {
    const checkMobile = () => {
      const mobile = window.innerWidth < 768;
      isMobileViewRef.current = mobile;
      setIsMobileView(mobile);
    };
    window.addEventListener("resize", checkMobile);
    return () => window.removeEventListener("resize", checkMobile);
  }, []);

  useEffect(() => {
    trailerProgressRef.current = false;
    trailerErrorRef.current = false;
  }, [safeIndex]);

  // YouTube embeds stay completely silent until the parent says it is
  // listening: without this handshake, no infoDelivery / state / error events
  // ever arrive, so the watchdog below can't tell a playing trailer from a
  // broken one. Re-send until the embed answers; it replies
  // "alreadyInitialized" once is enough.
  useEffect(() => {
    if (!trailerAllowed || !trailerPlaying) return;
    const send = () => {
      iframeRef.current?.contentWindow?.postMessage(
        JSON.stringify({ event: "listening", id: `hero-${safeIndex}-${altIdx}` }),
        "*",
      );
    };
    send();
    const iv = window.setInterval(send, 1500);
    return () => window.clearInterval(iv);
  }, [trailerAllowed, trailerPlaying, safeIndex, altIdx]);

  // Rotate past a slide whose trailer never reports playback — a geo-blocked,
  // deleted, or otherwise broken embed must not freeze the carousel. Trailers
  // that actually play advance when they end. The timer restarts whenever we switch to a backup
  // video (altIdx) so each candidate gets a fair window.
  useEffect(() => {
    if (isMobileView || !trailerAllowed || slides.length < 2 || hovered || tabHidden) return;
    const t = window.setTimeout(() => {
      if (trailerProgressRef.current) return;
      setIndex((i) => (i + 1) % slides.length);
    }, TRAILER_START_TIMEOUT_MS);
    return () => window.clearTimeout(t);
  }, [isMobileView, trailerAllowed, safeIndex, altIdx, slides.length, hovered, tabHidden]);

  useEffect(() => {
    if (!trailerAllowed || !trailerPlaying) return;
    const iframeWindow = iframeRef.current?.contentWindow;
    if (!iframeWindow) return;
    let advanced = false;
    const onMessage = (e: MessageEvent) => {
      if (e.origin !== "https://www.youtube.com" || e.source !== iframeWindow || advanced) return;
      let payload: unknown = e.data;
      if (typeof payload === "string") {
        try {
          payload = JSON.parse(payload);
        } catch {
          return;
        }
      }
      // Native iframe state events use numeric `info`, not `data`.
      if (hasTrailerEnded(payload as Parameters<typeof hasTrailerEnded>[0])) {
        advanced = true;
        setTrailerVisible(false);
        if (slides.length > 1) setIndex((i) => (i + 1) % slides.length);
        return;
      }
      const msg = payload as {
        event?: string;
        info?: {
          currentTime?: unknown;
          progressState?: { current?: unknown };
          playerState?: unknown;
        };
        data?: number;
      } | null;
      // A playback error (deleted video, geo-block, embed disabled) is final
      // for THAT video. Try the title's next candidate trailer first; only when
      // every candidate has failed do we move on to the next slide.
      if (msg?.event === "onError") {
        if (altIdxRef.current + 1 < keysRef.current.length) {
          trailerProgressRef.current = false;
          setAltIdx(altIdxRef.current + 1);
          setTrailerPlaying(false);
          setIframeLoaded(false);
          return;
        }
        if (!trailerErrorRef.current) {
          trailerErrorRef.current = true;
          if (slides.length > 1) setIndex((i) => (i + 1) % slides.length);
        }
        return;
      }
      if (msg?.event !== "infoDelivery" || !msg.info) return;
      const progress = msg.info.progressState;
      const current = Number(msg.info.currentTime) || Number(progress?.current) || 0;
      if (current > 0.5 || Number(msg.info.playerState) === 1) {
        trailerProgressRef.current = true;
        setTrailerVisible(true);
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [trailerAllowed, trailerPlaying, slides.length, safeIndex, altIdx]);

  const detailQ = useQuery({
    queryKey: ["hero-detail", item?.type, item?.id],
    queryFn: () => api.detail(item!.type as "movie" | "tv", item!.id),
    enabled: !!item && item.type !== "anime",
    staleTime: 1000 * 60 * 60,
  });

  const imagesQ = useQuery({
    queryKey: ["card-art", item?.type, item?.id],
    queryFn: () => api.cardArt(item!.type as "movie" | "tv", item!.id),
    enabled: !!item && item.type !== "anime",
    staleTime: 24 * 60 * 60 * 1000,
  });

  const ratingQ = useQuery({
    queryKey: ["hero-rating", item?.type, item?.id, item?.title],
    queryFn: async () => {
      const it = item;
      if (!it) return "";
      try {
        if (it.type === "anime") {
          const tvId = await api.resolveTmdbTvForAnime(it.title, it.year ?? it.releaseDate ?? null);
          if (!tvId) return "";
          const meta = await api.titleMeta("tv", tvId);
          return meta.certification || "";
        }
        const meta = await api.titleMeta(it.type as "movie" | "tv", it.id);
        return meta.certification || "";
      } catch {
        return "";
      }
    },
    enabled: !!item,
    staleTime: 1000 * 60 * 60,
  });
  const maturityRating = (ratingQ.data || "").trim();
  const ratingScore =
    typeof item?.rating === "number" && Number.isFinite(item.rating)
      ? Math.min(10, Math.max(0, item.rating))
      : null;

  // All candidate trailers for this title — ranked, embeddability-checked and
  // shared with the card hover preview via the same query key.
  const trailerQ = useQuery({
    queryKey: item ? trailerQueryKey(item) : ["trailer-data", "none"],
    queryFn: () => (item ? fetchTrailerData(item) : Promise.resolve(null)),
    enabled: trailerAllowed && !!item && ENABLE_TRAILER && !reduceMotion && !isMobileView,
    staleTime: 1000 * 60 * 60,
    retry: 1,
  });

  const trailerKeys: string[] = (() => {
    if (!ENABLE_TRAILER || reduceMotion) return [];
    const out: string[] = [];
    const push = (k?: string) => {
      if (k && !out.includes(k)) out.push(k);
    };
    push(trailerQ.data?.key);
    (trailerQ.data?.alternates || []).forEach(push);
    push(item?.trailerKey);
    // Last-resort: the detail call's own video list (covers a failed fetcher).
    const vids: { key?: string; site?: string; type?: string; official?: boolean }[] =
      detailQ.data?.videos?.results || [];
    vids.filter((v) => v.site === "YouTube" && v.type === "Trailer").forEach((v) => push(v.key));
    return out;
  })();
  keysRef.current = trailerKeys;
  const trailerKey: string | undefined = trailerKeys[altIdx];

  const tmdbLogoUrl = pickTitleLogoUrl(imagesQ.data?.logos);
  const animeLogoQ = useQuery<AnimeArtwork | null>({
    queryKey: ["anime-title-logo", item?.title, item?.year ?? item?.releaseDate ?? null],
    queryFn: () => api.animeArtwork(item!.title, item?.year ?? item?.releaseDate ?? null),
    enabled: !!item && item.type === "anime" && !!item.title,
    staleTime: 24 * 60 * 60 * 1000,
  });
  const logoUrl = tmdbLogoUrl || animeLogoQ.data?.logo || undefined;

  useEffect(() => {
    setTrailerPlaying(false);
    setTrailerVisible(false);
    setIframeLoaded(false);
    setAltIdx(0);
  }, [safeIndex, item?.id]);

  useEffect(() => {
    if (isMobileViewRef.current || !trailerKey || iframeLoaded) return;
    const t = window.setTimeout(() => setIframeLoaded(true), TRAILER_LOAD_MS);
    return () => window.clearTimeout(t);
  }, [trailerKey, iframeLoaded]);

  useEffect(() => {
    if (isMobileViewRef.current || !iframeLoaded) return;
    const t = window.setTimeout(() => setTrailerPlaying(true), TRAILER_PLAY_MS);
    return () => window.clearTimeout(t);
  }, [iframeLoaded]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (
        !trailerAllowed ||
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement
      )
        return;
      if (e.key.toLowerCase() === "m") {
        e.preventDefault();
        setMuted((m) => !m);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [trailerAllowed]);

  useEffect(() => {
    if (!trailerAllowed || !trailerPlaying || !iframeRef.current) return;
    return registerYouTubeIframe(iframeRef.current, `hero-${safeIndex}-${altIdx}`);
  }, [trailerAllowed, trailerPlaying, safeIndex, altIdx]);

  // Give each mobile slide its full 10 seconds. Mobile has no trailer iframe,
  // so autoplay must not depend on the trailer-visibility permission.
  useEffect(() => {
    if (!isMobileView || slides.length <= 1 || tabHidden || activeTitle) return;
    const timeout = window.setTimeout(() => {
      setIndex((i) => (i + 1) % slides.length);
    }, MOBILE_SLIDE_INTERVAL_MS);
    return () => window.clearTimeout(timeout);
  }, [isMobileView, safeIndex, slides.length, tabHidden, activeTitle]);

  useEffect(() => {
    if (!trailerPlaying || !iframeLoaded) return;
    if (muted) {
      sendYouTubeCommand(iframeRef.current, "mute");
    } else {
      sendYouTubeCommand(iframeRef.current, "unMute");
    }
  }, [muted, trailerPlaying, iframeLoaded, trailerAllowed]);

  // ── Skeleton loader ───────────────────────────────────────
  if (!item) return <HeroSkeleton />;

  const ytSrc = trailerKey ? youtubeNoChromeEmbedUrl(trailerKey) : "";

  const wrapperStyle = {
    "--theme": activeTheme.theme,
    "--theme-dim": activeTheme.dim,
  } as CSSProperties;

  // ── Meta row ──────────────────────────────────────────────
  const metaParts: string[] = [];
  const typeLabel = item.type === "movie" ? "Movie" : item.type === "anime" ? "Anime" : "Show";
  metaParts.push(typeLabel);

  const genre = detailQ.data?.genres?.[0]?.name || item.genres?.[0] || "";
  if (genre) metaParts.push(genre);

  const year = item.year || (item.releaseDate ? new Date(item.releaseDate).getFullYear() : null);
  if (year) metaParts.push(String(year));

  const seasonCount = detailQ.data?.number_of_seasons;
  if (item.type === "movie") {
    const runtime = detailQ.data?.runtime;
    if (runtime) {
      const hrs = Math.floor(runtime / 60);
      const mins = runtime % 60;
      metaParts.push(hrs > 0 ? `${hrs}h ${mins}m` : `${mins}m`);
    }
  } else {
    if (seasonCount) metaParts.push(`${seasonCount} Season${seasonCount !== 1 ? "s" : ""}`);
  }

  const mobileMetaParts: { key: string; content: ReactNode }[] = [];
  if (ratingScore !== null) {
    mobileMetaParts.push({
      key: "rating",
      content: (
        <span className="font-bold" aria-label={`Rating ${ratingScore.toFixed(1)} out of 10`}>
          {ratingScore.toFixed(1)}
        </span>
      ),
    });
  }
  if (year) mobileMetaParts.push({ key: "year", content: <span>{year}</span> });
  if (item.type === "movie" && detailQ.data?.runtime) {
    const runtime = detailQ.data.runtime;
    mobileMetaParts.push({
      key: "runtime",
      content: (
        <span>
          {runtime >= 60 ? `${Math.floor(runtime / 60)}h ${runtime % 60}m` : `${runtime}m`}
        </span>
      ),
    });
  } else if (seasonCount) {
    mobileMetaParts.push({
      key: "seasons",
      content: (
        <span>
          {seasonCount} {seasonCount === 1 ? "season" : "seasons"}
        </span>
      ),
    });
  }
  if (maturityRating) {
    mobileMetaParts.push({
      key: "certification",
      content: <span className="font-bold">{maturityRating}</span>,
    });
  }

  return (
    <div
      className="ww-hero-wrap relative isolate w-full select-none pb-8 pt-0 sm:pb-12 sm:pt-[76px]"
      style={wrapperStyle}
    >
      {/* Ambient: one flat colour. No gradient, no fade, no light/dark shift. */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{ zIndex: -1, background: "var(--theme)" }}
      />

      {/* Hero card — taller on mobile.
          Mobile: no shadow + theme-coloured base so it melts into the page.
          Desktop (sm+): keeps its rounded corners, dark base and shadow. */}
      <div
        ref={heroCardRef}
        className="ww-hero-surface relative mx-0 flex h-[100dvh] flex-col overflow-hidden rounded-none bg-[var(--theme)] sm:mx-[4%] sm:block sm:h-[82vh] sm:min-h-[640px] sm:rounded-[18px] sm:bg-[#0A1A12] sm:shadow-[0_14px_48px_rgba(0,0,0,0.28)] md:h-[clamp(640px,84vh,900px)]"
        onPointerDown={onPointerDown}
        onPointerUp={onPointerUp}
        onPointerEnter={onPointerEnter}
        onPointerLeave={onPointerLeave}
        onPointerCancel={() => {
          pointerStartX.current = null;
        }}
        onWheel={onWheel}
        style={{
          contain: isMobileView ? "layout" : "layout paint",
          touchAction: "pan-y",
        }}
      >
        {/* Artwork area: fills the space above the details on mobile and the
            whole card on desktop. */}
        <div className="absolute inset-0">
          {/* Backdrop crossfade */}
          {slots.map((src, i) =>
            src ? (
              <img
                key={i}
                src={src}
                srcSet={getResponsiveTmdbSrcSet(src) || undefined}
                sizes="92vw"
                alt={i === activeSlot ? item.title : ""}
                aria-hidden={i !== activeSlot}
                loading="eager"
                decoding="async"
                fetchPriority={i === activeSlot ? "high" : "auto"}
                draggable={false}
                onLoad={() => {
                  const pending = pendingSlotRef.current;
                  if (pending?.slot === i && pending.src === src) {
                    pendingSlotRef.current = null;
                    activeSlotRef.current = pending.slot;
                    setActiveSlot(pending.slot);
                  }
                }}
                className="ww-hero-fade absolute inset-0 h-full w-full object-cover"
                style={{
                  zIndex: 0,
                  objectPosition: isMobileView ? "center top" : "center",
                  opacity:
                    i === activeSlot ? (trailerVisible && trailerKey && !isMobileView ? 0 : 1) : 0,
                  transition: "opacity 1200ms ease",
                }}
              />
            ) : null,
          )}

          {/* Trailer - completely disabled on mobile */}
          {trailerAllowed && !isMobileView && trailerKey && iframeLoaded && (
            <div
              className="ww-hero-fade absolute inset-0 pointer-events-none"
              style={{
                zIndex: 1,
                overflow: "hidden",
                opacity: trailerVisible ? 1 : 0,
                transition: "opacity 1000ms ease",
              }}
            >
              <iframe
                key={`${safeIndex}-${altIdx}-${trailerKey}`}
                ref={iframeRef}
                src={ytSrc}
                referrerPolicy="strict-origin-when-cross-origin"
                allow="autoplay; encrypted-media"
                title="Trailer"
                className="absolute top-1/2 left-1/2 pointer-events-none"
                style={{
                  width: "100vw",
                  height: "56.25vw",
                  minHeight: "100vh",
                  minWidth: "177.78vh",
                  transform: "translate(-50%, -50%) scale(1.18)",
                  border: 0,
                }}
              />
            </div>
          )}

          {/* Scrims - only show when trailer is not playing */}
          <div
            className="pointer-events-none absolute inset-0 hidden sm:block"
            style={{
              zIndex: 2,
              opacity: trailerVisible && trailerKey && !isMobileView ? 0 : 1,
              transition: "opacity 1000ms ease",
              background: "linear-gradient(to right, rgba(13,13,13,0.85) 0%, transparent 62%)",
            }}
            aria-hidden="true"
          />
          <div
            className="absolute inset-x-0 bottom-0 hidden h-[65%] pointer-events-none sm:block"
            style={{
              zIndex: 2,
              opacity: trailerVisible && trailerKey && !isMobileView ? 0 : 1,
              transition: "opacity 1000ms ease",
              background:
                "linear-gradient(to top, rgba(13,13,13,0.72) 0%, rgba(13,13,13,0.26) 50%, transparent 100%)",
            }}
          />

          {/* Mobile bottom blend: tall, eased fade into the flat theme colour so
            there is no visible seam where the card meets the page. */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 bottom-0 h-72 sm:hidden"
            style={{
              zIndex: 3,
              background: `linear-gradient(to bottom,
              transparent 0%,
              color-mix(in srgb, var(--theme) 4%, transparent) 12%,
              color-mix(in srgb, var(--theme) 12%, transparent) 24%,
              color-mix(in srgb, var(--theme) 26%, transparent) 36%,
              color-mix(in srgb, var(--theme) 44%, transparent) 48%,
              color-mix(in srgb, var(--theme) 64%, transparent) 60%,
              color-mix(in srgb, var(--theme) 82%, transparent) 74%,
              color-mix(in srgb, var(--theme) 94%, transparent) 88%,
              var(--theme) 100%)`,
            }}
          />
        </div>

        {/* ── Content, bottom-left ── */}
        <div
          className="ww-hero-content relative mt-auto flex shrink-0 flex-col items-center justify-end px-[18px] pb-[calc(var(--safe-bottom,0px)+14px)] pt-3 text-center sm:absolute sm:inset-x-auto sm:bottom-10 sm:left-10 sm:items-start sm:p-0 sm:text-left"
          style={{ zIndex: 4, maxWidth: 560 }}
        >
          {/* Title logo shows on every screen size. */}
          {logoUrl ? (
            <img
              src={logoUrl}
              srcSet={getResponsiveTmdbSrcSet(logoUrl) || undefined}
              sizes="min(82vw, 560px)"
              alt={item.title}
              loading="eager"
              decoding="async"
              className="mb-3 h-auto max-h-[94px] w-[82vw] object-contain object-center drop-shadow-[0_4px_4px_rgba(0,0,0,0.4)] sm:mb-3 sm:max-h-[132px] sm:w-auto sm:object-left-bottom"
              style={{ maxWidth: "100%" }}
            />
          ) : (
            <h1
              className="mb-3 w-[82vw] line-clamp-2 text-center leading-[1.02] tracking-tight text-white drop-shadow-[0_4px_12px_rgba(0,0,0,0.9)] sm:mb-2.5 sm:w-auto sm:text-left"
              style={{
                fontFamily: NF_HERO_FONT,
                fontWeight: 700,
                fontSize: "clamp(1.75rem, 9vw, 3rem)",
              }}
            >
              {item.type === "anime" ? formatAnimeHeroFallbackTitle(item.title) : item.title}
            </h1>
          )}

          {/* Meta row */}
          <div
            className="mb-3 flex max-w-full flex-wrap items-center justify-center gap-2.5 text-[17px] text-white sm:hidden"
            style={{ fontFamily: NF_HERO_FONT }}
          >
            {mobileMetaParts.map((part, index) => (
              <span key={part.key} className="flex items-center gap-2">
                {index > 0 && (
                  <span aria-hidden="true" className="text-[11px] text-white/55">
                    •
                  </span>
                )}
                {part.content}
              </span>
            ))}
          </div>
          {metaParts.length > 0 && (
            <div
              className="mb-2 hidden flex-wrap items-center gap-x-2 gap-y-1 text-white/80 sm:flex"
              style={{
                fontFamily: NF_HERO_FONT,
                fontSize: "clamp(14px, 1.4vw, 18px)",
                fontWeight: 600,
                letterSpacing: "0.01em",
              }}
            >
              {metaParts.map((part, i) => (
                <span key={i} className="flex items-center gap-2">
                  {i > 0 && (
                    <span className="text-white/40 text-[0.6em] select-none" aria-hidden="true">
                      •
                    </span>
                  )}
                  <span>{part}</span>
                </span>
              ))}
            </div>
          )}

          {/* Overview */}
          <p
            className="mb-4 max-w-full overflow-hidden text-[15px] font-semibold text-[#f2f2f2] drop-shadow-[0_2px_4px_rgba(0,0,0,0.8)] sm:text-left"
            style={{
              display: "-webkit-box",
              WebkitLineClamp: isMobileView ? 2 : 3,
              WebkitBoxOrient: "vertical",
              fontFamily: NF_HERO_FONT,
              fontSize: "clamp(17px, 1.8vw, 20px)",
              fontWeight: 600,
              lineHeight: 1.35,
              letterSpacing: "0.01em",
            }}
          >
            {item.overview}
          </p>

          <HeroActions
            item={item}
            trailerPlaying={trailerPlaying}
            muted={muted}
            onToggleMute={() => setMuted((m) => !m)}
            showMobileMute={Boolean(trailerKey && trailerPlaying)}
          />

          {/* Slide indicators */}
          {slides.length > 1 && (
            <div
              className="-mt-2 flex items-center justify-center gap-2 self-center sm:mt-3 sm:justify-start sm:self-start sm:gap-1.5"
              role="tablist"
              aria-label="Featured titles"
            >
              {slides.map((s, i) => (
                <button
                  key={themeKey(s)}
                  type="button"
                  role="tab"
                  aria-selected={i === safeIndex}
                  aria-label={`Show ${s.title}`}
                  onClick={() => goToSlide(i)}
                  className="grid h-12 w-11 place-items-center rounded-full outline-none focus-visible:ring-2 focus-visible:ring-white/70 sm:h-auto sm:w-auto sm:py-1.5"
                >
                  <span
                    className={`block h-1 rounded-full transition-all duration-500 sm:h-[3px] ${
                      i === safeIndex ? "w-8 sm:w-10" : "w-7 sm:w-8"
                    }`}
                    style={{
                      background: i === safeIndex ? "#ffffff" : "rgba(255,255,255,0.55)",
                    }}
                  />
                </button>
              ))}
            </div>
          )}
        </div>

        {/* ── Bottom-right: mute control (desktop only) ── */}
        <div
          className={`absolute right-0 bottom-6 sm:bottom-10 hidden sm:flex items-center gap-[19px] ${
            !maturityRating ? "pr-6 sm:pr-10" : ""
          }`}
          style={{ zIndex: 20 }}
        >
          <div className="h-10 w-10 shrink-0 mr-4">
            {trailerKey && trailerPlaying && (
              <button
                type="button"
                onClick={() => setMuted((m) => !m)}
                aria-label={muted ? "Unmute video" : "Mute video"}
                className="flex shrink-0 items-center justify-center h-10 w-10 rounded-full border border-white/60 text-white/80 hover:text-white hover:border-white bg-black/20 transition-all duration-200 hover:scale-105 active:scale-95"
              >
                {muted ? (
                  <VolumeX className="w-5 h-5 stroke-[2.5]" />
                ) : (
                  <Volume2 className="w-5 h-5 stroke-[2.5]" />
                )}
              </button>
            )}
          </div>
        </div>
      </div>

      <style>{`
        @media (prefers-reduced-motion: reduce) {
          .ww-hero-wrap { transition: none; }
          .ww-hero-fade { transition: none !important; }
        }
      `}</style>
    </div>
  );
}
