// =============================================================
// TitleModal.tsx — Netflix-style detail modal overlay
// Pops out of a card with scale animation. One continuous scroll, no tabs:
//   hero → info (match / year / runtime / overview · cast / genres)
//   → Episodes (inline, season picker) → Trailers & More
//   → More Like This → About
// =============================================================

import { useEffect, useLayoutEffect, useState, useCallback, useMemo, useRef, memo } from "react";
import { useNavigate } from "@tanstack/react-router";
import { createPortal } from "react-dom";
import {
  X,
  Play,
  Plus,
  Check,
  Star,
  ThumbsUp,
  ThumbsDown,
  Flame,
  Angry,
  RotateCcw,
  Download,
  EyeOff,
  CalendarClock,
  CheckCircle2,
  Circle,
  ChevronDown,
  ChevronUp,
  ListPlus,
} from "lucide-react";
import {
  api,
  mapTmdb,
  img,
  PROVIDERS,
  ANIME_PROVIDERS,
  POSTER_OVERRIDES,
  type AnimeArtwork,
  type MediaItem,
  type MediaType,
  type ProviderId,
} from "@/lib/api";
import { DownloadModal } from "@/components/DownloadModal";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { fetchTrailerData, trailerQueryKey, type TrailerData } from "@/lib/trailer";
import { EpisodeRowSkeleton } from "@/components/Skeletons";
import { PlayerOverlay } from "@/components/PlayerOverlay";
import { health } from "@/lib/healthCache";
import { withStartTime, providerSupportsSeek } from "@/lib/api";
import { useQuery, prefetchQuery } from "@/lib/dataFetch";
import { storage, formatTimestamp } from "@/lib/storage";
import {
  setInWatchlist,
  setWatchStatus,
  useReactionState,
  useTitleState,
  isOnMyList,
} from "@/lib/titleState";
import { shouldMarkWatchedOnFinish } from "@/lib/playbackStatus";
import { getMatchPercentile } from "@/lib/recommendationEngine";
import { notify } from "@/lib/notify";
import { useFinishPlannerActive, useSpoilerShieldActive } from "@/lib/experimentalFeatures";
import { isEpisodeSpoilerHidden, revealEpisode } from "@/lib/spoilerShield";
import { requestFinishPlanner } from "@/lib/finishPlannerEvents";
import { latestProgressForTitle } from "@/lib/progress";
import { useTitleModalActions, useTitleModalState } from "@/lib/titleModalContext";
import {
  ambientVars,
  useAmbientTheme,
  useAnimatedTheme,
  type AmbientTheme,
} from "@/lib/ambientTheme";
import { WatchStatusSelector } from "@/components/WatchStatusSelector";
import { Row } from "@/components/Row";
import { useTrailerPlayback } from "@/lib/useTrailerPlayback";
import { usePlayerPreferences } from "@/lib/playerPreferences";
import { CollectionPicker } from "@/components/CollectionPicker";
import { quietYouTubeHandlers } from "@/lib/trailerPlayback";

type TmdbEpisode = {
  episode_number: number;
  name?: string;
  overview?: string;
  vote_average?: number;
  still_path?: string | null;
  air_date?: string | null;
};
type TmdbSeason = { episodes?: TmdbEpisode[] };

function formatRuntime(minutes?: number): string | null {
  if (!minutes || minutes <= 0) return null;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h > 0 && m > 0) return `${h}h ${m}m`;
  if (h > 0) return `${h}h`;
  return `${m}m`;
}

// True below the `md` breakpoint (768px). Used for the mobile-only hero mask.
function useIsMobileView(): boolean {
  const [mobile, setMobile] = useState(
    () => typeof window !== "undefined" && window.matchMedia("(max-width: 767px)").matches,
  );
  useEffect(() => {
    const mq = window.matchMedia("(max-width: 767px)");
    const onChange = () => setMobile(mq.matches);
    onChange();
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);
  return mobile;
}

// =============================================================
// SeasonSelector — season picker styled like WatchStatusSelector: a pill
// trigger plus a dark portalled menu. The native <select> popup can't be
// styled (it rendered as a light OS menu) and looked out of place next to
// the status dropdown. Menu is portalled for the same reason: the modal's
// overflow would clip it.
// =============================================================
const SEASON_MENU_WIDTH = 176; // px, matches w-44

function SeasonSelector({
  seasons,
  season,
  onChange,
  theme,
}: {
  seasons: any[];
  season: number;
  onChange: (n: number) => void;
  theme: AmbientTheme;
}) {
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState({ top: 0, bottom: 0, left: 0, up: false });
  const btnRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const updatePosition = () => {
    const r = btnRef.current?.getBoundingClientRect();
    if (!r) return;
    // Season lists can be 20+ long; open upward when there's no room below.
    const MENU_ESTIMATE = 340;
    const up = window.innerHeight - r.bottom < MENU_ESTIMATE && r.top > MENU_ESTIMATE;
    setCoords({
      top: r.bottom + 6,
      bottom: window.innerHeight - r.top + 6,
      left: r.right - SEASON_MENU_WIDTH,
      up,
    });
  };

  useLayoutEffect(() => {
    if (!open) return;
    updatePosition();
    window.addEventListener("scroll", updatePosition, true);
    window.addEventListener("resize", updatePosition);
    return () => {
      window.removeEventListener("scroll", updatePosition, true);
      window.removeEventListener("resize", updatePosition);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (
        !btnRef.current?.contains(e.target as Node) &&
        !menuRef.current?.contains(e.target as Node)
      )
        setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [open]);

  // Keep the current season visible when a long list opens.
  useEffect(() => {
    if (!open) return;
    listRef.current
      ?.querySelector<HTMLElement>('[aria-checked="true"]')
      ?.scrollIntoView({ block: "nearest" });
  }, [open]);

  return (
    <div className="relative inline-block">
      <button
        ref={btnRef}
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="Season"
        style={{
          background: "color-mix(in srgb, var(--theme) 38%, #262626)",
        }}
        className="inline-flex min-h-11 items-center gap-2 rounded-xl border-0 py-2 pl-4 pr-10 text-base font-semibold text-white shadow-md outline-none transition hover:brightness-125 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-white"
      >
        Season {season}
      </button>
      <ChevronDown
        size={18}
        strokeWidth={2.5}
        className={`pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-white/70 transition-all duration-150 ${open ? "rotate-180 text-white" : ""}`}
      />

      {open &&
        createPortal(
          <div
            ref={menuRef}
            role="menu"
            style={{
              position: "fixed",
              ...(coords.up ? { bottom: coords.bottom } : { top: coords.top }),
              left: coords.left,
              width: SEASON_MENU_WIDTH,
              ...ambientVars(theme),
              background: "color-mix(in srgb, var(--theme) 62%, #1b1b1b)",
            }}
            className="z-[300] rounded-lg border-0 py-1 shadow-2xl shadow-black/60 backdrop-blur-md"
          >
            <div ref={listRef} className="max-h-[320px] overflow-y-auto overscroll-contain">
              {seasons.map((s: any) => (
                <button
                  key={s.season_number}
                  role="menuitemradio"
                  aria-checked={season === s.season_number}
                  style={
                    season === s.season_number
                      ? {
                          background:
                            "color-mix(in srgb, var(--theme) 48%, rgb(255 255 255 / 14%))",
                        }
                      : undefined
                  }
                  onClick={() => {
                    onChange(Number(s.season_number));
                    setOpen(false);
                  }}
                  className="inline-flex min-h-11 w-full items-center gap-2 whitespace-nowrap rounded-md px-4 py-2 text-left text-base text-white transition hover:bg-white/10 focus-visible:bg-white/10 focus-visible:outline-none"
                >
                  <span className="flex-1">Season {s.season_number}</span>
                  {season === s.season_number && <Check size={14} />}
                </button>
              ))}
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}

// The MAL side source must never hold anything up: after `ms`, or on
// any error, resolve with the fallback instead of waiting. Logs how long each
// call took so slow sources show up in the console as [TitleModal] lines.
function withTimeout<T>(promise: Promise<T>, ms: number, fallback: T, label: string): Promise<T> {
  const started = performance.now();
  return new Promise<T>((resolve) => {
    const timer = setTimeout(() => {
      console.warn(`[TitleModal] ${label} gave up after ${ms}ms`);
      resolve(fallback);
    }, ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        console.info(`[TitleModal] ${label} ${Math.round(performance.now() - started)}ms`);
        resolve(value);
      },
      (err) => {
        clearTimeout(timer);
        console.warn(`[TitleModal] ${label} failed`, err);
        resolve(fallback);
      },
    );
  });
}

// Main requests get a hard deadline too, so a stuck request turns into an
// error state (with a retry) instead of a skeleton that never goes away.
function withDeadline<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  const started = performance.now();
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      console.warn(`[TitleModal] ${label} timed out after ${ms}ms`);
      reject(new Error(`${label} timed out`));
    }, ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        console.info(`[TitleModal] ${label} ${Math.round(performance.now() - started)}ms`);
        resolve(value);
      },
      (err) => {
        clearTimeout(timer);
        console.warn(
          `[TitleModal] ${label} failed after ${Math.round(performance.now() - started)}ms`,
          err,
        );
        reject(err);
      },
    );
  });
}

const FALLBACK_TIMEOUT_MS = 6000;
const DETAIL_DEADLINE_MS = 20000;
const EPISODE_DEADLINE_MS = 12000;
const TMDB_ANIME_DEADLINE_MS = 20000;

// If a side source (Jikan / MAL) is unreachable from the user's network,
// remember that for 10 minutes instead of waiting on it every time.
const SOURCE_COOLDOWN_MS = 10 * 60 * 1000;
const blockedUntil: Record<string, number> = {};

// Matches AniList's episode list to episode numbers by the number written in
// each title, never by position, and drops any title or thumbnail shared by
// several episodes (that is show-level art, not the episode's own).
function buildEpisodeMap(
  list: { title?: string; thumbnail?: string }[],
): Map<number, { title: string; thumbnail: string }> {
  const raw = new Map<number, { title: string; thumbnail: string }>();
  for (const e of list) {
    const text = String(e?.title || "").trim();
    const m =
      /\bep(?:isode)?\.?\s*0*(\d+)\b/i.exec(text) || /^\s*0*(\d+)\s*[-\u2013\u2014:.)]/.exec(text);
    const n = m ? parseInt(m[1], 10) : 0;
    if (n > 0 && !raw.has(n)) {
      raw.set(n, {
        title: text
          .replace(/^\s*(?:ep(?:isode)?\.?\s*)?0*\d+\s*[-\u2013\u2014:.)]?\s*/i, "")
          .trim(),
        thumbnail: String(e?.thumbnail || ""),
      });
    }
  }
  const thumbCount = new Map<string, number>();
  const titleCount = new Map<string, number>();
  raw.forEach((v) => {
    if (v.thumbnail) thumbCount.set(v.thumbnail, (thumbCount.get(v.thumbnail) || 0) + 1);
    if (v.title) titleCount.set(v.title, (titleCount.get(v.title) || 0) + 1);
  });
  raw.forEach((v) => {
    if ((thumbCount.get(v.thumbnail) || 0) > 1) v.thumbnail = "";
    if ((titleCount.get(v.title) || 0) > 1) v.title = "";
  });
  return raw;
}

type AniListEpisodes = {
  episodes: number | null;
  nextEp: number | null;
  streaming: { title: string; thumbnail: string }[];
  titles: string[];
  startYear: number | null;
};

// Asks AniList straight for the episode count, the next airing episode, the
// titles / start year (used to find the right TMDB season) and the episode list.
async function fetchAniListEpisodes(id: number): Promise<AniListEpisodes | null> {
  const query = `
    query ($id: Int) {
      Media(id: $id, type: ANIME) {
        episodes
        title { romaji english }
        startDate { year }
        nextAiringEpisode { episode }
        streamingEpisodes { title thumbnail }
      }
    }
  `;
  const res = await fetch("https://graphql.anilist.co", {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({ query, variables: { id } }),
  });
  const json = await res.json();
  const media = json?.data?.Media;
  if (!media) return null;
  return {
    episodes: typeof media.episodes === "number" ? media.episodes : null,
    nextEp:
      typeof media.nextAiringEpisode?.episode === "number" ? media.nextAiringEpisode.episode : null,
    streaming: Array.isArray(media.streamingEpisodes)
      ? media.streamingEpisodes.map((e: any) => ({
          title: String(e?.title || ""),
          thumbnail: String(e?.thumbnail || ""),
        }))
      : [],
    titles: [media.title?.english, media.title?.romaji].filter(
      (t: any): t is string => typeof t === "string" && t.trim().length > 0,
    ),
    startYear: typeof media.startDate?.year === "number" ? media.startDate.year : null,
  };
}

type TmdbAnimeEpisode = { name: string; overview: string; still: string };
type TmdbAnimeSeason = { tmdbId: number; season: number; episodes: Map<number, TmdbAnimeEpisode> };

async function tmdbSearchTv(query: string): Promise<any[]> {
  try {
    const res = await fetch(
      `/api/public/tmdb/search/tv?query=${encodeURIComponent(query)}&include_adult=false`,
    );
    if (!res.ok) return [];
    const json = await res.json();
    return Array.isArray(json?.results) ? json.results : [];
  } catch {
    return [];
  }
}

function seasonYearOk(airDate: string | undefined, startYear: number | null): boolean {
  if (!startYear || !airDate) return true;
  const year = parseInt(airDate.slice(0, 4), 10);
  return Number.isNaN(year) || Math.abs(year - startYear) <= 1;
}

// AniList's streaming feed often belongs to another season of the same
// franchise (every JoJo season showed season 1's posters and titles). TMDB
// has real per-season episode names, stills and synopsis, and it already
// works through this app's own server. The AniList entry is matched to a TMDB
// season by title, then by episode count and start year, and a season that
// does not match both is never used.
async function resolveTmdbAnimeSeason(opts: {
  titles: string[];
  startYear: number | null;
  counts: number[];
}): Promise<TmdbAnimeSeason | null> {
  const counts = opts.counts.filter((c) => c > 0);
  if (counts.length === 0) return null;

  const queries: string[] = [];
  for (const title of opts.titles) {
    for (const q of [title, title.split(/:\s+|\s+[\u2013-]\s+/)[0]]) {
      const trimmed = q.trim();
      if (trimmed.length > 2 && !queries.includes(trimmed)) queries.push(trimmed);
    }
  }

  const tried = new Set<number>();
  for (const q of queries.slice(0, 4)) {
    const results = (await tmdbSearchTv(q)).slice(0, 4);
    for (const r of results) {
      if (!r?.id || tried.has(r.id)) continue;
      tried.add(r.id);
      let detail: any;
      try {
        detail = await api.detail("tv", r.id);
      } catch {
        continue;
      }
      const seasons: any[] = (detail?.seasons || []).filter((s: any) => s.season_number > 0);
      const matches = seasons
        .filter((s) => counts.includes(s.episode_count) && seasonYearOk(s.air_date, opts.startYear))
        .sort((a, b) => {
          const ya = parseInt(String(a.air_date || "").slice(0, 4), 10) || 0;
          const yb = parseInt(String(b.air_date || "").slice(0, 4), 10) || 0;
          const target = opts.startYear || 0;
          return Math.abs(ya - target) - Math.abs(yb - target);
        });
      if (matches.length === 0) continue;

      const chosen = matches[0];
      let seasonData: any;
      try {
        seasonData = await api.tvSeason(r.id, chosen.season_number);
      } catch {
        continue;
      }
      const episodes = new Map<number, TmdbAnimeEpisode>();
      for (const ep of seasonData?.episodes || []) {
        const n = Number(ep?.episode_number);
        if (!(n > 0)) continue;
        const rawName = String(ep?.name || "").trim();
        episodes.set(n, {
          name: /^episode\s*\d+$/i.test(rawName) ? "" : rawName,
          overview: String(ep?.overview || "").trim(),
          still: ep?.still_path ? String(img(ep.still_path, "w300") || "") : "",
        });
      }
      if (episodes.size > 0) {
        console.info("[TitleModal] anime matched to TMDB", {
          tmdbId: r.id,
          show: r.name,
          season: chosen.season_number,
        });
        return { tmdbId: r.id, season: chosen.season_number, episodes };
      }
    }
  }
  console.warn("[TitleModal] no TMDB season matched this anime", opts);
  return null;
}

type JikanResult = { data: any } | "missing" | "unreachable";

// MAL (Jikan) JSON, all inside this file. api.jikan.moe is tried directly and,
// at the same time, through two free public relay sites, so a connection that
// blocks MAL can still get the data. The first good answer wins, and the route
// that worked is tried first next time.
const JIKAN_ROUTES: { name: string; build: (url: string) => string }[] = [
  { name: "direct", build: (url) => url },
  {
    name: "allorigins",
    build: (url) => `https://api.allorigins.win/raw?url=${encodeURIComponent(url)}`,
  },
  { name: "corsproxy", build: (url) => `https://corsproxy.io/?url=${encodeURIComponent(url)}` },
];
let jikanPreferred: string | null = null;

async function jikanViaRoute(
  route: { name: string; build: (url: string) => string },
  target: string,
  signal: AbortSignal,
): Promise<JikanResult> {
  const res = await fetch(route.build(target), { signal });
  if (res.status === 404 && route.name === "direct") return "missing";
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const json = await res.json();
  if (json && typeof json === "object" && "data" in json) return { data: json };
  if (json?.status === 404) return "missing";
  throw new Error("unexpected response");
}

async function jikanRace(
  routes: { name: string; build: (url: string) => string }[],
  target: string,
): Promise<{ result: JikanResult; name: string }> {
  const controllers = routes.map(() => new AbortController());
  try {
    return await new Promise((resolve, reject) => {
      let failed = 0;
      routes.forEach((route, i) => {
        jikanViaRoute(route, target, controllers[i].signal).then(
          (result) => resolve({ result, name: route.name }),
          () => {
            failed += 1;
            if (failed === routes.length) reject(new Error("all routes failed"));
          },
        );
      });
    });
  } finally {
    controllers.forEach((c) => c.abort());
  }
}

async function jikanJson(path: string): Promise<JikanResult> {
  const target = `https://api.jikan.moe/v4${path}`;
  const preferred = JIKAN_ROUTES.find((r) => r.name === jikanPreferred);
  try {
    if (preferred) {
      try {
        return (await jikanRace([preferred], target)).result;
      } catch {
        jikanPreferred = null;
      }
    }
    const out = await jikanRace(JIKAN_ROUTES, target);
    jikanPreferred = out.name;
    return out.result;
  } catch {
    return "unreachable";
  }
}

type MalExtra = { synopsis?: string; thumbnail?: string };
const malExtraCache = new Map<string, MalExtra>();
const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

// MAL fills in what AniList does not have: episode synopsis (always) and
// episode thumbnails (only for the episodes AniList has no thumbnail for).
// Results land in malExtraCache one by one, so the list fills in as they arrive.
async function loadMalExtras(
  malId: number,
  episodes: number[],
  wantThumbs: boolean,
  isCancelled: () => boolean,
  onUpdate: () => void,
): Promise<void> {
  if (Date.now() < (blockedUntil.mal || 0)) return;
  const block = () => {
    blockedUntil.mal = Date.now() + SOURCE_COOLDOWN_MS;
  };

  if (wantThumbs && !episodes.every((n) => malExtraCache.get(`${malId}:${n}`)?.thumbnail)) {
    const res = await withTimeout<JikanResult>(
      jikanJson(`/anime/${malId}/videos/episodes`),
      FALLBACK_TIMEOUT_MS,
      "unreachable",
      "mal thumbnails",
    );
    if (res === "unreachable") {
      block();
      return;
    }
    if (typeof res === "object") {
      const list: any[] = Array.isArray(res.data?.data) ? res.data.data : [];
      for (const v of list) {
        const num =
          parseInt(String(v?.episode ?? "").replace(/\D+/g, ""), 10) || Number(v?.mal_id) || 0;
        const url: string | undefined = v?.images?.jpg?.image_url;
        if (num > 0 && url) {
          const key = `${malId}:${num}`;
          malExtraCache.set(key, { ...malExtraCache.get(key), thumbnail: url });
        }
      }
      onUpdate();
    }
  }

  for (const n of episodes) {
    if (isCancelled()) return;
    const key = `${malId}:${n}`;
    if (malExtraCache.get(key)?.synopsis !== undefined) continue;
    const res = await withTimeout<JikanResult>(
      jikanJson(`/anime/${malId}/episodes/${n}`),
      FALLBACK_TIMEOUT_MS,
      "unreachable",
      `mal episode ${n}`,
    );
    if (res === "unreachable") {
      block();
      return;
    }
    const synopsis = typeof res === "object" ? res.data?.data?.synopsis : "";
    malExtraCache.set(key, { ...malExtraCache.get(key), synopsis: synopsis || "" });
    onUpdate();
    await wait(400);
  }
}

async function sideSource<T>(name: string, run: () => Promise<T>, empty: T): Promise<T> {
  if (Date.now() < (blockedUntil[name] || 0)) return empty;
  const result = await withTimeout<T | null>(run(), FALLBACK_TIMEOUT_MS, null, name);
  if (result === null) {
    blockedUntil[name] = Date.now() + SOURCE_COOLDOWN_MS;
    return empty;
  }
  return result;
}

function episodeFromTitleUrl(type: string, id: number): { season: number; episode: number } | null {
  if (typeof window === "undefined" || window.location.pathname !== `/title/${type}/${id}`)
    return null;
  const params = new URLSearchParams(window.location.search);
  const season = Number(params.get("season"));
  const episode = Number(params.get("episode"));
  return Number.isInteger(season) && season > 0 && Number.isInteger(episode) && episode > 0
    ? { season, episode }
    : null;
}

// How many TV episodes show before the "show more" chevron (Netflix shows 10).
const TV_EPISODES_COLLAPSED = 10;

function TitleInfoSkeleton() {
  return (
    <section
      aria-busy="true"
      aria-label="Loading title details"
      className="relative isolate grid grid-cols-1 gap-x-10 gap-y-4 px-4 pb-6 pt-4 text-sm md:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] md:px-12"
    >
      {/* Desktop only: on mobile one continuous ambient layer covers the whole card. */}
      <div
        className="pointer-events-none absolute inset-0 -z-10 hidden md:block"
        aria-hidden="true"
        style={{
          background:
            "linear-gradient(to bottom, color-mix(in srgb, var(--theme) 50%, transparent) 0%, color-mix(in srgb, var(--theme-dim) 40%, transparent) 55%, transparent 100%)",
        }}
      />
      <div className="animate-pulse space-y-3">
        <div className="flex h-6 flex-wrap items-center gap-3">
          <div className="h-4 w-12 rounded bg-white/15" />
          <div className="h-4 w-10 rounded bg-white/10" />
          <div className="h-4 w-12 rounded bg-white/10" />
          <div className="h-4 w-16 rounded bg-white/10" />
        </div>
        <div className="space-y-2 pt-1">
          <div className="h-4 w-full max-w-2xl rounded bg-white/[0.09]" />
          <div className="h-4 w-[94%] max-w-2xl rounded bg-white/[0.09]" />
          <div className="h-4 w-[86%] max-w-xl rounded bg-white/[0.08]" />
          <div className="h-4 w-[62%] max-w-lg rounded bg-white/[0.07]" />
        </div>
      </div>
      <div className="animate-pulse space-y-3 md:pt-1">
        <div className="h-4 w-4/5 rounded bg-white/[0.09]" />
        <div className="h-4 w-3/5 rounded bg-white/[0.08]" />
      </div>
      <div className="animate-pulse px-4 pt-2 md:col-span-2 md:px-0">
        <div className="mb-3 h-5 w-36 rounded bg-white/10" />
        <div className="flex gap-2 overflow-hidden">
          {Array.from({ length: 4 }).map((_, index) => (
            <div
              key={index}
              className="aspect-video w-[220px] shrink-0 rounded-[4px] bg-white/[0.06] md:w-[280px]"
            />
          ))}
        </div>
      </div>
      <div className="mt-2 rounded-xl border border-white/10 bg-white/[0.035] p-5 md:col-span-2 md:p-7">
        <div className="flex items-center gap-3">
          <span className="h-3 w-3 animate-ping rounded-full bg-[#E50914]" />
          <div className="h-4 w-48 animate-pulse rounded bg-white/10" />
        </div>
        <div className="mt-5 h-20 animate-pulse rounded-lg bg-gradient-to-r from-[#e50914]/20 via-violet-500/10 to-transparent" />
      </div>
    </section>
  );
}

// Episode thumbnail with graceful fallbacks: the episode's own still, then the
// show artwork (dimmed, with the episode label on top), then a plain "E1" tile.
// Anime often has no episode art, and some stills 404, which used to leave
// black boxes in the list.
function EpisodeThumb({
  src,
  fallback,
  label,
  alt,
}: {
  src?: string;
  fallback?: string;
  label: string;
  alt: string;
}) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [src]);
  const own = !failed && src ? src : "";
  const shown = own || fallback || "";
  if (!shown) {
    return (
      <div className="grid h-full w-full place-items-center bg-white/[0.06] text-lg font-black text-white/50">
        {label}
      </div>
    );
  }
  return (
    <>
      <img
        src={shown}
        alt={alt}
        loading="lazy"
        decoding="async"
        onError={() => {
          if (shown === src) setFailed(true);
        }}
        className={`h-full w-full object-cover ${own ? "" : "opacity-50"}`}
      />
      {!own && (
        <span className="absolute inset-0 grid place-items-center text-lg font-black text-white/80">
          {label}
        </span>
      )}
    </>
  );
}

// Loading placeholder for the episode list. On mobile it mirrors the real row
// (small thumbnail | title lines | two round buttons, then a description), so
// nothing jumps when the episodes arrive. From md up it keeps the original
// EpisodeRowSkeleton, so desktop is unchanged.
function EpisodeListSkeleton({ count = 5 }: { count?: number }) {
  return (
    <>
      <div
        className="border-t border-white/10 md:hidden"
        aria-busy="true"
        aria-label="Loading episodes"
      >
        {Array.from({ length: count }).map((_, i) => (
          <div
            key={i}
            className="grid animate-pulse grid-cols-[132px_minmax(0,1fr)_auto] items-start gap-x-3 gap-y-2 border-b border-white/10 px-1 py-4"
          >
            <div className="aspect-video w-full rounded bg-white/[0.08]" />
            <div className="min-w-0 space-y-2 pt-0.5">
              <div className="h-4 w-[88%] rounded bg-white/[0.1]" />
              <div className="h-3 w-2/5 rounded bg-white/[0.07]" />
            </div>
            <div className="flex flex-col items-center gap-0.5">
              <div className="h-10 w-10 rounded-full bg-white/[0.07]" />
              <div className="h-10 w-10 rounded-full bg-white/[0.07]" />
            </div>
            <div className="col-span-3 space-y-1.5">
              <div className="h-3 w-full rounded bg-white/[0.07]" />
              <div className="h-3 w-4/5 rounded bg-white/[0.06]" />
            </div>
          </div>
        ))}
      </div>
      <div className="hidden md:block">
        <EpisodeRowSkeleton count={count} />
      </div>
    </>
  );
}

// ─── Inner component (all hooks unconditionally called) ───────
const TitleModalInner = memo(function TitleModalInner({
  type,
  id,
  originRect,
  resume,
  requestId,
  onClose,
  skipWarp,
  resumeEp,
  initialItem,
  isMobile,
}: {
  type: string;
  id: number;
  originRect?: DOMRect;
  resume?: boolean;
  requestId: number;
  onClose: () => void;
  skipWarp?: boolean;
  resumeEp?: { season?: number; episode?: number };
  initialItem?: MediaItem;
  isMobile?: boolean;
}) {
  const navigate = useNavigate();
  const tid = Number(id);
  const isAnime = type === "anime";
  const isTv = type === "tv";
  const { open: openModal, endWarp } = useTitleModalActions();
  const { active } = useTitleModalState();
  const { preferences } = usePlayerPreferences();
  const activeTitle = active;
  const isMobileView = useIsMobileView();
  const spoilerShieldActive = useSpoilerShieldActive();
  const finishPlannerActive = useFinishPlannerActive();

  // ── ALL hooks must be declared BEFORE any conditional returns ──
  const [season, setSeason] = useState(
    () => resumeEp?.season ?? episodeFromTitleUrl(type, tid)?.season ?? 1,
  );
  const [episode, setEpisode] = useState(() => {
    const urlEp = episodeFromTitleUrl(type, tid)?.episode;
    if (urlEp) return urlEp;
    return resumeEp?.episode ?? 1;
  });
  const [heroMuted, setHeroMuted] = useState(preferences.trailersStartMuted);
  const [heroTrailerOn, setHeroTrailerOn] = useState(false);
  const [backdropFailed, setBackdropFailed] = useState(false);
  const [animState, setAnimState] = useState<"entering" | "open" | "exiting">("entering");
  const [dislikeOpen, setDislikeOpen] = useState(false);
  const [downloadOpen, setDownloadOpen] = useState(false);
  const [collectionPickerOpen, setCollectionPickerOpen] = useState(false);
  // The collection picker hangs off this button as a dropdown, matching the
  // shelf service selector, instead of opening a centred dialog.
  const collectionBtnRef = useRef<HTMLButtonElement>(null);
  // Player state
  const [playing, setPlaying] = useState(false);
  const [iframeKey, setIframeKey] = useState(0);
  const [iframeLoaded, setIframeLoaded] = useState(false);
  const [provider, setProvider] = useState<ProviderId>(
    () => health.pick(type, tid, PROVIDERS).id as ProviderId,
  );
  const [animeProvider, setAnimeProvider] = useState(() => "vidrift");
  const [dub, setDub] = useState(false);
  const [downloadTarget, setDownloadTarget] = useState<{
    season?: number;
    episode?: number;
  } | null>(null);
  const [overviewOpen, setOverviewOpen] = useState(false);
  const [epRangeStart, setEpRangeStart] = useState(1);
  const [epRetry, setEpRetry] = useState(0);
  const [storageTick, setStorageTick] = useState(0);
  const [tvEpsExpanded, setTvEpsExpanded] = useState(false);
  const [trailerPopup, setTrailerPopup] = useState<{ key: string; label: string } | null>(null);
  const modalRef = useRef<HTMLDivElement | null>(null);
  const heroFrameRef = useRef<HTMLIFrameElement | null>(null);
  const heroRegionRef = useRef<HTMLDivElement | null>(null);
  const trailerAllowed = useTrailerPlayback(
    modalRef,
    !!activeTitle,
    true,
    heroRegionRef,
    playing || downloadOpen || overviewOpen || !!trailerPopup || animState === "exiting",
  );
  useEffect(() => {
    if (!trailerAllowed) return;
    const restore = quietYouTubeHandlers();
    return restore;
  }, [trailerAllowed]);
  useEffect(() => {
    if (!trailerAllowed) return;
    const restore = quietYouTubeHandlers();
    return restore;
  }, [trailerAllowed]);
  useEffect(() => {
    if (!trailerAllowed) setHeroMuted(true);
  }, [trailerAllowed]);
  const resumeStartedRef = useRef(false);
  const closeTimerRef = useRef<number | null>(null);

  // A different season starts collapsed again, like Netflix.
  useEffect(() => {
    setTvEpsExpanded(false);
  }, [season]);

  useEffect(() => {
    if (episodeFromTitleUrl(type, tid)) return;
    const saved = latestProgressForTitle(type as "movie" | "tv" | "anime", tid);
    if (!saved) return;
    if (isTv && saved.season > 0) setSeason(saved.season);
    if ((isTv || isAnime) && saved.episode > 0) setEpisode(saved.episode);
  }, [isAnime, isTv, tid, type]);

  const tmdbQ = useQuery<any>({
    queryKey: ["d", type, tid],
    queryFn: () =>
      withDeadline(api.detail(type as "movie" | "tv", tid), DETAIL_DEADLINE_MS, "tmdb detail"),
    enabled: !isAnime && Number.isFinite(tid) && tid > 0,
    staleTime: 5 * 60 * 1000,
    retry: 0,
  });

  const animeQ = useQuery<any>({
    queryKey: ["da", tid],
    queryFn: () => withDeadline(api.animeDetail(tid), DETAIL_DEADLINE_MS, "anilist detail"),
    enabled: isAnime && Number.isFinite(tid) && tid > 0,
    staleTime: 5 * 60 * 1000,
    retry: 0,
  });

  const shouldLoadEpisodeData = Boolean(isAnime ? animeQ.data : tmdbQ.data);

  const CHUNK = 10;

  // ── Anime episode data: AniList first, side sources only as a fallback ──
  // AniList's streamingEpisodes (already inside animeQ) carry the episode
  // title and thumbnail. MAL is only asked when AniList is missing
  // something for the episodes we're about to show, and they never block
  // the list: it renders right away and fills in when they answer.
  const anilistDirectQ = useQuery<AniListEpisodes | null>({
    queryKey: ["anilist-episodes", tid],
    queryFn: () => withDeadline(fetchAniListEpisodes(tid), 8000, "anilist episodes"),
    enabled: isAnime && Number.isFinite(tid) && tid > 0,
    staleTime: 30 * 60 * 1000,
    retry: 0,
  });
  const anilistDirect = anilistDirectQ.data || null;

  const anilistRawMap = useMemo(() => {
    if (!isAnime) return new Map<number, { title: string; thumbnail: string }>();
    const list = anilistDirect?.streaming?.length
      ? anilistDirect.streaming
      : animeQ.data?.streamingEpisodes || [];
    return buildEpisodeMap(list);
  }, [isAnime, animeQ.data?.streamingEpisodes, anilistDirect]);
  const nextAiringNumber: number | undefined = isAnime
    ? (animeQ.data?.nextAiringEpisode?.episode ?? anilistDirect?.nextEp ?? undefined)
    : undefined;

  // Total episodes: AniList's own count wins, then the detail response, and
  // only if neither has one, the highest episode number in AniList's list.
  const animeTotal = useMemo(() => {
    if (!isAnime) return 0;
    const direct = anilistDirect?.episodes || 0;
    const detail = Number(animeQ.data?.episodes) || 0;
    const fromList = Math.max(0, ...Array.from(anilistRawMap.keys()));
    return direct || detail || fromList;
  }, [isAnime, anilistDirect, animeQ.data?.episodes, anilistRawMap]);
  const releasedTotal = isAnime ? (nextAiringNumber ? nextAiringNumber - 1 : animeTotal) : 0;

  // AniList's episode list comes from a streaming feed that is often another
  // season's. It is only trusted when it has exactly one entry for each
  // episode of this season (1..N), nothing more and nothing missing.
  const anilistEpisodeMap = useMemo(() => {
    const empty = new Map<number, { title: string; thumbnail: string }>();
    const need = releasedTotal || animeTotal;
    if (need <= 0 || anilistRawMap.size !== need) return empty;
    for (let n = 1; n <= need; n++) if (!anilistRawMap.has(n)) return empty;
    return anilistRawMap;
  }, [releasedTotal, animeTotal, anilistRawMap]);

  const tmdbAnimeQ = useQuery<TmdbAnimeSeason | null>({
    queryKey: ["tmdb-anime-season", tid, animeTotal, releasedTotal],
    queryFn: () =>
      withDeadline(
        resolveTmdbAnimeSeason({
          titles: Array.from(
            new Set(
              [
                ...(anilistDirect?.titles || []),
                animeQ.data?.title_english,
                animeQ.data?.title,
              ].filter((t): t is string => typeof t === "string" && t.trim().length > 0),
            ),
          ),
          startYear: anilistDirect?.startYear ?? (Number(animeQ.data?.year) || null),
          counts: Array.from(new Set([animeTotal, releasedTotal])),
        }),
        TMDB_ANIME_DEADLINE_MS,
        "tmdb anime season",
      ),
    enabled: isAnime && Boolean(animeQ.data) && !anilistDirectQ.isLoading && animeTotal > 0,
    staleTime: 24 * 60 * 60 * 1000,
    retry: 0,
  });
  const tmdbAnime = tmdbAnimeQ.data || null;
  const tmdbPending = tmdbAnimeQ.isLoading;

  useEffect(() => {
    if (!isAnime || !animeQ.data) return;
    console.info("[TitleModal] anime episode counts", {
      anilistId: tid,
      title: animeQ.data?.title,
      fromDetail: animeQ.data?.episodes,
      fromAniList: anilistDirect?.episodes,
      aniListFeed: anilistRawMap.size,
      aniListFeedTrusted: anilistEpisodeMap.size > 0,
      tmdbSeason: tmdbAnime ? `${tmdbAnime.tmdbId} S${tmdbAnime.season}` : "none",
      using: animeTotal,
    });
  }, [
    isAnime,
    animeQ.data,
    anilistDirect,
    anilistRawMap.size,
    anilistEpisodeMap.size,
    tmdbAnime,
    animeTotal,
    tid,
  ]);

  const neededEpisodes = useMemo(() => {
    if (!isAnime) return [] as number[];
    const wanted = playing
      ? [episode + 1]
      : Array.from({ length: CHUNK }, (_, i) => epRangeStart + i);
    return releasedTotal > 0 ? wanted.filter((n) => n <= releasedTotal) : wanted;
  }, [isAnime, playing, episode, epRangeStart, releasedTotal]);

  const anilistMissingTitle = neededEpisodes.some((n) => !anilistEpisodeMap.get(n)?.title);
  const anilistMissingThumb = neededEpisodes.some((n) => !anilistEpisodeMap.get(n)?.thumbnail);

  const malId = isAnime ? Number(animeQ.data?.mal_id) || 0 : 0;
  const fallbackPage = Math.max(1, Math.ceil((playing ? episode + 1 : epRangeStart) / 100));

  // MAL episode titles / air dates: only when AniList has no episode titles.
  const malEpisodesQ = useQuery<any[]>({
    queryKey: ["mal-episodes", malId, fallbackPage],
    queryFn: () =>
      sideSource(
        "mal episodes",
        async () => {
          const res = await jikanJson(`/anime/${malId}/episodes?page=${fallbackPage}`);
          if (res === "unreachable") throw new Error("mal unreachable");
          return typeof res === "object" && Array.isArray(res.data?.data) ? res.data.data : [];
        },
        [] as any[],
      ),
    enabled:
      isAnime &&
      shouldLoadEpisodeData &&
      Boolean(animeQ.data) &&
      neededEpisodes.length > 0 &&
      !tmdbAnime &&
      !tmdbPending &&
      anilistMissingTitle &&
      malId > 0,
    staleTime: 6 * 60 * 60 * 1000,
    retry: 0,
  });

  // MAL synopsis + thumbnails: AniList has no synopsis at all, and some shows
  // have no thumbnails, so MAL fills those in. The Episodes section is always
  // on the page now (no tab to open), so this runs as soon as the anime loads.
  const [, setExtrasTick] = useState(0);
  const [extrasLoading, setExtrasLoading] = useState(false);
  const extrasOn = isAnime && Boolean(animeQ.data) && malId > 0 && !tmdbAnime && !tmdbPending;
  const neededKey = neededEpisodes.join(",");
  useEffect(() => {
    if (!extrasOn || neededEpisodes.length === 0) return;
    let cancelled = false;
    setExtrasLoading(true);
    loadMalExtras(
      malId,
      neededEpisodes,
      anilistMissingThumb,
      () => cancelled,
      () => {
        if (!cancelled) setExtrasTick((t) => t + 1);
      },
    ).finally(() => {
      if (!cancelled) setExtrasLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [extrasOn, malId, neededKey, anilistMissingThumb]);

  const seasonQ = useQuery<TmdbSeason>({
    queryKey: ["s", tid, season, epRetry],
    queryFn: () => withDeadline(api.tvSeason(tid, season), EPISODE_DEADLINE_MS, "tmdb season"),
    enabled: isTv && shouldLoadEpisodeData,
    staleTime: 5 * 60 * 1000,
    retry: 0,
  });
  const availableSeasonNumbers = ((tmdbQ.data?.seasons ?? []) as { season_number: number }[]).map(
    (entry) => Number(entry.season_number),
  );
  const nextSeasonNumber = isTv
    ? (availableSeasonNumbers
        .filter((seasonNumber) => seasonNumber > season)
        .sort((a, b) => a - b)[0] ?? null)
    : null;
  const currentSeasonEpisodes = seasonQ.data?.episodes ?? [];
  const currentEpisodeTitle = !isAnime
    ? currentSeasonEpisodes.find((entry) => Number(entry.episode_number) === episode)?.name
    : undefined;
  const currentSeasonLastEpisode = Math.max(
    0,
    ...currentSeasonEpisodes.map((entry) => Number(entry.episode_number) || 0),
  );
  const nextSeasonQ = useQuery<TmdbSeason>({
    queryKey: ["s", tid, nextSeasonNumber, epRetry],
    queryFn: () =>
      withDeadline(api.tvSeason(tid, nextSeasonNumber!), EPISODE_DEADLINE_MS, "tmdb next season"),
    enabled:
      isTv &&
      shouldLoadEpisodeData &&
      nextSeasonNumber !== null &&
      currentSeasonLastEpisode > 0 &&
      episode >= currentSeasonLastEpisode,
    staleTime: 5 * 60 * 1000,
    retry: 0,
  });

  const activeQ = isAnime ? animeQ : tmdbQ;
  const data = isAnime ? animeQ.data : tmdbQ.data;

  // Anime logo
  const animeLogoQ = useQuery<AnimeArtwork | null>({
    queryKey: [
      "anime-title-logo",
      isAnime ? animeQ.data?.title_english || animeQ.data?.title || "" : "",
      isAnime ? (animeQ.data?.year ? String(animeQ.data?.year) : null) : null,
    ],
    queryFn: () =>
      api.animeArtwork(
        animeQ.data?.title_english || animeQ.data?.title || "",
        animeQ.data?.year ? String(animeQ.data?.year) : null,
      ),
    enabled: isAnime && !!(animeQ.data?.title_english || animeQ.data?.title),
    staleTime: 24 * 60 * 60 * 1000,
  });

  const collection: { id: number; name: string } | undefined =
    type === "movie" ? data?.belongs_to_collection : undefined;
  const collectionQ = useQuery({
    queryKey: ["tmdb-collection", collection?.id],
    queryFn: () => api.collection(collection!.id),
    enabled: !!collection?.id,
    staleTime: 24 * 60 * 60 * 1000,
  });

  // TMDB logo
  const logoPath: string | undefined =
    data && !isAnime
      ? data.images?.logos?.find((l: any) => ["en", null].includes(l.iso_639_1))?.file_path ||
        data.images?.logos?.[0]?.file_path
      : undefined;
  const tmdbLogoUrl = logoPath ? `https://image.tmdb.org/t/p/w500${logoPath}` : undefined;
  const logoUrl = tmdbLogoUrl || animeLogoQ.data?.logo || undefined;

  // Derived data (all computed from `data` which may be undefined)
  const titleState = useTitleState(type as any, tid);
  const inList = isOnMyList(titleState);
  const reaction = useReactionState(type as any, tid);
  const isLiked = reaction.liked;
  const likeKind = reaction.likeKind;
  const dislikeKind = reaction.dislikeKind;

  const seasons: any[] =
    isTv && data ? (data.seasons || []).filter((s: any) => s.season_number > 0) : [];
  const episodesList: any[] = isTv && seasonQ.data ? (seasonQ.data.episodes ?? []) : [];
  const animeEpisodes = isAnime && data ? animeTotal || 12 : 0;
  const totalEpisodes = isTv ? episodesList.length || 10 : 0;

  const genres: { name: string }[] = data?.genres || [];
  const cast = (data?.credits?.cast || []).slice(0, 12);
  const recs: MediaItem[] = data
    ? isAnime
      ? ((data.recommendations?.results || []) as MediaItem[])
      : (data.recommendations?.results || []).map((r: any) => ({
          id: r.id,
          type: type as "movie" | "tv",
          title: r.title || r.name,
          overview: r.overview || "",
          poster: img(r.poster_path),
          backdrop: img(r.backdrop_path, "w780"),
          year: (r.release_date || r.first_air_date || "").slice(0, 4),
          rating: r.vote_average,
        }))
    : [];

  // Item for actions
  const item: MediaItem | null = useMemo(
    () =>
      data
        ? isAnime
          ? {
              id: data.id,
              type: "anime",
              title: data.title_english || data.title,
              overview: data.synopsis || "",
              poster: data.images?.jpg?.large_image_url || "",
              backdrop:
                data.trailer?.images?.maximum_image_url || data.images?.jpg?.large_image_url || "",
              year: data.year ? String(data.year) : undefined,
              rating: data.score,
            }
          : {
              ...mapTmdb(data, type as "movie" | "tv"),
              backdrop:
                POSTER_OVERRIDES[data.id] ||
                img(
                  data.images?.backdrops?.find((b: any) => b.iso_639_1 === "en")?.file_path ||
                    data.backdrop_path,
                  "original",
                ),
            }
        : (initialItem ?? null),
    [data, initialItem, isAnime, type],
  );

  // The hero image. Some backdrops 404 (anime trailer stills especially), which
  // used to leave a black hero. When the backdrop fails we fall back to the poster.
  useEffect(() => {
    setBackdropFailed(false);
  }, [item?.backdrop]);
  const heroSrc = (!backdropFailed && item?.backdrop) || item?.poster || "";

  // The sheet carries the same per-title colour as the hero. AniList hands us
  // the cover's colour; TMDB titles have their backdrop sampled once and the
  // result is cached for both places.
  const ambient = useAmbientTheme(
    item
      ? {
          type: item.type,
          id: item.id,
          poster: item.poster,
          backdrop: item.backdrop,
          themeColor:
            isAnime && typeof (data as any)?.coverImage?.color === "string"
              ? (data as any).coverImage.color
              : undefined,
        }
      : null,
    true,
  );
  const animated = useAnimatedTheme(ambient, 0);

  const runtime = isAnime
    ? data?.duration
      ? `${data.duration}m`
      : ""
    : data?.runtime
      ? formatRuntime(data.runtime)
      : data?.episode_run_time?.[0]
        ? `${data.episode_run_time[0]}m / ep`
        : "";

  const matchPct = item ? getMatchPercentile(item) : 0;

  // ── Trailer data using the new trailer.ts system (embed-checked, ranked, fallback-aware)
  const trailerQ = useQuery<TrailerData | undefined>({
    queryKey: item ? trailerQueryKey(item) : ["trailer-data", "unselected"],
    queryFn: () => (item ? fetchTrailerData(item) : Promise.resolve(undefined)),
    enabled: !!item,
    staleTime: 60 * 60 * 1000,
    retry: 1,
  });

  // Hero trailer key - use the new trailer.ts system
  const heroTrailerKey: string | undefined = trailerQ.data?.key;

  // ── Hero trailer auto-play: once a verified key is available and the trailer is
  // allowed to run, start the (muted) background trailer after a short backdrop delay.
  useEffect(() => {
    if (!heroTrailerKey || !trailerAllowed) {
      setHeroTrailerOn(false);
      return;
    }
    const t = setTimeout(() => setHeroTrailerOn(true), 2500);
    return () => clearTimeout(t);
  }, [heroTrailerKey, trailerAllowed]);

  // ── Provider / stream URL (used by download + player) ──
  const activeProvider = PROVIDERS.find((p) => p.id === provider) || PROVIDERS[0];
  const activeAnimeProvider =
    ANIME_PROVIDERS.find((p) => p.id === animeProvider) || ANIME_PROVIDERS[0];
  const animeAnilistId = isAnime ? Number((data as any)?.id) || tid : undefined;
  const animeSeason = isAnime ? Math.ceil((episode || 1) / 12) : 1;
  const rawStreamUrl =
    type === "movie"
      ? activeProvider.movie(tid)
      : type === "tv"
        ? activeProvider.tv(tid, season, episode)
        : activeAnimeProvider.url(
            tid,
            episode,
            dub,
            animeSeason,
            item?.title || "",
            animeAnilistId,
          );
  const streamUrlFor = (s: number, e: number) =>
    type === "movie"
      ? activeProvider.movie(tid)
      : type === "tv"
        ? activeProvider.tv(tid, s, e)
        : activeAnimeProvider.url(tid, e, dub, animeSeason, item?.title || "", animeAnilistId);
  const dlSeason = isTv ? (downloadTarget?.season ?? season) : undefined;
  const dlEpisode = isTv || isAnime ? (downloadTarget?.episode ?? episode) : undefined;
  const dlSourceUrl = downloadTarget ? streamUrlFor(dlSeason ?? 1, dlEpisode ?? 1) : rawStreamUrl;

  // Resume
  const isCompleted = storage.isCompleted(
    type as any,
    tid,
    isTv ? season : 0,
    isTv || isAnime ? episode : 0,
  );
  const allEpisodesCompleted = useMemo(() => {
    if (!isTv || playing) return false;
    const list: any[] = (data?.seasons || []).filter((s: any) => s.season_number > 0);
    if (list.length === 0) return false;
    for (const s of list) {
      const eps = s.episode_count || 0;
      for (let ep = 1; ep <= eps; ep++) {
        if (!storage.isCompleted(type as any, tid, s.season_number, ep)) return false;
      }
    }
    return true;
  }, [isTv, playing, data?.seasons, type, tid, storageTick]);

  const isWatched = titleState?.watchStatus === "watched";
  const showRewatch = (item?.type === "movie" && isCompleted) || isWatched || allEpisodesCompleted;

  // Keep the status in step with the Rewatch button: a fully finished title
  // becomes Watched once per opening, so a status the viewer picks afterwards
  // is not overwritten while they stay on the page.
  const finishedByPlayback = (item?.type === "movie" && isCompleted) || allEpisodesCompleted;
  const autoWatchedFor = useRef<string | null>(null);
  useEffect(() => {
    if (!item || playing || !finishedByPlayback) return;
    const key = `${item.type}:${item.id}`;
    if (autoWatchedFor.current === key) return;
    if (!shouldMarkWatchedOnFinish(titleState?.watchStatus)) return;
    autoWatchedFor.current = key;
    void setWatchStatus(item, "watched");
  }, [item, playing, finishedByPlayback, titleState?.watchStatus]);

  const fmtDur = (sec: number) => {
    const t = Math.max(0, Math.floor(sec));
    const h = Math.floor(t / 3600);
    const m = Math.floor((t % 3600) / 60);
    const s = t % 60;
    const pad = (n: number) => String(n).padStart(2, "0");
    return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
  };

  // ── Body scroll lock ──
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
      // Clear any inline transform/transition artifacts the browser may keep
      document.body.style.removeProperty("will-change");
    };
  }, []);

  // ── Entry animation ──
  useEffect(() => {
    const t = requestAnimationFrame(() => {
      setAnimState("open");
    });
    return () => cancelAnimationFrame(t);
  }, []);

  // ── Trailer prefetch: warm the embed-check cache and confirm playable keys so the
  // details page picks the same trailer the rest of the app uses.
  useEffect(() => {
    if (!heroTrailerKey || !item) return;
    fetchTrailerData(item).catch(() => {});
  }, [heroTrailerKey, item, type, tid]);

  // ── Trailer audio toggle ──
  useEffect(() => {
    if (!heroTrailerOn || !heroFrameRef.current) return;
    try {
      // Dispatch mute / unmute to the YouTube iframe without touching its API surface.
      heroFrameRef.current.contentWindow?.postMessage(
        JSON.stringify({ event: "command", func: heroMuted ? "mute" : "unMute", args: [] }),
        "*",
      );
    } catch {
      /* youtube api not ready */
    }
  }, [heroMuted, heroTrailerOn, trailerAllowed]);

  useEffect(() => {
    setHeroMuted(preferences.trailersStartMuted);
  }, [preferences.trailersStartMuted]);

  // ── Close handler ──
  const handleClose = useCallback(() => {
    if (closeTimerRef.current !== null) window.clearTimeout(closeTimerRef.current);
    setAnimState("exiting");
    closeTimerRef.current = window.setTimeout(() => {
      closeTimerRef.current = null;
      onClose();
    }, 300);
  }, [onClose]);

  // Lift the warp curtain ONLY when the modal closes without ever playing
  // (user backed out before pressing Play). While the modal is merely idle-open
  // the curtain must stay up when it was opened with resume=true — it lifts
  // exactly when the player mounts (endWarp in onPlay). endWarp() is a no-op
  // unless warp===1.
  useEffect(() => {
    if (animState === "exiting" && !playing) endWarp();
  }, [animState, playing, endWarp]);

  useEffect(
    () => () => {
      if (closeTimerRef.current !== null) window.clearTimeout(closeTimerRef.current);
    },
    [requestId],
  );

  // ── ESC key (use ref to avoid stale closure) ──
  const handleCloseRef = useRef(handleClose);
  handleCloseRef.current = handleClose;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented) handleCloseRef.current();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // ── Player resume ──
  // The main play/resume button is STATIC: it reflects the title's saved
  // progress (the resume anchor — latest progress across ALL seasons and
  // episodes), never the season/episode currently browsed in the episode
  // list. Re-keying this lookup to the selected season made "Resume S1:E2"
  // flip to "Play Episode 1" the moment another season was picked — and
  // back to Resume only after the modal was reopened.
  const [savedProgress, setSavedProgress] = useState(() =>
    latestProgressForTitle(type as any, tid),
  );
  useEffect(() => {
    const syncProgress = () => {
      setSavedProgress(latestProgressForTitle(type as any, tid));
    };
    syncProgress();
    window.addEventListener("pf-storage", syncProgress);
    return () => window.removeEventListener("pf-storage", syncProgress);
  }, [type, tid]);
  const resumeAt = savedProgress?.position || 0;
  const hasResume = Boolean(
    savedProgress &&
    savedProgress.position > 10 &&
    !storage.isCompleted(type as any, tid, savedProgress.season ?? 0, savedProgress.episode ?? 0),
  );

  // Find next unwatched episode for TV/anime when there are watched episodes
  const nextUnwatchedEpisode = useMemo(() => {
    if (!isTv && !isAnime) return null;
    const list = isTv
      ? episodesList
      : Array.from({ length: animeEpisodes }, (_, i) => ({ episode_number: i + 1 }));
    let hasWatched = false;
    for (const ep of list) {
      const epNum = ep.episode_number;
      const s = isTv ? season : 0;
      if (storage.isCompleted(type as any, tid, s, epNum)) {
        hasWatched = true;
      } else if (hasWatched) {
        // Found first unwatched episode after some watched ones
        return { season: s, episode: epNum };
      }
    }
    return null; // No watched episodes or all watched
  }, [isTv, isAnime, episodesList, animeEpisodes, season, type, tid, storageTick]);

  // Netflix-style play/resume label: episode marker + time when progress exists.
  // "Resume S1:E2 · 23:45" for series, "Resume · 23:45" for movies.
  // Show the season and episode for series, and the title for movies.
  const playLabel = !hasResume
    ? nextUnwatchedEpisode
      ? `Continue S${nextUnwatchedEpisode.season || season}, Ep ${nextUnwatchedEpisode.episode}`
      : isTv || isAnime
        ? `Play S${season}, Ep ${episode}`
        : showRewatch
          ? `Rewatch ${item?.title ?? ""}`
          : `Play ${item?.title ?? ""}`
    : (() => {
        const rs = savedProgress?.season ?? 0;
        const re = savedProgress?.episode ?? 0;
        const se = isTv || isAnime ? `S${rs}:E${re}` : null;
        const time = savedProgress?.duration ? fmtDur(savedProgress.position) : null;
        const parts = [se, time].filter(Boolean);
        return parts.length > 0 ? `Resume ${parts.join(" · ")}` : "Resume";
      })();
  const resumePercent =
    hasResume && savedProgress?.duration
      ? Math.max(4, Math.min(100, (savedProgress.position / savedProgress.duration) * 100))
      : 0;
  // Storage tick: re-render when progress/completion rows change so episode
  // lists show live watched-lines and progress bars while the player runs.
  useEffect(() => {
    const h = () => setStorageTick((t) => t + 1);
    window.addEventListener("pf-storage", h);
    window.addEventListener("ww-spoiler-reveal", h);
    return () => {
      window.removeEventListener("pf-storage", h);
      window.removeEventListener("ww-spoiler-reveal", h);
    };
  }, []);

  // Saved playback position for an episode as a 0-100 percent (0 when none).
  // Keys match how usePlaybackProgress writes them (anime has no season).
  const epProgressPct = (s: number, e: number): number => {
    const row = storage.getProgress(type as any, tid, s, e);
    if (!row || !(row.duration > 0) || !(row.position > 0)) return 0;
    return Math.min(100, Math.max(0, (row.position / row.duration) * 100));
  };

  // Netflix-style stamp line under each episode: season/episode marker plus
  // watch state or time — "S1:E4 · 12m left", "S1:E3 · Watched", "S1:E2 · 58m".
  const epStamp = (
    s: number,
    e: number,
    opts?: { isTvEp?: boolean; runtimeMins?: number },
  ): string => {
    const isTvEp = opts?.isTvEp ?? true;
    const stamp = isTvEp ? `S${s}:E${e}` : `Episode ${e}`;
    if (storage.isCompleted(type as any, tid, s, e)) return `${stamp} · Watched`;
    const row = storage.getProgress(type as any, tid, s, e);
    const pos = row?.position ?? 0;
    const dur = row?.duration ?? 0;
    if (pos > 0 && dur > 0) return `${stamp} · ${Math.max(1, Math.round((dur - pos) / 60))}m left`;
    if (pos > 0) return `${stamp} · ${Math.round(pos / 60)}m watched`;
    if (opts?.runtimeMins) return `${stamp} · ${opts.runtimeMins}m`;
    return stamp;
  };

  // Freeze the resume timestamp the moment playback starts. While the player
  // is open, progress saves keep updating storage, which re-renders this
  // modal — without the freeze, streamUrl changes mid-playback and the
  // iframe reloads itself a few seconds after pressing play.
  const [frozenResumeAt, setFrozenResumeAt] = useState<number | null>(null);
  const effectiveResumeAt = playing && frozenResumeAt !== null ? frozenResumeAt : resumeAt;
  const activeProviderId = isAnime ? animeProvider : provider;
  const streamUrl = withStartTime(rawStreamUrl, activeProviderId, effectiveResumeAt);
  const canSeek = providerSupportsSeek(activeProviderId);
  const nextEpisodeInfo = isTv
    ? (() => {
        const sameSeasonNext = (episodesList as TmdbEpisode[]).find(
          (ep) => ep.episode_number === episode + 1,
        );
        const nextSeasonEpisode = nextSeasonQ.data?.episodes?.find(
          (entry) => entry.episode_number === 1,
        );
        const next = sameSeasonNext || nextSeasonEpisode;
        const nextSeason = sameSeasonNext ? season : nextSeasonNumber;
        if (!next || nextSeason === null || nextSeason === undefined) return undefined;
        const hidden = isEpisodeSpoilerHidden(
          "tv",
          tid,
          nextSeason,
          Number(next?.episode_number) || 0,
          spoilerShieldActive,
        );
        return {
          season: nextSeason,
          episode: next.episode_number,
          name: hidden
            ? `Episode ${next.episode_number}`
            : next.name || `Episode ${next.episode_number}`,
          overview: hidden ? "Hidden to avoid spoilers" : next.overview || "",
          rating: Number(next.vote_average) || 0,
          thumb: hidden
            ? ""
            : next.still_path
              ? img(next.still_path, "w780")
              : item?.backdrop || "",
          released: next.air_date ? new Date(next.air_date).getTime() <= Date.now() : false,
        };
      })()
    : isAnime
      ? (() => {
          if (animeQ.data?.status === "FINISHED" && animeTotal > 0 && episode >= animeTotal)
            return undefined;
          const nextNumber = episode + 1;
          const hidden = isEpisodeSpoilerHidden("anime", tid, 0, nextNumber, spoilerShieldActive);
          const streamEntry = anilistEpisodeMap.get(nextNumber);
          const tmdbEp = tmdbAnime?.episodes.get(nextNumber);
          const malEpisode = malEpisodesQ.data?.find((entry: any) => entry.mal_id === nextNumber);
          const malExtra = malExtraCache.get(`${malId}:${nextNumber}`);
          const cleanStreamTitle = streamEntry?.title || "";
          const nextReleased = nextAiringNumber
            ? nextNumber < nextAiringNumber
            : animeTotal > 0
              ? nextNumber <= animeTotal
              : Boolean(malEpisode?.aired) && new Date(malEpisode.aired).getTime() <= Date.now();
          return {
            season: 1,
            episode: nextNumber,
            name: hidden
              ? `Episode ${nextNumber}`
              : tmdbEp?.name || cleanStreamTitle || malEpisode?.title || `Episode ${nextNumber}`,
            overview: hidden
              ? "Hidden to avoid spoilers"
              : tmdbEp?.overview || malExtra?.synopsis || "",
            rating: 0,
            thumb: hidden
              ? ""
              : tmdbEp?.still || streamEntry?.thumbnail || malExtra?.thumbnail || "",
            released: nextReleased,
          };
        })()
      : undefined;

  // ── Player ESC key ──
  useEffect(() => {
    if (!playing) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setPlaying(false);
        setFrozenResumeAt(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [playing]);

  // ── Play handler ──
  const onPlay = useCallback(
    (epOverride?: { season?: number; episode?: number }) => {
      if (!item) return;
      // When the button says Resume, it plays the title's resume anchor (the
      // saved season/episode) — NOT whatever season/episode is being browsed
      // in the episode list above.
      const anchor =
        hasResume && savedProgress
          ? { season: savedProgress.season ?? 0, episode: savedProgress.episode ?? 0 }
          : null;
      // A 0 season/episode means "unknown" — fall through to the next source
      // instead of letting it win and leave the player on Season 1.
      const targetSeason =
        epOverride?.season || anchor?.season || nextUnwatchedEpisode?.season || season || 1;
      const targetEpisode =
        epOverride?.episode || anchor?.episode || nextUnwatchedEpisode?.episode || episode;
      if (isTv) setSeason(targetSeason);
      if ((isTv || isAnime) && targetEpisode) setEpisode(targetEpisode);
      // Freeze the resume point for THIS playback session so mid-play progress
      // saves can't mutate streamUrl and reload the iframe.
      const saved = storage.getProgress(
        type as any,
        tid,
        isTv ? targetSeason : 0,
        isTv || isAnime ? targetEpisode : 0,
      );
      setFrozenResumeAt(saved?.position || 0);
      setIframeKey((k) => k + 1);
      setIframeLoaded(false);
      setPlaying(true);
      // Lift the warp curtain once the player overlay is actually up so the
      // details page never flashes while playback starts underneath.
      endWarp();
      // Pick best provider only on fresh play (no resume)
      if (!resumeAt || resumeAt < 5) {
        if (isAnime) setAnimeProvider("vidrift");
        else setProvider(health.pick(type, tid, PROVIDERS, provider).id as ProviderId);
      }
    },
    [
      item,
      type,
      id,
      isAnime,
      isTv,
      dub,
      tid,
      provider,
      animeProvider,
      resumeAt,
      hasResume,
      savedProgress,
      season,
      episode,
      endWarp,
      nextUnwatchedEpisode,
    ],
  );

  useEffect(() => {
    if (!resume || resumeStartedRef.current || !item || !data || activeQ.isLoading) return;
    resumeStartedRef.current = true;
    // If resumeEp is provided (from hover), use it
    if (resumeEp) {
      if (resumeEp.season) setSeason(resumeEp.season);
      if (resumeEp.episode) setEpisode(resumeEp.episode);
      onPlay({ season: resumeEp.season, episode: resumeEp.episode });
    } else {
      const saved = latestProgressForTitle(type as "movie" | "tv" | "anime", tid);
      if (saved && (isTv || isAnime) && saved.episode > 0) {
        if (saved.season > 0) setSeason(saved.season);
        setEpisode(saved.episode);
        onPlay({ season: saved.season, episode: saved.episode });
      } else {
        onPlay();
      }
    }
  }, [resume, resumeEp, item, data, activeQ.isLoading, onPlay, type, tid, isTv, isAnime]);

  // ──────────────────────────────────────────────────────────
  // Skip-warp direct play from the hover card: the details sheet still mounts
  // and renders at least once so the user sees the details page, but as soon as
  // playback begins the wipe curtain (owner: TitleModalProvider) is lifted so the
  // player takes over. It does not close the modal — it just fast-forwards to
  // the play state after the details have painted.
  const skipWarpPlayedRef = useRef(false);
  useEffect(() => {
    if (!skipWarp || !data || skipWarpPlayedRef.current) return;
    skipWarpPlayedRef.current = true;
    onPlay(resumeEp ? { season: resumeEp.season, episode: resumeEp.episode } : undefined);
  }, [skipWarp, data, onPlay, resumeEp]);

  // The instant-play wipe is owned by the TitleModal context, started lazily when
  // playback actually begins. We never touch it here — any stale curtain is
  // cleared by the context's own transition timeout and by close().

  // ── Scale-from-card transform ──
  const transformOrigin = useMemo(() => {
    if (!originRect || typeof window === "undefined") return "center center";
    const cx = originRect.left + originRect.width / 2;
    const cy = originRect.top + originRect.height / 2;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    return `${(cx / vw) * 100}% ${(cy / vh) * 100}%`;
  }, [originRect]);

  // When the sheet is closing or entering, keep the backdrop invisible AND
  // non-interactive so clicks pass through to the page/player underneath.
  const backdropStyle: React.CSSProperties =
    animState === "exiting" || animState === "entering"
      ? { opacity: 0, pointerEvents: "none" }
      : { opacity: 1 };

  // ── Ambient fade ──
  // The title's colour must never snap in or out. It rides the sheet's own
  // enter/exit state: a long, soft ease-in on open, a short fade on close that
  // finishes inside the 300ms unmount timer. Each layer multiplies this by its
  // own base strength.
  const ambientOn = animState === "open";
  const ambientFade = (baseOpacity: number): React.CSSProperties => ({
    opacity: ambientOn ? baseOpacity : 0,
    transition:
      animState === "exiting"
        ? "opacity 260ms ease-out"
        : "opacity 360ms cubic-bezier(0.16, 1, 0.3, 1)",
  });

  // ── Mobile: one continuous ambient colour behind hero + info + episodes ──
  // A single, tall, eased fade (no start line, no second layer) so the colour
  // never steps where the hero ends. The hero image dissolves into it with a
  // mask rather than fading to flat grey first. Desktop keeps its own layers.
  const mobileAmbientGradient = `linear-gradient(to bottom,
    color-mix(in srgb, var(--theme) 80%, transparent) 0%,
    color-mix(in srgb, var(--theme) 74%, transparent) 8%,
    color-mix(in srgb, var(--theme) 64%, transparent) 16%,
    color-mix(in srgb, var(--theme) 52%, transparent) 26%,
    color-mix(in srgb, var(--theme) 38%, transparent) 38%,
    color-mix(in srgb, var(--theme) 26%, transparent) 50%,
    color-mix(in srgb, var(--theme) 16%, transparent) 62%,
    color-mix(in srgb, var(--theme) 8%, transparent) 74%,
    color-mix(in srgb, var(--theme) 3%, transparent) 86%,
    transparent 100%)`;

  // Eased mask so the hero image melts into the ambient colour below it.
  const heroMaskValue =
    "linear-gradient(to bottom, #000 0%, #000 50%, rgba(0,0,0,0.88) 60%, rgba(0,0,0,0.62) 72%, rgba(0,0,0,0.3) 85%, rgba(0,0,0,0.08) 94%, transparent 100%)";
  const heroMaskStyle: React.CSSProperties | undefined = isMobileView
    ? { maskImage: heroMaskValue, WebkitMaskImage: heroMaskValue }
    : undefined;

  const modalStyle: React.CSSProperties =
    animState === "entering"
      ? { opacity: 0, transform: "scale(0.3) translateY(40px)" }
      : animState === "exiting"
        ? { opacity: 0, transform: "scale(0.85) translateY(20px)" }
        : { opacity: 1, transform: "scale(1) translateY(0)" };

  // ── Shared episode-row pieces (TV + anime use the same row) ──
  // Mobile uses a large thumbnail followed by episode details and actions.
  // Desktop keeps the original horizontal row.
  const epRowBase =
    "group/ep grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-2 gap-y-2 rounded-[4px] border-b border-white/10 px-1 py-4 transition hover:bg-white/[0.06] md:flex md:items-center md:gap-5 md:px-4";
  // Long-running shows reach four-digit episode numbers. The column keeps the
  // number at full size and grows with the digits instead of squeezing a wide
  // number into the two-digit slot; tabular figures keep the digits aligned.
  const epNumClass = (n: number) =>
    `hidden shrink-0 whitespace-nowrap text-center tabular-nums text-2xl text-white/50 md:block ${
      n > 99 ? "min-w-14 px-1.5" : "w-8"
    }`;
  const epThumbBtn = (disabled: boolean) =>
    `group relative col-span-2 aspect-video w-full overflow-hidden rounded bg-black/40 md:col-span-1 md:w-[180px] md:shrink-0 ${disabled ? "cursor-not-allowed opacity-50" : ""}`;
  const epIconBtn =
    "grid h-10 w-10 shrink-0 place-items-center rounded-full p-0 transition md:h-11 md:w-11";
  const epActionIconSize = "size-[20px] md:size-[18px]";
  const epActionsWrap = "flex flex-row items-start gap-0.5 md:shrink-0 md:items-center md:gap-2";
  const epTitleClass =
    "text-[15px] font-semibold leading-snug line-clamp-2 md:text-base md:line-clamp-1";
  const epStampClass = "mt-1 block text-xs font-semibold tracking-wide text-white/60";
  const epDescMobile = "mt-2 line-clamp-3 text-[13px] leading-snug text-white/70 md:hidden";
  const epDescDesktop = "mt-1 hidden line-clamp-2 text-sm text-white/60 md:block";

  // Round secondary buttons in the hero (list / download / rate).
  const heroCircleBtn =
    "grid h-16 w-16 flex-none aspect-square place-items-center rounded-full bg-transparent text-white transition active:scale-95 md:h-12 md:w-12 md:shadow-md md:hover:scale-110";
  const heroCircleStyle = {
    backgroundColor: "color-mix(in srgb, var(--theme) 48%, #262626)",
  };

  // ── Render ──
  const backdrop = (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={item ? `${item.title} details` : "Title details"}
      className="fixed inset-0 z-[200] flex items-start justify-center overflow-y-auto overflow-x-hidden overscroll-contain py-0 md:py-16"
      style={{ WebkitOverflowScrolling: "touch", ...ambientVars(animated) }}
    >
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-black/80 transition-opacity duration-300"
        style={backdropStyle}
        onClick={handleClose}
      />

      {/* ── Ambient light: the title's own colour ──────────────────
          Two layers, mirroring the hero — a top glow and a lower wash.
          The top layer is masked so it is dim behind the nav bar and
          fades out completely before the sheet ends; the wash carries the
          colour further down instead of stopping on an edge. */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-0"
        style={{
          // Full-width wash: the colour has to reach the viewport edges, not
          // pool in a centred ellipse with dark flanks. The radial sits on top
          // only to soften the top edge.
          background:
            "radial-gradient(ellipse 150% 65% at 50% -6%, color-mix(in srgb, var(--theme) 62%, transparent) 0%, color-mix(in srgb, var(--theme-dim) 40%, transparent) 46%, transparent 78%), linear-gradient(to bottom, color-mix(in srgb, var(--theme-dim) 34%, transparent) 0%, transparent 62%)",
          ...ambientFade(0.55),
          maskImage:
            "linear-gradient(to bottom, rgba(0,0,0,0.16) 0px, rgba(0,0,0,0.26) 80px, #000 200px, #000 58%, transparent 92%)",
          WebkitMaskImage:
            "linear-gradient(to bottom, rgba(0,0,0,0.16) 0px, rgba(0,0,0,0.26) 80px, #000 200px, #000 58%, transparent 92%)",
        }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-0"
        style={{
          background:
            "linear-gradient(to top, color-mix(in srgb, var(--theme-dim) 55%, transparent) 0%, transparent 72%)",
          ...ambientFade(0.32),
          maskImage:
            "linear-gradient(to bottom, transparent 0%, #000 30%, #000 70%, transparent 100%)",
          WebkitMaskImage:
            "linear-gradient(to bottom, transparent 0%, #000 30%, #000 70%, transparent 100%)",
        }}
      />

      {/* Modal card — full page on mobile, popup sheet on desktop */}
      <div
        className="relative z-10 w-full md:w-[93vw] max-w-[1100px] min-h-[100dvh] md:min-h-0 overflow-hidden bg-[#181818] shadow-[0_20px_80px_rgba(0,0,0,0.9)] md:rounded-xl"
        data-media-card={finishPlannerActive ? "" : undefined}
        data-media-type={finishPlannerActive ? (item?.type ?? type) : undefined}
        data-media-id={finishPlannerActive ? tid : undefined}
        data-media-title={finishPlannerActive ? (item?.title ?? "") : undefined}
        data-media-overview={finishPlannerActive ? (item?.overview ?? "") : undefined}
        data-media-poster={finishPlannerActive ? (item?.poster ?? "") : undefined}
        data-presence-poster={item?.poster ?? undefined}
        data-media-backdrop={finishPlannerActive ? (item?.backdrop ?? "") : undefined}
        data-media-year={finishPlannerActive ? (item?.year ?? "") : undefined}
        data-media-rating={finishPlannerActive ? (item?.rating ?? "") : undefined}
        style={{
          ...modalStyle,
          transformOrigin,
          // Black drop shadow plus a soft halo in the title's own colour.
          boxShadow:
            "0 24px 90px rgba(0,0,0,0.92), 0 0 130px -30px color-mix(in srgb, var(--theme) 65%, transparent)",
          transition:
            "opacity 280ms cubic-bezier(0.16,1,0.3,1), transform 280ms cubic-bezier(0.16,1,0.3,1)",
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Mobile-only: ONE continuous ambient layer behind everything in the
            card. Sits above the card's #181818 and below all content (-z-10 inside
            the card's stacking context), so hero → info → episodes share a single
            colour field with no seam. */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-[1500px] md:hidden"
          style={{ background: mobileAmbientGradient, ...ambientFade(1) }}
        />

        {/* ── Player overlay: portaled to <body> so the modal card's
             transform (scale animation) doesn't break its fixed, full-screen
             positioning — it must cover the whole viewport, not the popup. ── */}
        {playing &&
          createPortal(
            <PlayerOverlay
              title={item?.title || ""}
              streamUrl={streamUrl}
              iframeKey={iframeKey}
              iframeLoaded={iframeLoaded}
              setIframeLoaded={setIframeLoaded}
              reload={() => {
                setIframeKey((k) => k + 1);
                setIframeLoaded(false);
              }}
              close={() => {
                setPlaying(false);
                setFrozenResumeAt(null);
              }}
              isAnime={isAnime}
              provider={provider}
              setProvider={(id) => {
                setProvider(id);
                setIframeKey((k) => k + 1);
                setIframeLoaded(false);
              }}
              animeProvider={animeProvider}
              setAnimeProvider={(id) => {
                setAnimeProvider(id);
                setIframeKey((k) => k + 1);
                setIframeLoaded(false);
              }}
              healthMap={health.forTitle(type, tid)}
              season={season}
              episode={episode}
              dub={dub}
              mediaType={type}
              mediaId={tid}
              imdbId={tmdbQ.data?.external_ids?.imdb_id}
              item={item || undefined}
              episodeTitle={currentEpisodeTitle}
              resumeAt={effectiveResumeAt > 5 ? effectiveResumeAt : undefined}
              canSeek={canSeek}
              onLoadFailure={() => {
                const providers = isAnime ? ANIME_PROVIDERS : PROVIDERS;
                const activeId = isAnime ? animeProvider : provider;
                const currentIndex = providers.findIndex((candidate) => candidate.id === activeId);
                const rotated =
                  currentIndex >= 0
                    ? [...providers.slice(currentIndex + 1), ...providers.slice(0, currentIndex)]
                    : providers;
                if (rotated.length === 0) return;
                const healthType = isAnime ? "anime" : type;
                const next =
                  rotated.find(
                    (candidate) => health.get(healthType, tid, candidate.id) !== "bad",
                  ) || rotated[0];
                if (isAnime) setAnimeProvider(next.id);
                else setProvider(next.id as ProviderId);
                setIframeKey((k) => k + 1);
                setIframeLoaded(false);
              }}
              nextEpisode={nextEpisodeInfo}
              onNextEpisode={(nextSeason, nextEpisode) => {
                setSeason(nextSeason);
                setEpisode(nextEpisode);
                setFrozenResumeAt(0);
                setIframeKey((k) => k + 1);
                setIframeLoaded(false);
              }}
              onEpisodeChange={(nextSeason, nextEpisode) => {
                setSeason(nextSeason);
                setEpisode(nextEpisode);
                setFrozenResumeAt(0);
                // Don't update URL or navigate - Vidrift handles the playback internally
              }}
            />,
            document.body,
          )}

        {/* Loading state — mirrors the real hero + content shape so the modal
            doesn't flash a big empty panel before the details arrive. */}
        {activeQ.isLoading && !item && (
          <div className="animate-pulse" aria-busy="true" aria-label="Loading details">
            <div className="relative w-full min-h-[65vh] max-h-[600px] overflow-hidden bg-gradient-to-b from-white/[0.10] via-white/[0.04] to-transparent md:h-[72vh] md:min-h-[500px] md:max-h-[680px]">
              <div
                aria-hidden="true"
                className="absolute inset-x-0 top-0 h-full opacity-75"
                style={{
                  background:
                    "radial-gradient(ellipse 90% 70% at 50% 22%, rgba(229,9,20,0.5), rgba(92,35,110,0.28) 42%, transparent 76%)",
                }}
              />
            </div>
            <div className="relative z-10 -mt-24 md:-mt-28 px-4 md:px-8 pb-8 space-y-3">
              <div className="h-8 w-2/3 max-w-md rounded bg-white/20" />
              <div className="h-4 w-40 rounded bg-white/10" />
              <div className="h-3.5 w-full max-w-lg rounded bg-white/10" />
              <div className="h-3.5 w-4/5 max-w-md rounded bg-white/10" />
              <div className="flex flex-wrap items-center gap-2 sm:gap-3 pt-2">
                <div className="h-11 w-32 rounded-[4px] bg-white/25" />
                <div className="h-11 w-36 rounded-[4px] bg-white/10" />
                <div className="h-11 w-11 rounded-full bg-white/10" />
                <div className="h-11 w-11 rounded-full bg-white/10" />
              </div>
            </div>
            <div className="px-4 md:px-8 pb-8 mt-2">
              <div className="h-5 w-36 rounded bg-white/10 mb-3" />
              <div className="flex gap-2 overflow-hidden">
                {Array.from({ length: 4 }).map((_, i) => (
                  <div
                    key={i}
                    className="shrink-0 w-[220px] md:w-[280px] aspect-video rounded-[4px] bg-white/[0.06]"
                  />
                ))}
              </div>
            </div>
            <section className="mx-4 md:mx-8 mb-8 rounded-xl border border-white/10 bg-white/[0.035] p-5 md:p-7">
              <div className="flex items-center gap-3">
                <span className="h-3 w-3 animate-ping rounded-full bg-[#E50914]" />
                <div>
                  <p className="text-sm font-bold text-white/80">Building the title ambience</p>
                  <p className="mt-1 text-xs text-white/45">
                    Artwork and details are loading independently.
                  </p>
                </div>
              </div>
              <div className="mt-5 h-20 rounded-lg bg-gradient-to-r from-[#e50914]/20 via-violet-500/10 to-transparent" />
            </section>
          </div>
        )}

        {/* Error state */}
        {activeQ.isError && (
          <div className="min-h-[400px] flex items-center justify-center text-center px-6">
            <div>
              <p className="text-xl font-bold text-white mb-2">Couldn't load details</p>
              <p className="text-sm text-white/60">Try again in a moment.</p>
              <button
                onClick={handleClose}
                className="mt-4 px-4 py-2 bg-[#E50914] rounded text-sm font-bold"
              >
                Close
              </button>
            </div>
          </div>
        )}

        {/* Content */}
        {item && (
          <>
            {/* Hero — transparent on mobile so the card's ambient colour shows
                through; the media dissolves into it via the mask below. */}
            <div
              ref={heroRegionRef}
              className="relative h-[68svh] min-h-[460px] max-h-[600px] w-full overflow-hidden bg-transparent md:h-[72vh] md:min-h-[500px] md:max-h-[680px] md:bg-black"
            >
              {/* Media layer (image + trailer + scrims). On mobile the whole layer
                  is masked so it melts into the ambient colour, no hard edge. */}
              <div className="absolute inset-0" style={heroMaskStyle}>
                {heroSrc && (
                  <img
                    key={heroSrc}
                    src={heroSrc}
                    alt=""
                    fetchPriority="high"
                    decoding="async"
                    onError={() => {
                      if (item.backdrop && heroSrc === item.backdrop) setBackdropFailed(true);
                    }}
                    className="absolute inset-0 h-full w-full scale-105 object-cover object-top md:object-center"
                    style={{
                      opacity: heroTrailerOn && heroTrailerKey ? 0 : 1,
                      transition: "opacity 1s",
                    }}
                  />
                )}

                {/* Hero trailer */}
                {trailerAllowed && heroTrailerOn && heroTrailerKey && (
                  <div className="absolute inset-0 overflow-hidden pointer-events-none">
                    <iframe
                      ref={heroFrameRef}
                      src={`https://www.youtube.com/embed/${heroTrailerKey}?autoplay=1&mute=1&controls=0&modestbranding=1&showinfo=0&rel=0&iv_load_policy=3&playsinline=1&start=5&disablekb=1&fs=0&enablejsapi=1&loop=1&playlist=${heroTrailerKey}&origin=${typeof window !== "undefined" ? encodeURIComponent(window.location.origin) : ""}`}
                      title="Trailer"
                      allow="autoplay; encrypted-media"
                      className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2"
                      style={{
                        width: "177.78vh",
                        height: "56.25vw",
                        minWidth: "100%",
                        minHeight: "100%",
                        border: 0,
                      }}
                    />
                  </div>
                )}

                {/* Mobile scrim: light, keeps the logo and buttons readable */}
                <div className="absolute inset-0 bg-gradient-to-t from-black/50 via-black/10 to-transparent md:hidden" />

                {/* Desktop gradient overlays (unchanged) */}
                <div className="absolute inset-0 hidden bg-gradient-to-t from-[#181818] via-[#181818]/30 to-transparent md:block" />
                <div className="absolute inset-0 hidden bg-gradient-to-r from-black/80 via-transparent to-transparent md:block" />
              </div>

              {/* Desktop themed vignette — mobile uses the card-level layer instead */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 hidden md:block"
                style={{
                  // Edge-to-edge band, not a centre spot: a wide ellipse for
                  // softness over a full-width linear so the left and right
                  // sides carry the same colour as the middle.
                  background:
                    "radial-gradient(ellipse 165% 85% at 50% 104%, color-mix(in srgb, var(--theme) 58%, transparent) 0%, transparent 74%), linear-gradient(to top, color-mix(in srgb, var(--theme-dim) 42%, transparent) 0%, transparent 84%)",
                  ...ambientFade(0.62),
                }}
              />

              {/* Close + mute. On mobile they get a soft round backing so they
                  stay visible on bright art and clear the notch. */}
              <div className="absolute right-2 top-[calc(0.5rem+env(safe-area-inset-top))] z-20 flex flex-col items-end gap-2 md:right-3 md:top-3 md:gap-1">
                <button
                  onClick={handleClose}
                  className="grid place-items-center rounded-full bg-black/40 p-2 text-white backdrop-blur-md transition hover:scale-110 hover:text-white/80 md:rounded-none md:bg-transparent md:backdrop-blur-none"
                  aria-label="Close"
                >
                  <X size={26} strokeWidth={2.5} />
                </button>
                {heroTrailerOn && heroTrailerKey && (
                  <button
                    onClick={() => setHeroMuted((m) => !m)}
                    aria-label={heroMuted ? "Unmute trailer" : "Mute trailer"}
                    className="grid place-items-center rounded-full bg-black/40 p-2 text-white backdrop-blur-md transition hover:scale-110 hover:text-white/80 md:rounded-none md:bg-transparent md:backdrop-blur-none"
                  >
                    {heroMuted ? <VolumeXIcon size={26} /> : <Volume2Icon size={26} />}
                  </button>
                )}
              </div>

              {/* Title + Action buttons at bottom of hero. */}
              <div className="absolute bottom-0 left-0 right-0 z-10 px-4 pb-4 pt-2 md:px-12 md:pb-6 md:pt-6">
                {!isAnime && data?.tagline && (
                  <p className="mb-1 text-sm italic text-white/75 md:text-xs">
                    &ldquo;{data.tagline}&rdquo;
                  </p>
                )}
                {logoUrl ? (
                  <img
                    src={logoUrl}
                    alt={item.title}
                    className="mb-4 max-h-[72px] max-w-[70%] object-contain object-left drop-shadow-2xl md:mb-3 md:max-h-28"
                  />
                ) : (
                  <h2
                    className="mb-4 line-clamp-2 text-2xl font-bold leading-[0.95] drop-shadow-2xl md:mb-3 md:text-4xl"
                    style={{
                      fontFamily:
                        '"League Spartan Variable", "Inter Variable", system-ui, sans-serif',
                      fontWeight: 700,
                    }}
                  >
                    {item.title}
                  </h2>
                )}

                {/* Play stays first in the mobile action row; remaining actions wrap as needed. */}
                <div className="flex flex-row flex-wrap items-center gap-2 md:flex-nowrap md:gap-3">
                  {hasResume ? (
                    <button
                      onClick={() => onPlay()}
                      className="flex h-16 w-[280px] max-w-[calc(100vw-32px)] min-w-0 flex-none items-center justify-center gap-2 overflow-hidden rounded-xl bg-[#E50914] px-6 text-lg font-bold text-white transition active:scale-[0.98] md:h-auto md:w-auto md:max-w-[340px] md:gap-2.5 md:px-9 md:py-3 md:shadow-md md:text-lg"
                    >
                      <RotateCcw size={22} className="shrink-0 md:size-5" />
                      <span className="min-w-0 truncate">{playLabel}</span>
                    </button>
                  ) : (
                    <button
                      onClick={() => onPlay()}
                      className="flex h-16 w-[280px] max-w-[calc(100vw-32px)] min-w-0 flex-none items-center justify-center gap-2 overflow-hidden rounded-xl bg-white px-6 text-lg font-bold text-black transition active:scale-[0.98] md:h-auto md:w-auto md:max-w-[340px] md:gap-2.5 md:px-9 md:py-3 md:text-lg"
                    >
                      <Play size={22} className="shrink-0 fill-black md:size-5" />
                      <span className="min-w-0 truncate">{playLabel}</span>
                    </button>
                  )}

                  <div className="contents">
                    <button
                      onClick={() => item && setInWatchlist(item, !inList)}
                      className={heroCircleBtn}
                      style={heroCircleStyle}
                      aria-label={inList ? "Remove from My List" : "Add to My List"}
                    >
                      {inList ? (
                        <Check size={32} strokeWidth={2.5} />
                      ) : (
                        <Plus size={34} strokeWidth={2.5} />
                      )}
                    </button>

                    {item && (
                      <button
                        ref={collectionBtnRef}
                        type="button"
                        onClick={() => setCollectionPickerOpen((open) => !open)}
                        className={heroCircleBtn}
                        style={heroCircleStyle}
                        aria-haspopup="menu"
                        aria-expanded={collectionPickerOpen}
                        aria-label="Add to collection"
                        title="Add to collection"
                      >
                        <ListPlus size={32} strokeWidth={2.25} />
                      </button>
                    )}

                    {finishPlannerActive && item && (
                      <button
                        type="button"
                        onClick={() => requestFinishPlanner(item)}
                        className="inline-flex h-11 items-center gap-2 rounded-lg bg-[#2d2d2d] px-4 text-sm font-bold text-white transition hover:bg-[#3a3a3a] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
                      >
                        <CalendarClock size={18} />
                        <span>Plan to finish</span>
                      </button>
                    )}

                    <button
                      onClick={() => {
                        setDownloadTarget(null);
                        setDownloadOpen(true);
                      }}
                      className={heroCircleBtn}
                      style={heroCircleStyle}
                      aria-label="Download"
                    >
                      <Download size={32} strokeWidth={2.25} />
                    </button>

                    {/* Conjoined reaction — like + dislike in one button */}
                    <div className="relative">
                      <button
                        onClick={() => setDislikeOpen((o) => !o)}
                        className={`${heroCircleBtn} ${
                          reaction.disliked
                            ? dislikeKind === "disgust"
                              ? "text-red-400"
                              : "text-red-500"
                            : isLiked
                              ? "text-[#E50914]"
                              : "text-white/80 hover:text-white"
                        }`}
                        style={heroCircleStyle}
                        aria-label="Rate this title"
                        aria-expanded={dislikeOpen}
                        title="Like or dislike"
                      >
                        <span className="flex items-center gap-0">
                          {reaction.disliked ? (
                            dislikeKind === "disgust" ? (
                              <Angry size={24} strokeWidth={2.75} className="text-red-400" />
                            ) : (
                              <ThumbsDown
                                size={24}
                                strokeWidth={2.75}
                                className="fill-red-500 text-red-500"
                              />
                            )
                          ) : isLiked ? (
                            likeKind === "fire" ? (
                              <Flame
                                size={24}
                                strokeWidth={2.75}
                                className="fill-[#E50914] text-[#E50914]"
                              />
                            ) : (
                              <ThumbsUp
                                size={24}
                                strokeWidth={2.75}
                                className="fill-[#E50914] text-[#E50914]"
                              />
                            )
                          ) : (
                            <>
                              <ThumbsUp size={24} strokeWidth={2.75} />
                              <ThumbsDown
                                size={24}
                                strokeWidth={2.75}
                                className="-ml-1 text-white"
                              />
                            </>
                          )}
                        </span>
                      </button>
                      {dislikeOpen && (
                        <>
                          <div
                            className="fixed inset-0 z-[250]"
                            onClick={() => setDislikeOpen(false)}
                          />
                          <div
                            role="menu"
                            className="absolute left-0 translate-x-0 -top-[68px] flex items-center gap-1 bg-[#262626] border border-white/15 rounded-full p-1.5 shadow-2xl z-[260]"
                          >
                            <button
                              onClick={() => {
                                item && reaction.like(item, "thumb");
                                setDislikeOpen(false);
                              }}
                              title="Like"
                              aria-label="Like"
                              className={`grid place-items-center aspect-square w-9 h-9 !min-h-0 !min-w-0 rounded-full transition ${likeKind === "thumb" && !reaction.disliked ? "bg-[#E50914] text-white" : "hover:bg-white/10 text-white"}`}
                            >
                              <ThumbsUp size={14} />
                            </button>
                            <button
                              onClick={() => {
                                item && reaction.like(item, "fire");
                                setDislikeOpen(false);
                              }}
                              title="Love it"
                              aria-label="Love it"
                              className={`grid place-items-center aspect-square w-9 h-9 !min-h-0 !min-w-0 rounded-full transition ${likeKind === "fire" && !reaction.disliked ? "bg-orange-500 text-white" : "hover:bg-white/10 text-orange-300"}`}
                            >
                              <Flame size={14} />
                            </button>
                            <button
                              onClick={() => {
                                item && reaction.dislike(item, "normal");
                                setDislikeOpen(false);
                              }}
                              title="Dislike"
                              aria-label="Dislike"
                              className={`grid place-items-center aspect-square w-9 h-9 !min-h-0 !min-w-0 rounded-full transition ${dislikeKind === "normal" ? "bg-red-500 text-white" : "hover:bg-white/10 text-white"}`}
                            >
                              <ThumbsDown size={14} />
                            </button>
                            <button
                              onClick={() => {
                                item && reaction.dislike(item, "disgust");
                                setDislikeOpen(false);
                              }}
                              title="Disgust"
                              aria-label="Disgust"
                              className={`grid place-items-center aspect-square w-9 h-9 !min-h-0 !min-w-0 rounded-full transition ${dislikeKind === "disgust" ? "bg-red-700 text-white" : "hover:bg-white/10 text-red-300"}`}
                            >
                              <Angry size={14} />
                            </button>
                          </div>
                        </>
                      )}
                    </div>

                    {/* Status selector */}
                    {item && (
                      <div className="min-w-0">
                        <WatchStatusSelector
                          item={item}
                          size="sm"
                          ambient
                          totalEpisodes={isTv ? totalEpisodes : isAnime ? animeEpisodes : undefined}
                          seasons={isTv ? seasons : undefined}
                        />
                      </div>
                    )}
                  </div>
                </div>

                {hasResume && (
                  <div className="mt-3 h-[3px] w-full max-w-[420px] rounded-full bg-white/25 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-[#E50914] transition-[width] duration-300"
                      style={{ width: `${resumePercent}%` }}
                    />
                  </div>
                )}
              </div>
            </div>

            {!data && activeQ.isLoading ? (
              <TitleInfoSkeleton />
            ) : (
              /* ── INFO: metadata + overview (left) · cast / genres (right) ── */
              <section className="relative isolate px-4 md:px-12 pt-4 pb-6 grid grid-cols-1 md:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] gap-x-10 gap-y-4 text-sm">
                {/* Desktop only: ambient light continued from the hero above. On
                  mobile the card-level layer already covers this area, and a second
                  layer starting here is what used to draw the visible seam. */}
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 -z-10 hidden md:block"
                  style={{
                    background:
                      "linear-gradient(to bottom, color-mix(in srgb, var(--theme) 50%, transparent) 0%, color-mix(in srgb, var(--theme-dim) 40%, transparent) 55%, transparent 100%)",
                    ...ambientFade(0.5),
                  }}
                />
                <div className="space-y-3">
                  {/* Metadata line */}
                  <div className="flex items-center gap-3 text-base md:text-lg font-semibold text-white/90 flex-wrap">
                    {matchPct >= 70 && (
                      <span
                        style={{
                          fontFamily: '"Inter Variable", system-ui, sans-serif',
                        }}
                        className="flex flex-wrap items-center gap-x-1 gap-y-0.5 font-bold text-lg text-[#E50914]"
                      >
                        <img
                          src="/assets/icon-64.png"
                          alt="WatchWave"
                          onError={(e) => {
                            e.currentTarget.style.display = "none";
                          }}
                          className="h-5 w-5 object-contain"
                        />
                        {matchPct}%
                      </span>
                    )}
                    {item.rating != null && item.rating > 0 && (
                      <span className="flex items-center gap-1.5 text-white/80">
                        <span className="flex items-center gap-0.5">
                          <Star
                            size={15}
                            strokeWidth={2.5}
                            className="fill-[#E50914] text-[#E50914]"
                          />
                          {item.rating.toFixed(1)}
                        </span>
                      </span>
                    )}
                    {item.year && <span className="text-white/80">{item.year}</span>}
                    {runtime && <span className="text-white/80">{runtime}</span>}
                  </div>

                  <div>
                    <p
                      className={`text-base md:text-[17px] text-white/90 leading-relaxed ${overviewOpen ? "" : "line-clamp-4"}`}
                    >
                      {item.overview}
                    </p>
                    {(item.overview?.length ?? 0) > 320 && (
                      <button
                        type="button"
                        onClick={() => setOverviewOpen((v) => !v)}
                        className="mt-1 text-xs font-bold tracking-wider text-white/60 hover:text-white transition"
                      >
                        {overviewOpen ? "Show less" : "Read more"}
                      </button>
                    )}
                  </div>
                </div>

                {/* Right column — Cast / Genres, same as Netflix */}
                <div className="space-y-3 md:pt-1">
                  {cast.length > 0 && (
                    <p className="text-sm text-white leading-relaxed">
                      <span className="text-white/50">Cast: </span>
                      {cast
                        .slice(0, 4)
                        .map((c: any) => c.name)
                        .join(", ")}
                      {cast.length > 4 && <span className="text-white/60 italic">, more</span>}
                    </p>
                  )}
                  {genres.length > 0 && (
                    <p className="text-sm text-white leading-relaxed" aria-label="Genres">
                      <span className="text-white/50">Genres: </span>
                      {genres.map((g) => g.name).join(", ")}
                    </p>
                  )}
                  {!isAnime &&
                    (data?.production_companies ?? []).some((p: any) => p?.logo_path) && (
                      <div className="flex flex-wrap gap-2 pt-1" aria-label="Studios">
                        {(data?.production_companies ?? [])
                          .filter((p: any) => p?.logo_path)
                          .slice(0, 4)
                          .map((p: any) => (
                            <span
                              key={p.id ?? p.name}
                              className="flex h-12 w-28 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-white/95 p-2 shadow-sm"
                            >
                              <img
                                src={`https://image.tmdb.org/t/p/w185${p.logo_path}`}
                                alt={p.name}
                                loading="lazy"
                                decoding="async"
                                className="block h-full w-full min-h-0 min-w-0 object-contain"
                              />
                            </span>
                          ))}
                      </div>
                    )}
                </div>
              </section>
            )}

            {/* ── EPISODES (TV) — inline, no tab ── */}
            {isTv && (
              <section className="px-4 pb-4 pt-2 md:px-12">
                <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                  <h3 className="text-2xl font-bold">Episodes</h3>
                  {seasons.length > 0 && (
                    <SeasonSelector
                      seasons={seasons}
                      season={season}
                      onChange={(n) => setSeason(n)}
                      theme={animated}
                    />
                  )}
                </div>
                {(!data || seasonQ.isLoading) && episodesList.length === 0 ? (
                  <EpisodeListSkeleton count={6} />
                ) : seasonQ.isError && episodesList.length === 0 ? (
                  <div className="flex items-center gap-3 rounded bg-white/5 p-4 text-sm text-white/70">
                    <span>Couldn't load episodes.</span>
                    <button
                      type="button"
                      onClick={() => setEpRetry((n) => n + 1)}
                      className="rounded bg-white px-3 py-1.5 text-xs font-bold text-black hover:bg-white/80"
                    >
                      Retry
                    </button>
                  </div>
                ) : (
                  <div className="border-t border-white/10">
                    {(tvEpsExpanded
                      ? episodesList
                      : episodesList.slice(0, TV_EPISODES_COLLAPSED)
                    ).map((ep: any) => {
                      const n: number = ep.episode_number;
                      const done = storage.isCompleted(type as any, tid, season, n);
                      const hidden = isEpisodeSpoilerHidden(
                        "tv",
                        tid,
                        season,
                        n,
                        spoilerShieldActive,
                      );
                      const airTs = ep.air_date ? new Date(ep.air_date).getTime() : NaN;
                      const isUnreleased = isNaN(airTs) || airTs > Date.now();
                      // Highlight the resume anchor's episode, not the browsed one.
                      const isCurrent =
                        hasResume &&
                        season === (savedProgress?.season ?? -1) &&
                        n === (savedProgress?.episode ?? -1);
                      return (
                        <div key={n} className={`${epRowBase} ${isCurrent ? "bg-[#333]" : ""}`}>
                          <span className={epNumClass(n)}>{n}</span>

                          <button
                            onClick={() => !isUnreleased && onPlay({ season, episode: n })}
                            disabled={isUnreleased}
                            aria-label={`Play episode ${n}${hidden ? "" : ep.name ? `: ${ep.name}` : ""}`}
                            className={epThumbBtn(isUnreleased)}
                          >
                            {hidden ? (
                              <span className="absolute inset-0 grid place-items-center bg-[#222] text-white/60">
                                <EyeOff size={18} />
                              </span>
                            ) : (
                              <EpisodeThumb
                                src={ep.still_path ? img(ep.still_path, "w300") || "" : ""}
                                fallback={heroSrc}
                                label={`E${n}`}
                                alt=""
                              />
                            )}
                            {!isUnreleased && (
                              <span className="absolute inset-0 grid place-items-center bg-black/0 opacity-0 transition group-hover:bg-black/40 group-hover:opacity-100">
                                <span className="grid h-9 w-9 place-items-center rounded-full bg-white text-black">
                                  <Play size={14} className="fill-black" />
                                </span>
                              </span>
                            )}
                            <span
                              className="absolute bottom-0 left-0 h-[3px] bg-[#E50914]"
                              style={{
                                width: done ? "100%" : `${epProgressPct(season, n)}%`,
                              }}
                              aria-hidden="true"
                            />
                          </button>

                          <div className="min-w-0 md:flex-1">
                            <div className="flex items-baseline justify-between gap-3">
                              <h4 className={epTitleClass}>
                                <span className="mr-1.5 text-white/60 md:hidden">{n}.</span>
                                {hidden ? `Episode ${n}` : ep.name}
                              </h4>
                              {ep.runtime ? (
                                <span className="hidden shrink-0 text-sm text-white/70 md:inline">
                                  {ep.runtime}m
                                </span>
                              ) : null}
                            </div>
                            <span className={epStampClass}>
                              {epStamp(season, n, { isTvEp: true, runtimeMins: ep.runtime })}
                            </span>
                            {isUnreleased && ep.air_date && (
                              <span className="mt-1 inline-block rounded border border-white/25 px-1.5 py-0.5 text-[10px] font-bold tracking-wider text-white/70">
                                Airs {new Date(ep.air_date).toLocaleDateString()}
                              </span>
                            )}
                            {hidden ? (
                              <p className="mt-1 text-xs text-white/45">Hidden to avoid spoilers</p>
                            ) : (
                              <>
                                {ep.overview && <p className={epDescDesktop}>{ep.overview}</p>}
                                {ep.overview && <p className={epDescMobile}>{ep.overview}</p>}
                              </>
                            )}
                            {hidden && (
                              <button
                                type="button"
                                aria-label={`Reveal episode ${n}`}
                                onClick={() => revealEpisode("tv", tid, season, n)}
                                className="mt-2 rounded-md bg-[#2d2d2d] px-2.5 py-1 text-[13px] font-bold text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
                              >
                                Reveal
                              </button>
                            )}
                          </div>

                          <div className={epActionsWrap}>
                            {!isUnreleased && (
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setDownloadTarget({ season, episode: n });
                                  setDownloadOpen(true);
                                }}
                                title={`Download S${season}E${n}`}
                                aria-label={`Download season ${season} episode ${n}`}
                                className={`${epIconBtn} text-white/70 hover:text-white`}
                              >
                                <Download className={epActionIconSize} />
                              </button>
                            )}
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                if (!isUnreleased)
                                  storage.toggleCompleted(type as any, tid, season, n);
                              }}
                              disabled={isUnreleased}
                              title={done ? "Mark as not watched" : "Mark as watched"}
                              aria-label={done ? "Mark as not watched" : "Mark as watched"}
                              aria-pressed={done}
                              className={`${epIconBtn} ${
                                isUnreleased
                                  ? "cursor-not-allowed text-white/30"
                                  : done
                                    ? "bg-[#E50914]/20 text-[#E50914]"
                                    : "text-white/70 hover:text-white"
                              }`}
                            >
                              {done ? (
                                <CheckCircle2 className={epActionIconSize} />
                              ) : (
                                <Circle className={epActionIconSize} />
                              )}
                            </button>
                          </div>
                        </div>
                      );
                    })}
                    {episodesList.length > TV_EPISODES_COLLAPSED && (
                      <div className="relative flex items-center justify-center py-3">
                        <button
                          type="button"
                          onClick={() => setTvEpsExpanded((v) => !v)}
                          aria-label={tvEpsExpanded ? "Show fewer episodes" : "Show more episodes"}
                          aria-expanded={tvEpsExpanded}
                          className="grid h-10 w-10 place-items-center rounded-full bg-[#2a2a2a]/70 text-white transition hover:scale-110"
                        >
                          {tvEpsExpanded ? <ChevronUp size={22} /> : <ChevronDown size={22} />}
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </section>
            )}

            {/* ── EPISODES (anime) — inline, no tab ── */}
            {isAnime &&
              (() => {
                if (!data) {
                  return (
                    <section className="px-4 md:px-12 pt-4 pb-4">
                      <h3 className="mb-4 text-2xl font-bold">Episodes</h3>
                      <EpisodeListSkeleton count={5} />
                    </section>
                  );
                }
                const nextAiringEp = (data as any)?.nextAiringEpisode;
                const nextEpNum = nextAiringEp?.episode ?? null;
                function formatAiring(ts: number): string {
                  const d = new Date(ts * 1000);
                  const now = new Date();
                  const diffH = Math.round((d.getTime() - now.getTime()) / 3600000);
                  if (diffH <= 24 && diffH > 0)
                    return `Today ${d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`;
                  if (diffH <= 48)
                    return `Tomorrow ${d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`;
                  return d.toLocaleDateString(undefined, {
                    month: "short",
                    day: "numeric",
                    hour: "2-digit",
                    minute: "2-digit",
                  });
                }
                function formatCountdown(secs: number): string {
                  const d = Math.floor(secs / 86400);
                  const h = Math.floor((secs % 86400) / 3600);
                  const m = Math.floor((secs % 3600) / 60);
                  if (d > 0) return `${d}d ${h}h`;
                  if (h > 0) return `${h}h ${m}m`;
                  return `${m}m`;
                }
                const chunked = animeEpisodes > CHUNK;
                const ranges: { start: number; end: number }[] = [];
                for (let s = 1; s <= animeEpisodes; s += CHUNK) {
                  ranges.push({ start: s, end: Math.min(s + CHUNK - 1, animeEpisodes) });
                }
                const activeRange = ranges.find((r) => r.start === epRangeStart) ||
                  ranges[0] || { start: 1, end: animeEpisodes };
                const visibleEps = chunked
                  ? Array.from(
                      { length: activeRange.end - activeRange.start + 1 },
                      (_, i) => activeRange.start + i,
                    )
                  : Array.from({ length: animeEpisodes }, (_, i) => i + 1);
                return (
                  <section className="px-4 md:px-12 pt-4 pb-4">
                    <div className="flex items-center justify-between gap-3 mb-2 flex-wrap">
                      <div className="flex items-baseline gap-3 flex-wrap">
                        <h3 className="text-2xl font-bold">Episodes</h3>
                        <span className="text-sm text-white/50">{animeEpisodes} episodes</span>
                      </div>
                      <div className="flex items-center gap-3 flex-wrap">
                        <div className="flex gap-1.5">
                          <button
                            onClick={() => setDub(false)}
                            className={`min-h-9 rounded px-4 py-1.5 text-xs font-medium transition ${
                              !dub
                                ? "bg-[#E50914] text-white"
                                : "bg-white/10 hover:bg-white/20 text-white/70 hover:text-white"
                            }`}
                          >
                            Sub
                          </button>
                          <button
                            onClick={() => setDub(true)}
                            className={`min-h-9 rounded px-4 py-1.5 text-xs font-medium transition ${
                              dub
                                ? "bg-[#E50914] text-white"
                                : "bg-white/10 hover:bg-white/20 text-white/70 hover:text-white"
                            }`}
                          >
                            Dub
                          </button>
                        </div>
                        {chunked && (
                          <div className="relative group/range">
                            <select
                              value={activeRange.start}
                              onChange={(e) => setEpRangeStart(Number(e.target.value))}
                              className="appearance-none cursor-pointer rounded-full border border-white/15 bg-white/[0.06] pl-4 pr-10 py-2 text-sm font-semibold text-white/90 shadow-sm backdrop-blur-md outline-none transition-colors duration-150 hover:border-white/35 hover:bg-white/[0.12] hover:text-white focus-visible:border-white focus-visible:ring-2 focus-visible:ring-white/40"
                              aria-label="Episode range"
                            >
                              {ranges.map((r) => (
                                <option
                                  key={r.start}
                                  value={r.start}
                                  className="bg-[#141414] text-white"
                                >
                                  Episodes {r.start}–{r.end}
                                </option>
                              ))}
                            </select>
                            <ChevronDown
                              size={16}
                              strokeWidth={2.5}
                              className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-white/60 transition-colors duration-150 group-hover/range:text-white group-focus-within/range:text-white"
                            />
                          </div>
                        )}
                      </div>
                    </div>
                    {nextAiringEp?.airingAt && (
                      <span className="mb-3 inline-block text-[10px] font-bold tracking-wider text-white/70 border border-white/25 rounded px-1.5 py-0.5">
                        Next: EP {nextEpNum} — {formatAiring(nextAiringEp.airingAt)}
                        {typeof nextAiringEp.timeUntilAiring === "number"
                          ? ` (${formatCountdown(nextAiringEp.timeUntilAiring)})`
                          : ""}
                      </span>
                    )}
                    <div className="border-t border-white/10">
                      {visibleEps.map((epNum) => {
                        const done = storage.isCompleted("anime", tid, 0, epNum);
                        const isUnreleased = nextEpNum !== null && epNum >= nextEpNum;
                        // Highlight the resume anchor's episode, not the browsed one.
                        const isCurrent = hasResume && epNum === (savedProgress?.episode ?? -1);
                        const streamEntry = anilistEpisodeMap.get(epNum);
                        const tmdbEp = tmdbAnime?.episodes.get(epNum);
                        const malEpisode = malEpisodesQ.data?.find(
                          (entry: any) => entry.mal_id === epNum,
                        );
                        const malExtra = malExtraCache.get(`${malId}:${epNum}`);
                        const epTitle =
                          tmdbEp?.name ||
                          streamEntry?.title ||
                          malEpisode?.title ||
                          `Episode ${epNum}`;
                        const epThumb =
                          tmdbEp?.still || streamEntry?.thumbnail || malExtra?.thumbnail || "";
                        const epDesc = tmdbEp?.overview || malExtra?.synopsis || "";
                        const hidden = isEpisodeSpoilerHidden(
                          "anime",
                          tid,
                          0,
                          epNum,
                          spoilerShieldActive,
                        );
                        const showDesc = !isUnreleased && !!epDesc && !hidden;
                        return (
                          <div
                            key={epNum}
                            className={`${epRowBase} ${isCurrent ? "bg-[#333]" : ""}`}
                          >
                            <span className={epNumClass(epNum)}>{epNum}</span>

                            <button
                              onClick={() => !isUnreleased && onPlay({ episode: epNum })}
                              disabled={isUnreleased}
                              aria-label={`Play episode ${epNum}${hidden ? "" : `: ${epTitle}`}`}
                              className={epThumbBtn(isUnreleased)}
                            >
                              <span
                                className={
                                  extrasLoading || tmdbPending
                                    ? "contents [&>div]:animate-pulse"
                                    : "contents"
                                }
                              >
                                {hidden ? (
                                  <span className="absolute inset-0 grid place-items-center bg-[#222] text-white/60">
                                    <EyeOff size={18} />
                                  </span>
                                ) : (
                                  <EpisodeThumb
                                    src={epThumb}
                                    fallback={heroSrc}
                                    label={`E${epNum}`}
                                    alt={epTitle}
                                  />
                                )}
                              </span>
                              {!isUnreleased && (
                                <span className="absolute inset-0 grid place-items-center bg-black/0 opacity-0 transition group-hover:bg-black/40 group-hover:opacity-100">
                                  <span className="grid h-9 w-9 place-items-center rounded-full bg-white text-black">
                                    <Play size={14} className="fill-black" />
                                  </span>
                                </span>
                              )}
                              <span
                                className="absolute bottom-0 left-0 h-[3px] bg-[#E50914]"
                                style={{
                                  width: done ? "100%" : `${epProgressPct(0, epNum)}%`,
                                }}
                                aria-hidden="true"
                              />
                            </button>

                            <div className="min-w-0 md:flex-1">
                              <h4 className={epTitleClass}>
                                <span className="mr-1.5 text-white/60 md:hidden">{epNum}.</span>
                                {hidden ? `Episode ${epNum}` : epTitle}
                              </h4>
                              <span className={epStampClass}>
                                {epStamp(0, epNum, { isTvEp: false })}
                              </span>
                              {isUnreleased && nextAiringEp?.airingAt && epNum === nextEpNum && (
                                <span className="mt-1 inline-block rounded border border-white/25 px-1.5 py-0.5 text-[10px] font-bold tracking-wider text-white/70">
                                  Airs {formatAiring(nextAiringEp.airingAt)}
                                  {typeof nextAiringEp.timeUntilAiring === "number"
                                    ? ` — ${formatCountdown(nextAiringEp.timeUntilAiring)}`
                                    : ""}
                                </span>
                              )}
                              {isUnreleased && epNum !== nextEpNum && (
                                <span className="mt-1 block text-[11px] text-white/50">
                                  Not yet released
                                </span>
                              )}
                              {hidden ? (
                                <p className="mt-1 text-xs text-white/45">
                                  Hidden to avoid spoilers
                                </p>
                              ) : (
                                <>
                                  {showDesc && <p className={epDescDesktop}>{epDesc}</p>}
                                  {showDesc && <p className={epDescMobile}>{epDesc}</p>}
                                </>
                              )}
                              {hidden && (
                                <button
                                  type="button"
                                  aria-label={`Reveal episode ${epNum}`}
                                  onClick={() => revealEpisode("anime", tid, 0, epNum)}
                                  className="mt-2 rounded-md bg-[#2d2d2d] px-2.5 py-1 text-[13px] font-bold text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
                                >
                                  Reveal
                                </button>
                              )}
                            </div>

                            <div className={epActionsWrap}>
                              {!isUnreleased && (
                                <button
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setDownloadTarget({ episode: epNum });
                                    setDownloadOpen(true);
                                  }}
                                  title={`Download episode ${epNum}`}
                                  aria-label={`Download episode ${epNum}`}
                                  className={`${epIconBtn} text-white/70 hover:text-white`}
                                >
                                  <Download className={epActionIconSize} />
                                </button>
                              )}
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  if (!isUnreleased)
                                    storage.toggleCompleted("anime", tid, 0, epNum);
                                }}
                                disabled={isUnreleased}
                                title={done ? "Mark as not watched" : "Mark as watched"}
                                aria-label={done ? "Mark as not watched" : "Mark as watched"}
                                aria-pressed={done}
                                className={`${epIconBtn} ${
                                  isUnreleased
                                    ? "cursor-not-allowed text-white/30"
                                    : done
                                      ? "bg-[#E50914]/20 text-[#E50914]"
                                      : "text-white/70 hover:text-white"
                                }`}
                              >
                                {done ? (
                                  <CheckCircle2 className={epActionIconSize} />
                                ) : (
                                  <Circle className={epActionIconSize} />
                                )}
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </section>
                );
              })()}

            {/* ── COLLECTION ── */}
            {collection && (collectionQ.data?.length ?? 0) > 1 && (
              <Row title={collection.name} items={collectionQ.data!} big moreLike />
            )}

            {/* ── TRAILERS & MORE ── */}
            {trailerQ.data && (
              <section className="px-4 md:px-12 pt-6 pb-4">
                <h3 className="text-2xl font-bold mb-4">Trailers &amp; More</h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {[trailerQ.data.key, ...(trailerQ.data.alternates ?? [])].map(
                    (key: string, idx: number) => {
                      const label = idx === 0 ? "Main Trailer" : `Trailer ${idx + 1}`;
                      return (
                        <button
                          key={key}
                          type="button"
                          onClick={() => setTrailerPopup({ key, label })}
                          className="group text-left cursor-pointer"
                        >
                          <div className="aspect-video rounded-md overflow-hidden bg-black/40 relative">
                            <img
                              src={`https://img.youtube.com/vi/${key}/hqdefault.jpg`}
                              alt=""
                              loading="lazy"
                              decoding="async"
                              className="w-full h-full object-cover group-hover:scale-105 transition"
                            />
                            <div className="absolute inset-0 bg-black/30 grid place-items-center">
                              <span className="w-9 h-9 sm:w-10 sm:h-10 grid place-items-center rounded-full bg-black/50">
                                <Play className="fill-white" size={16} />
                              </span>
                            </div>
                            <span className="absolute top-1.5 left-1.5 text-[11px] md:text-[10px] bg-black/70 px-1.5 py-0.5 rounded tracking-wider">
                              Trailer
                            </span>
                          </div>
                          <p className="mt-1.5 text-sm md:text-xs font-semibold line-clamp-1">
                            {label}
                          </p>
                        </button>
                      );
                    },
                  )}
                </div>
              </section>
            )}

            {/* ── MORE LIKE THIS ── */}
            {recs.length > 0 && (
              <Row title="More Like This" items={recs.slice(0, 15)} big moreLike />
            )}

            {/* ── ABOUT ── */}
            <section className="px-4 md:px-12 pt-8 pb-12">
              <h3 className="text-2xl mb-4">
                <span className="font-normal">About </span>
                <span className="font-bold">{item.title}</span>
              </h3>
              <div className="space-y-2.5 text-sm text-white/90">
                {isAnime && (
                  <>
                    {Array.isArray(data?.studios) && data.studios.length > 0 && (
                      <div>
                        <span className="text-white/50">Studios: </span>
                        {data.studios.slice(0, 4).join(", ")}
                      </div>
                    )}
                    {data?.format && (
                      <div>
                        <span className="text-white/50">Format: </span>
                        {data.format}
                      </div>
                    )}
                    {data?.status && (
                      <div>
                        <span className="text-white/50">Status: </span>
                        {String(data.status).replace(/_/g, " ")}
                      </div>
                    )}
                    {animeTotal > 0 && (
                      <div>
                        <span className="text-white/50">Episodes: </span>
                        {animeTotal}
                      </div>
                    )}
                    {typeof data?.duration === "number" && data.duration > 0 && (
                      <div>
                        <span className="text-white/50">Episode length: </span>
                        {data.duration} min
                      </div>
                    )}
                  </>
                )}

                {/* Director/Writers for TV/Movie */}
                {!isAnime && (
                  <>
                    {data?.credits?.crew?.filter((c: any) => c.job === "Director").length > 0 && (
                      <p>
                        <span className="text-white/50">Director: </span>
                        {data?.credits?.crew
                          .filter((c: any) => c.job === "Director")
                          .slice(0, 2)
                          .map((d: any) => d.name)
                          .join(", ")}
                      </p>
                    )}
                    {data?.credits?.crew?.filter((c: any) =>
                      ["Screenplay", "Writer"].includes(c.job),
                    ).length > 0 && (
                      <p>
                        <span className="text-white/50">Writers: </span>
                        {data?.credits?.crew
                          .filter((c: any) => ["Screenplay", "Writer"].includes(c.job))
                          .slice(0, 3)
                          .map((w: any) => w.name)
                          .join(", ")}
                      </p>
                    )}
                    {data?.production_companies?.length > 0 && (
                      <p>
                        <span className="text-white/50">Studios: </span>
                        {data.production_companies
                          .slice(0, 4)
                          .map((p: any) => p.name)
                          .join(", ")}
                      </p>
                    )}
                  </>
                )}

                {cast.length > 0 && (
                  <p>
                    <span className="text-white/50">Cast: </span>
                    {cast
                      .slice(0, 8)
                      .map((c: any) => c.name)
                      .join(", ")}
                    {cast.length > 8 && <span className="text-white/60 italic">, more</span>}
                  </p>
                )}
                {genres.length > 0 && (
                  <p>
                    <span className="text-white/50">Genres: </span>
                    {genres.map((g) => g.name).join(", ")}
                  </p>
                )}
              </div>
            </section>
          </>
        )}
      </div>
    </div>
  );

  return (
    <>
      {createPortal(backdrop, document.body)}
      <Dialog open={!!trailerPopup} onOpenChange={(o) => !o && setTrailerPopup(null)}>
        <DialogContent
          overlayClassName="z-[270]"
          aria-describedby={undefined}
          // Focus the popup, not the video: key presses inside the iframe never reach us.
          onOpenAutoFocus={(e) => {
            e.preventDefault();
            (e.currentTarget as HTMLElement).focus();
          }}
          className="z-[271] block w-[min(calc(100vw-1rem),calc((100dvh-4rem)*16/9))] max-w-5xl border-white/10 bg-black p-0 [&>button]:right-2 [&>button]:top-2 [&>button]:p-2"
        >
          <DialogTitle className="flex h-12 items-center px-4 text-sm font-semibold text-white">
            {trailerPopup?.label}
          </DialogTitle>
          {trailerPopup && (
            <iframe
              src={`https://www.youtube.com/embed/${trailerPopup.key}?autoplay=1&controls=1&playsinline=1&rel=0`}
              title={trailerPopup.label}
              allow="autoplay; fullscreen; encrypted-media; picture-in-picture"
              allowFullScreen
              referrerPolicy="strict-origin-when-cross-origin"
              className="aspect-video w-full border-0"
            />
          )}
        </DialogContent>
      </Dialog>
      <DownloadModal
        open={downloadOpen}
        onClose={() => setDownloadOpen(false)}
        mediaType={type as "movie" | "tv" | "anime"}
        tmdbId={tid}
        animeId={isAnime ? tid : undefined}
        title={item?.title || ""}
        season={dlSeason}
        episode={dlEpisode}
      />
      <CollectionPicker
        item={item}
        open={collectionPickerOpen}
        onOpenChange={setCollectionPickerOpen}
        anchorRef={collectionBtnRef}
      />
    </>
  );
});

// Simple icon wrappers for mute/unmute
function VolumeXIcon({ size = 18 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.75"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
      <line x1="22" y1="9" x2="16" y2="15" />
      <line x1="16" y1="9" x2="22" y2="15" />
    </svg>
  );
}

function Volume2Icon({ size = 18 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.75"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
      <path d="M19.07 4.93a10 10 0 0 1 0 14.14M15.54 8.46a5 5 0 0 1 0 7.07" />
    </svg>
  );
}

// ─── Exported wrapper that reads context ─────────────────────
export function TitleModal() {
  const { active } = useTitleModalState();
  const { close } = useTitleModalActions();
  if (!active) return null;
  const isMobileFlag = typeof window !== "undefined" && window.innerWidth < 768;
  return (
    <TitleModalInner
      key={active.requestId}
      type={active.type}
      id={active.id}
      originRect={active.originRect}
      resume={active.resume}
      requestId={active.requestId}
      resumeEp={active.resumeEp}
      initialItem={active.initialItem}
      onClose={close}
      skipWarp={active.skipWarp}
      isMobile={isMobileFlag}
    />
  );
}
