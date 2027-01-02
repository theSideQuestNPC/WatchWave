// Clean Vidrift surface; progress and resume stay invisible to the viewer.
import { useEffect, useRef, useState } from "react";
import { type ProviderId, type MediaItem } from "@/lib/api";
import { usePlaybackProgress, parseProviderMessage } from "@/hooks/usePlaybackProgress";
import { markPlayerOpen } from "@/lib/adGuard";
import { Loader2 } from "lucide-react";
import { isAndroidApp, isNativeApp, usePlayerPreferences } from "@/lib/playerPreferences";
import { useAuth } from "@/lib/authContext";
import { isVidriftNextupPlay } from "@/lib/vidriftMessages";
import { withVidriftInterface } from "@/lib/vidriftInterface";
import {
  watchVidriftLoad,
  nextVidriftHostStep,
  readPreferredVidriftHost,
  rememberVidriftHost,
  vidriftHostOrder,
  withVidriftHost,
} from "@/lib/vidriftHosts";

type Health = "ok" | "bad" | undefined;
type NextEpisodeInfo = {
  season: number;
  episode: number;
  name: string;
  overview: string;
  rating: number;
  thumb: string;
  released?: boolean;
};
interface Props {
  title: string;
  streamUrl: string;
  iframeKey: number;
  iframeLoaded: boolean;
  setIframeLoaded: (v: boolean) => void;
  reload: () => void;
  close: () => void;
  isAnime: boolean;
  provider: ProviderId;
  setProvider: (id: ProviderId) => void;
  animeProvider: string;
  setAnimeProvider: (id: string) => void;
  healthMap: Record<string, Health>;
  season: number;
  episode: number;
  dub: boolean;
  // needed to save progress against the right key
  mediaType: string;
  mediaId: number;
  imdbId?: string;
  item?: MediaItem;
  /** The current episode's own name, for TV/anime — Discord presence shows it. */
  episodeTitle?: string;
  resumeAt?: number;
  canSeek?: boolean;
  /** Optional: called once when the current source fails to load within the
   *  timeout window, so the parent can auto-fall-back to the next provider. */
  onLoadFailure?: () => void;
  /** Called when vidrift auto-next fires so parent can advance the episode. */
  onNextEpisode?: (season: number, episode: number) => void;
  /** Called when a Vidrift in-player episode selection changes the episode. */
  onEpisodeChange?: (season: number, episode: number) => void;
  nextEpisode?: NextEpisodeInfo;
}

export function PlayerOverlay({
  title,
  streamUrl,
  iframeKey,
  setIframeLoaded,
  mediaType,
  mediaId,
  season,
  episode,
  isAnime,
  dub,
  item,
  imdbId,
  resumeAt,
  nextEpisode,
  onNextEpisode,
  onEpisodeChange,
  episodeTitle,
  close,
}: Props) {
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const frameSession = useRef<{ identity: string; url: string } | null>(null);
  const [loadedIdentity, setLoadedIdentity] = useState<string | null>(null);
  const { preferences } = usePlayerPreferences();
  // Retry stalled loads, not loaded players waiting for the viewer to press Play.
  const hostOrder = useRef<string[] | null>(null);
  hostOrder.current ??= vidriftHostOrder(
    typeof window === "undefined" ? null : readPreferredVidriftHost(),
  );
  const hosts = hostOrder.current;
  const [hostStep, setHostStep] = useState(0);
  const [attempt, setAttempt] = useState(0);
  const [aliveIdentity, setAliveIdentity] = useState<string | null>(null);
  const [failedIdentity, setFailedIdentity] = useState<string | null>(null);
  const identity = `${mediaType}-${mediaId}-${dub}-${iframeKey}-${preferences.autoplay}-${preferences.muted}-${preferences.hiddenControls.join(",")}-${hostStep}-${attempt}`;
  const isAlive = aliveIdentity === identity;
  const hasFailed = failedIdentity === identity && !isAlive;
  const isFrameLoaded = loadedIdentity === identity;
  // Vidrift changes episodes internally. Do not replace its iframe on each report.
  if (frameSession.current?.identity !== identity) {
    // Vidrift-native Back arrow (exit=1 -> vidrift:exit); the interface
    // helper applies the requested scale, font, casing, and download button.
    const u = new URL(withVidriftHost(streamUrl, hosts[hostStep]));
    u.searchParams.set("exit", "1");
    if (preferences.autoplay) u.searchParams.delete("autoplay");
    else u.searchParams.set("autoplay", "0");
    if (preferences.muted) u.searchParams.set("muted", "1");
    else u.searchParams.delete("muted");
    // The Android app's WebView has no Google Cast framework, so Vidrift's own
    // cast button can never find a device there; hide it instead of leaving a
    // control that looks real but does nothing.
    const hiddenControls = isAndroidApp()
      ? [...new Set([...preferences.hiddenControls, "cast" as const])]
      : preferences.hiddenControls;
    if (hiddenControls.length > 0) {
      u.searchParams.set("hide", hiddenControls.join(","));
    } else {
      u.searchParams.delete("hide");
    }
    const phone = typeof window !== "undefined" && window.matchMedia("(max-width: 767px)").matches;
    frameSession.current = { identity, url: withVidriftInterface(u.toString(), phone) };
  }
  const iframeSrc = frameSession.current.url;
  const iframeOrigin = new URL(iframeSrc).origin;
  const nextInfoSeason = nextEpisode?.season;
  const nextInfoEpisode = nextEpisode?.episode;
  const nextInfoName = nextEpisode?.name;
  const nextInfoStill = nextEpisode?.thumb;
  const { user } = useAuth();

  usePlaybackProgress({
    item,
    mediaType,
    mediaId,
    season,
    episode,
    isAnime,
    provider: "vidrift",
    imdbId,
    userId: user && !user.isGuest ? user.uid : undefined,
    isTrustedMessage: (event) =>
      event.origin === iframeOrigin && event.source === iframeRef.current?.contentWindow,
  });

  useEffect(() => {
    if (isAlive) return;
    const host = new URL(iframeSrc).hostname;
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== iframeOrigin || event.source !== iframeRef.current?.contentWindow)
        return;
      cancelLoadWatch();
      rememberVidriftHost(host);
      setAliveIdentity(identity);
    };
    const cancelLoadWatch = watchVidriftLoad(() => {
      const next = nextVidriftHostStep(hostStep, hosts.length);
      if (next === null) setFailedIdentity(identity);
      else setHostStep(next);
    });
    window.addEventListener("message", onMessage);
    return () => {
      cancelLoadWatch();
      window.removeEventListener("message", onMessage);
    };
  }, [identity, iframeSrc, iframeOrigin, hostStep, hosts, isAlive]);

  useEffect(() => {
    const cleanup = markPlayerOpen();
    document.body.setAttribute("data-player-open", "1");
    return () => {
      cleanup();
      document.body.removeAttribute("data-player-open");
    };
  }, []);

  // Discord presence (Electron) reads these off document.body rather than
  // guessing from the page's static SEO title, which never reflects what's
  // actually playing — the player is an overlay, not a route.
  useEffect(() => {
    const body = document.body;
    body.setAttribute("data-presence-title", title);
    body.setAttribute("data-presence-media-type", mediaType);
    if (mediaType !== "movie") {
      body.setAttribute("data-presence-season", String(season));
      body.setAttribute("data-presence-episode", String(episode));
      if (episodeTitle) body.setAttribute("data-presence-episode-title", episodeTitle);
      else body.removeAttribute("data-presence-episode-title");
    } else {
      body.removeAttribute("data-presence-season");
      body.removeAttribute("data-presence-episode");
      body.removeAttribute("data-presence-episode-title");
    }
    return () => {
      body.removeAttribute("data-presence-title");
      body.removeAttribute("data-presence-media-type");
      body.removeAttribute("data-presence-season");
      body.removeAttribute("data-presence-episode");
      body.removeAttribute("data-presence-episode-title");
    };
  }, [title, mediaType, season, episode, episodeTitle]);

  // Same channel, for the elapsed/remaining clock: the provider iframe is
  // cross-origin, so there's no <video> element presence can read directly.
  useEffect(() => {
    const body = document.body;
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== iframeOrigin || event.source !== iframeRef.current?.contentWindow)
        return;
      const n = parseProviderMessage(event.data);
      if (!n) return;
      body.setAttribute("data-presence-position", String(Math.floor(n.currentTime)));
      body.setAttribute("data-presence-duration", String(Math.floor(n.duration)));
    };
    window.addEventListener("message", onMessage);
    return () => {
      window.removeEventListener("message", onMessage);
      body.removeAttribute("data-presence-position");
      body.removeAttribute("data-presence-duration");
    };
  }, [iframeOrigin]);

  useEffect(() => {
    if (!isFrameLoaded || !resumeAt || resumeAt < 5) return;
    const frame = iframeRef.current;
    if (!frame?.contentWindow) return;
    const origin = new URL(iframeSrc).origin;
    let resumed = false;
    const resume = () => {
      if (resumed) return;
      resumed = true;
      frame.contentWindow?.postMessage(
        {
          type: "vidrift:resume",
          currentTime: Math.floor(resumeAt),
        },
        origin,
      );
    };
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== origin || event.source !== frame.contentWindow) return;
      if (event.data?.type === "vidrift:ready" || event.data?.type === "vidrift:progress") resume();
    };
    window.addEventListener("message", onMessage);
    const timer = window.setTimeout(resume, 2000);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("message", onMessage);
    };
  }, [isFrameLoaded, iframeSrc, resumeAt]);

  useEffect(() => {
    const origin = new URL(iframeSrc).origin;
    const onExit = (event: MessageEvent) => {
      if (event.origin !== origin || event.source !== iframeRef.current?.contentWindow) return;
      if (event.data?.type === "vidrift:exit") close();
    };
    window.addEventListener("message", onExit);
    return () => window.removeEventListener("message", onExit);
  }, [iframeSrc, close]);

  useEffect(() => {
    if (!onEpisodeChange && !onNextEpisode) return;
    const origin = new URL(iframeSrc).origin;
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== origin || event.source !== iframeRef.current?.contentWindow) return;
      const data = event.data;
      if (
        onNextEpisode &&
        nextInfoSeason !== undefined &&
        nextInfoEpisode !== undefined &&
        isVidriftNextupPlay(data, season, episode)
      ) {
        onNextEpisode(nextInfoSeason, nextInfoEpisode);
        return;
      }
      if (
        !onEpisodeChange ||
        data?.type !== "vidrift:episode" ||
        !Number.isInteger(data.season) ||
        data.season < 1 ||
        !Number.isInteger(data.episode) ||
        data.episode < 1
      )
        return;
      onEpisodeChange(data.season, data.episode);
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [episode, iframeSrc, nextInfoEpisode, nextInfoSeason, onEpisodeChange, onNextEpisode, season]);

  useEffect(() => {
    if (!isFrameLoaded) return;
    const frame = iframeRef.current;
    if (!frame?.contentWindow) return;
    const origin = new URL(iframeSrc).origin;
    frame.contentWindow.postMessage(
      {
        type: "vidrift:quality-preference",
        // Data saver (apps only) never asks for more than 720p.
        label:
          preferences.dataSaver && isNativeApp() && ["Auto", "4K", "1080p"].includes(preferences.quality)
            ? "720p"
            : preferences.quality,
      },
      origin,
    );
    const secureStill = (() => {
      if (!nextInfoStill) return undefined;
      try {
        return new URL(nextInfoStill).protocol === "https:" ? nextInfoStill : undefined;
      } catch {
        return undefined;
      }
    })();
    frame.contentWindow.postMessage(
      {
        type: "vidrift:nextup-info",
        next:
          preferences.showNextUpInfo &&
          nextInfoSeason !== undefined &&
          nextInfoEpisode !== undefined
            ? {
                season: nextInfoSeason,
                episode: nextInfoEpisode,
                ...(nextInfoName ? { name: nextInfoName } : {}),
                ...(secureStill ? { still: secureStill } : {}),
              }
            : null,
      },
      origin,
    );
  }, [
    isFrameLoaded,
    iframeSrc,
    preferences.quality,
    preferences.showNextUpInfo,
    nextInfoSeason,
    nextInfoEpisode,
    nextInfoName,
    nextInfoStill,
  ]);

  return (
    <div className="fixed inset-0 z-[200] overflow-hidden bg-background">
      <iframe
        ref={iframeRef}
        key={identity}
        src={iframeSrc}
        width="100%"
        height="100%"
        scrolling="no"
        allow="autoplay; fullscreen; encrypted-media; picture-in-picture; presentation"
        onLoad={() => {
          // Vidrift need not post ready/progress when autoplay is disabled.
          // A loaded frame must be visible so its own Play control is usable.
          setAliveIdentity(identity);
          setLoadedIdentity(identity);
          setIframeLoaded(true);
        }}
        className={`block h-full w-full border-0 ${isAlive ? "opacity-100" : "opacity-0"}`}
        title={title}
      />
      {!isAlive && !hasFailed && (
        <div className="pointer-events-none absolute inset-0 grid place-items-center">
          <Loader2 className="h-9 w-9 animate-spin text-muted-foreground" aria-label="Loading player" />
        </div>
      )}
      {hasFailed && (
        <div
          role="alert"
          className="absolute inset-0 grid place-items-center bg-background px-6 text-center"
        >
          <div className="max-w-sm">
            <h2 className="text-xl font-bold text-foreground">The player couldn't load</h2>
            <p className="mt-2 text-sm text-muted-foreground">
              Your network or an ad blocker may be blocking the video player. Try again, switch
              between Wi-Fi and mobile data, or turn off the ad blocker for this site.
            </p>
            <div className="mt-5 flex items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => {
                  setFailedIdentity(null);
                  setHostStep(0);
                  setAttempt((value) => value + 1);
                }}
                className="rounded-md bg-foreground px-5 py-2.5 text-sm font-semibold text-background active:scale-[0.98]"
              >
                Try again
              </button>
              <button
                type="button"
                onClick={close}
                className="rounded-md border border-border px-5 py-2.5 text-sm font-semibold text-foreground active:scale-[0.98]"
              >
                Go back
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
