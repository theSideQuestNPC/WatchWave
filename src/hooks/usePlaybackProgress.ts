// Unified cross-provider playback progress tracking.
// - Single window "message" listener normalizes payloads to
// { currentTime, duration, provider }.
// - Debounces recordProgress writes to ≤ 1/8s during playback.
// - Flushes final write on pause / unmount / beforeunload / tab hide.
// - Uses IntroDB credit timestamps for completion, with provider-ended events
//   as a fallback when no timestamp is available.
//
// Extends — does not rewrite — the existing VidLink VIDLINK_DATA path.
import { useEffect, useRef } from "react";
import { api, type MediaItem, type MediaType } from "@/lib/api";
import { recordProgress } from "@/lib/progress";
import { queueSimklScrobble } from "@/lib/simklPlayback";
import { queueTraktScrobble } from "@/lib/traktPlayback";
import { getOutroCompletionTime, hasReachedFallbackCompletion } from "@/lib/playbackCompletion";
import { parseVidriftProgressMessage } from "@/lib/vidriftMessages";

const WRITE_INTERVAL_MS = 8000;

interface Normalized {
  currentTime: number;
  duration: number;
  event?: "time" | "pause" | "complete";
}

// Parse any known provider message shape into a normalized event.
// Return null when the message isn't a progress update we recognize.
export function parseProviderMessage(data: unknown): Normalized | null {
  if (!data || typeof data !== "object") return null;
  const vidriftMessage = parseVidriftProgressMessage(data);
  if (vidriftMessage) return vidriftMessage;
  const d = data as Record<string, any>;

  // Provider player events
  if (d.type === "PLAYER_EVENT" && d.data?.event === "playerstatus") {
    const currentTime = Number(d.data.currentTime);
    const duration = Number(d.data.duration);
    const { playing } = d.data;
    if (Number.isFinite(currentTime) && Number.isFinite(duration) && duration > 0) {
      return {
        currentTime,
        duration,
        event: playing ? "time" : "pause",
      };
    }
  }

  // Bingr may emit status fields at the top level instead of under data.
  if (d.type === "PLAYER_EVENT") {
    const currentTime = Number(d.currentTime);
    const duration = Number(d.duration);
    if (Number.isFinite(currentTime) && Number.isFinite(duration) && duration > 0) {
      return {
        currentTime,
        duration,
        event: d.status === "paused" || d.playing === false ? "pause" : "time",
      };
    }
  }

  // Zoryva player events
  if (d.type === "ZORYVA_PLAYER_EVENT" && d.data) {
    const { event, currentTime, duration } = d.data;
    if (typeof currentTime === "number" && typeof duration === "number" && duration > 0) {
      return {
        currentTime,
        duration,
        event:
          event === "play"
            ? "time"
            : event === "pause"
              ? "pause"
              : event === "ended"
                ? "complete"
                : "time",
      };
    }
  }
  // Zoryva: { type: "timeupdate", currentTime, duration }
  if (
    d.type === "timeupdate" &&
    typeof d.currentTime === "number" &&
    typeof d.duration === "number" &&
    d.duration > 0
  ) {
    return { currentTime: d.currentTime, duration: d.duration, event: "time" };
  }
  // Generic: { currentTime, duration, type: "progress" }
  if (
    d.type === "progress" &&
    typeof d.currentTime === "number" &&
    typeof d.duration === "number" &&
    d.duration > 0
  ) {
    return { currentTime: d.currentTime, duration: d.duration, event: "time" };
  }
  // Generic: { type: "timeupdate", time, duration }
  if (
    d.type === "timeupdate" &&
    typeof d.time === "number" &&
    typeof d.duration === "number" &&
    d.duration > 0
  ) {
    return { currentTime: d.time, duration: d.duration, event: "time" };
  }
  // Generic: { type: "ended" }
  if (d.type === "ended") {
    return { currentTime: 0, duration: 1, event: "complete" };
  }
  // Filmu Player Events
  if (d.type === "FILMU_PLAYER_EVENT" && d.data) {
    const { event, currentTime, duration } = d.data;
    if (typeof currentTime === "number" && typeof duration === "number" && duration > 0) {
      return {
        currentTime,
        duration,
        event:
          event === "play"
            ? "time"
            : event === "pause"
              ? "pause"
              : event === "ended"
                ? "complete"
                : "time",
      };
    }
  }

  // Filmu SYNC_HISTORY
  if (d.type === "SYNC_HISTORY" && d.data) {
    const { watched, duration } = d.data;
    if (typeof watched === "number" && typeof duration === "number" && duration > 0) {
      return {
        currentTime: watched,
        duration,
        event: "time",
      };
    }
  }

  // VidSrc / VidCore / Generic PLAYER_EVENT format
  // { type: "PLAYER_EVENT", data: { event, currentTime, duration } }
  if (d.type === "PLAYER_EVENT" && d.data) {
    const { event, currentTime, duration } = d.data;
    if (typeof currentTime === "number" && typeof duration === "number" && duration > 0) {
      return {
        currentTime,
        duration,
        event:
          event === "play"
            ? "time"
            : event === "pause"
              ? "pause"
              : event === "complete" || event === "ended"
                ? "complete"
                : event === "time" || event === "timeupdate"
                  ? "time"
                  : "time",
      };
    }
  }

  // Mediaflow player format
  // { context: 'mediaflowplayer', event: 'timeupdate', value: currentTime }
  if (d.context === "mediaflowplayer" && d.event === "timeupdate" && typeof d.value === "number") {
    // For mediaflow, we need to get duration from elsewhere or assume it's already tracked
    // Return null for now since we need duration info
    return null;
  }

  // Generic timeupdate event
  // { event: "timeupdate", time: currentTime, duration }
  if (
    d.event === "timeupdate" &&
    typeof d.time === "number" &&
    typeof d.duration === "number" &&
    d.duration > 0
  ) {
    return {
      currentTime: d.time,
      duration: d.duration,
      event: "time",
    };
  }

  // MegaPlay / Anikoto: { type: "watching-log", event, currentTime, duration }
  const isWatchingLog = d.type === "watching-log";

  // Various providers set { currentTime, duration } directly or under aliases.
  let currentTime =
    d.currentTime ??
    d.current_time ??
    d.progress ??
    d.watched ??
    d.position ??
    d.time ??
    (d.type === "VIDLINK_DATA" ? d.currentTime : undefined);
  let duration = d.duration ?? d.total_time ?? d.totalTime ?? d.totalDuration;

  // "complete" → treat as full-watched.
  if (isWatchingLog && d.event === "complete" && typeof duration === "number") {
    currentTime = duration;
  }

  // Pause events (some providers emit these separately).
  const isPause =
    d.event === "pause" || (isWatchingLog && d.event === "pause") || d.type === "PLAYER_PAUSE";

  if (
    typeof currentTime !== "number" ||
    typeof duration !== "number" ||
    !(currentTime >= 0) ||
    !(duration > 0)
  ) {
    // Last resort: NFLIX / WatchWave embed and a few mirrors wrap their time
    // payload one or two levels deep under arbitrary keys. Walk the object and
    // pick the first plain { time-ish, duration-ish } pair we can find.
    const found = deepFindTime(data, 0);
    if (!found) return null;
    return { ...normalizeUnits(found.currentTime, found.duration), event: "time" };
  }

  return {
    ...normalizeUnits(currentTime, duration),
    event: isPause ? "pause" : isWatchingLog && d.event === "complete" ? "complete" : "time",
  };
}

/** Some embeds report milliseconds; normalize to seconds. */
function normalizeUnits(
  currentTime: number,
  duration: number,
): { currentTime: number; duration: number } {
  let t = currentTime;
  let dur = duration;
  if (dur > 60 * 60 * 24) {
    // duration in ms
    dur = dur / 1000;
    t = t / 1000;
  } else if (t > dur * 1.5 && t / 1000 <= dur) {
    // only the position is in ms
    t = t / 1000;
  }
  return { currentTime: Math.max(0, Math.min(t, dur)), duration: dur };
}

const TIME_KEYS = [
  "currentTime",
  "current_time",
  "progress",
  "watched",
  "position",
  "time",
  "seconds",
];
const DURATION_KEYS = ["duration", "total_time", "totalTime", "totalDuration", "length", "runtime"];

function deepFindTime(
  node: unknown,
  depth: number,
): { currentTime: number; duration: number } | null {
  if (depth > 3 || !node || typeof node !== "object") return null;
  const obj = node as Record<string, any>;
  const tKey = TIME_KEYS.find((k) => typeof obj[k] === "number");
  const dKey = DURATION_KEYS.find((k) => typeof obj[k] === "number");
  if (tKey && dKey && obj[dKey] > 0) return { currentTime: obj[tKey], duration: obj[dKey] };
  for (const v of Object.values(obj)) {
    const hit = deepFindTime(v, depth + 1);
    if (hit) return hit;
  }
  return null;
}

interface Options {
  item?: MediaItem;
  mediaType: MediaType | string;
  mediaId: number;
  season: number;
  episode: number;
  isAnime: boolean;
  provider: string;
  imdbId?: string;
  userId?: string;
  isTrustedMessage?: (event: MessageEvent) => boolean;
}

export function usePlaybackProgress(opts: Options) {
  const optsRef = useRef(opts);
  optsRef.current = opts;

  // Latest known real progress from provider messages.
  const latestRef = useRef<Normalized | null>(null);
  const lastWriteAtRef = useRef(0);
  const trailingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const gotProviderMsgRef = useRef(false);
  const mountedAtRef = useRef(Date.now());
  const lastMsgAtRef = useRef(0);
  const completedRef = useRef(false);

  useEffect(() => {
    // Capture the episode context AT EFFECT-START. flush() must write under
    // THIS run's season/episode — reading optsRef.current at write time was
    // the bug: when the user clicks another episode (or Up Next advances),
    // optsRef already points at the NEW episode while the OLD run's cleanup
    // flush still holds the old episode's final (near-end) position, so the
    // new episode got instantly marked complete without being watched.
    const runOpts = opts;
    mountedAtRef.current = Date.now();
    gotProviderMsgRef.current = false;
    lastMsgAtRef.current = 0;
    latestRef.current = null;
    lastWriteAtRef.current = 0;
    completedRef.current = false;
    let outroStartAt: number | null = null;
    let outroLookupComplete = false;
    let providerEnded = false;
    let disposed = false;
    let traktStarted = false;
    const abortController = new AbortController();

    const scrobble = (action: "start" | "pause" | "stop", position: number, duration: number) => {
      const { item, userId, imdbId } = runOpts;
      if (!userId || !item || duration <= 0) return;
      const progress = Math.min(100, Math.max(0, (position / duration) * 100));
      queueTraktScrobble({
        userId,
        action,
        mediaType: item.type,
        mediaId: item.id,
        ...(imdbId ? { imdbId } : {}),
        ...(item.type !== "movie" ? { season: Math.max(1, runOpts.season) } : {}),
        ...(item.type !== "movie" ? { episode: Math.max(1, runOpts.episode) } : {}),
        progress,
      });
      const tmdbAnime =
        item.type === "anime" &&
        Array.isArray(item.genre_ids) &&
        item.genre_ids.includes(16) &&
        typeof item.originalLanguage === "string";
      const parsedYear = Number.parseInt(item.year ?? "", 10);
      queueSimklScrobble({
        userId,
        action,
        mediaType: item.type,
        mediaId: item.id,
        ...(imdbId ? { imdbId } : {}),
        ...(item.type !== "anime" || tmdbAnime ? { tmdbId: item.id } : {}),
        ...(item.malId ? { malId: item.malId } : {}),
        title: item.title,
        ...(Number.isInteger(parsedYear) && parsedYear >= 1870 ? { year: parsedYear } : {}),
        ...(item.type !== "movie" ? { season: Math.max(1, runOpts.season) } : {}),
        ...(item.type !== "movie" ? { episode: Math.max(1, runOpts.episode) } : {}),
        progress,
      });
    };

    const flush = (force = false) => {
      const n = latestRef.current;
      if (completedRef.current || (!n && !providerEnded)) return;
      const now = Date.now();
      if (!force && now - lastWriteAtRef.current < WRITE_INTERVAL_MS) return;
      // Identity fields (which episode this position belongs to) come from the
      // captured run options; live metadata (item refetches, provider swaps)
      // can safely come from optsRef since they don't change the storage key.
      const o = runOpts;
      const cur = optsRef.current;
      const s = o.isAnime ? 0 : o.season;
      const e = o.isAnime || o.mediaType === "tv" ? o.episode : 0;
      const pos = Math.floor(n?.currentTime ?? 0);
      const dur = Math.floor(n?.duration ?? 0);
      // When no IntroDB marker is available, finish within the last three minutes.
      const nearEnd =
        outroLookupComplete && outroStartAt === null && hasReachedFallbackCompletion(pos, dur);
      const complete =
        providerEnded ||
        nearEnd ||
        (outroStartAt !== null && (n?.currentTime ?? 0) >= outroStartAt);
      if (runOpts.item) {
        const completionPosition =
          complete && outroStartAt !== null && (n?.currentTime ?? 0) >= outroStartAt
            ? Math.floor(outroStartAt)
            : pos;
        recordProgress(runOpts.item, s, e, completionPosition, dur, runOpts.provider, complete);
      }
      lastWriteAtRef.current = now;
      if (complete) completedRef.current = true;
    };

    const scheduleTrailing = () => {
      if (trailingTimerRef.current) return;
      const wait = Math.max(250, WRITE_INTERVAL_MS - (Date.now() - lastWriteAtRef.current));
      trailingTimerRef.current = setTimeout(() => {
        trailingTimerRef.current = null;
        flush(false);
      }, wait);
    };

    const onMessage = (ev: MessageEvent) => {
      if (optsRef.current.isTrustedMessage && !optsRef.current.isTrustedMessage(ev)) return;
      const n = parseProviderMessage(ev.data);
      if (!n) return;
      if (n.event === "complete") {
        if (n.duration > 30 && n.currentTime >= 0 && n.currentTime <= n.duration + 5) {
          latestRef.current = n;
        }
        const latest = latestRef.current ?? n;
        scrobble("stop", latest.currentTime, latest.duration);
        traktStarted = false;
        if (
          ev.data &&
          typeof ev.data === "object" &&
          (ev.data as Record<string, unknown>).type === "vidrift:ended"
        ) {
          providerEnded = true;
          flush(true);
          return;
        }
        // Without an IntroDB marker, a provider completion signal is accepted
        // only when it is within the fallback window.
        const isNearEnd =
          outroLookupComplete &&
          outroStartAt === null &&
          hasReachedFallbackCompletion(n.currentTime, n.duration);
        const reachedOutro = outroStartAt !== null && n.currentTime >= outroStartAt;
        if (reachedOutro) {
          flush(true);
          return;
        }
        if (isNearEnd) {
          providerEnded = true;
          if (n.duration > 30 && n.currentTime <= n.duration + 5) latestRef.current = n;
          flush(true);
        } else {
          // Not near end - just record the actual position as a time update
          if (n.duration > 30 && n.currentTime >= 0) {
            latestRef.current = n;
            gotProviderMsgRef.current = true;
            lastMsgAtRef.current = Date.now();
            const now = Date.now();
            if (now - lastWriteAtRef.current >= WRITE_INTERVAL_MS) flush(false);
            else scheduleTrailing();
          }
        }
        return;
      }
      // Sanity guard: some mirrors report nonsense (position beyond duration,
      // or a tiny duration). Ignore those instead of corrupting resume time.
      if (!(n.duration > 30) || n.currentTime > n.duration + 5) return;
      gotProviderMsgRef.current = true;
      lastMsgAtRef.current = Date.now();
      latestRef.current = n;
      if (n.event === "pause") {
        if (traktStarted) scrobble("pause", n.currentTime, n.duration);
        traktStarted = false;
      } else if (!traktStarted) {
        scrobble("start", n.currentTime, n.duration);
        traktStarted = true;
      }

      if (outroStartAt !== null && n.currentTime >= outroStartAt) {
        flush(true);
        return;
      }
      if (n.event === "pause") {
        flush(true);
        return;
      }
      // Throttled write path.
      const now = Date.now();
      if (now - lastWriteAtRef.current >= WRITE_INTERVAL_MS) flush(false);
      else scheduleTrailing();
    };

    const onBeforeUnload = () => {
      flush(true);
      if (traktStarted && latestRef.current) {
        scrobble("stop", latestRef.current.currentTime, latestRef.current.duration);
        traktStarted = false;
      }
    };
    const onVisibility = () => {
      if (document.visibilityState === "hidden") {
        flush(true);
        if (traktStarted && latestRef.current) {
          scrobble("pause", latestRef.current.currentTime, latestRef.current.duration);
          traktStarted = false;
        }
      }
    };

    window.addEventListener("message", onMessage);
    window.addEventListener("beforeunload", onBeforeUnload);
    document.addEventListener("visibilitychange", onVisibility);

    const loadOutroStart = async () => {
      const o = runOpts;
      let imdbId = o.imdbId;
      if (!imdbId && o.isAnime && o.item?.title) {
        imdbId = (await api.findImdbIdForAnime(o.item.title, o.item.year)) || undefined;
      }
      if (!imdbId || disposed) {
        outroLookupComplete = true;
        return;
      }

      const params = new URLSearchParams({
        imdb_id: imdbId,
        media_type: o.mediaType === "movie" ? "movie" : o.isAnime ? "anime" : "tv",
      });
      if (o.mediaType !== "movie") {
        params.set("season", String(Math.max(1, o.season)));
        params.set("episode", String(o.episode));
      }

      const response = await fetch(`/api/public/introdb?${params}`, {
        signal: abortController.signal,
      });
      if (!response.ok) {
        console.warn(`[ww] IntroDB segment lookup failed (${response.status}).`);
        outroLookupComplete = true;
        return;
      }
      const data = (await response.json()) as {
        start_sec?: unknown;
        outro?: { start_sec?: unknown } | null;
      };
      const segmentStart = Number(o.mediaType === "movie" ? data.start_sec : data.outro?.start_sec);
      const completionTime = getOutroCompletionTime(segmentStart);
      if (disposed) return;
      outroLookupComplete = true;
      if (completionTime === null) return;

      outroStartAt = completionTime;
      if ((latestRef.current?.currentTime ?? 0) >= outroStartAt) flush(true);
    };
    void loadOutroStart().catch((error: unknown) => {
      if (!disposed) {
        console.warn("[ww] IntroDB segment lookup failed.", error);
        outroLookupComplete = true;
      }
    });

    return () => {
      disposed = true;
      if (traktStarted && latestRef.current) {
        scrobble("stop", latestRef.current.currentTime, latestRef.current.duration);
        traktStarted = false;
      }
      abortController.abort();
      window.removeEventListener("message", onMessage);
      window.removeEventListener("beforeunload", onBeforeUnload);
      document.removeEventListener("visibilitychange", onVisibility);

      if (trailingTimerRef.current) {
        clearTimeout(trailingTimerRef.current);
        trailingTimerRef.current = null;
      }
      // Final flush on unmount.
      flush(true);
    };
    // Reset the whole listener when the episode/media context changes so
    // the last-known position from a different episode can't leak across.
  }, [
    opts.mediaId,
    opts.mediaType,
    opts.season,
    opts.episode,
    opts.isAnime,
    opts.imdbId,
    opts.userId,
  ]);
}
