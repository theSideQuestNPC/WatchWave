import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Hls from "hls.js";
import { Maximize, Minimize, Pause, Play } from "lucide-react";

import {
  channelEmbedUrl,
  countryMark,
  durationLabel,
  formatTimeRange,
  minutesLeft,
  shortenChannelName,
  type LiveChannel,
} from "@/lib/liveTv";
import { DEFAULT_CHROME_AMBIENT } from "@/lib/continuousAmbient";
import { cn } from "@/lib/utils";
import { WatchWaveLogo } from "@/components/WatchWaveLogo";

// The embed is rendered at a fixed "virtual" viewport and scaled to fill the player box, so it
// can never overflow into scrollbars. Controls are drawn at the virtual size and then scaled, so:
//   - a SMALLER virtual viewport (EMBED_WIDTH) = BIGGER buttons and text
//   - a BIGGER player box (FRAME_WIDTH) = bigger everything
// Scale = FRAME_WIDTH / EMBED_WIDTH (640 / 800 = 0.8). Keep both at 16:9.
// Don't go below ~800: under 768px wide the embed switches to its small-screen layout and its
// player stops filling the box (it shrinks into the top-left corner).
const EMBED_WIDTH = 800;
const EMBED_HEIGHT = 450;
const FRAME_WIDTH = 640; // desktop player box width in px (height is 9/16 of this = 360)

/** Direct HLS streams use the same in-app controls as provider embeds. */
function LiveStreamVideo({
  src,
  name,
  logo,
  srcs,
}: {
  src: string;
  name: string;
  logo?: string;
  srcs?: string[];
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const boxRef = useRef<HTMLDivElement | null>(null);
  const hideTimerRef = useRef<number | null>(null);
  const [failed, setFailed] = useState(false);
  const [started, setStarted] = useState(false);
  const [paused, setPaused] = useState(false);
  const [muted, setMuted] = useState(true);
  const [fullscreen, setFullscreen] = useState(false);
  const [controlsShow, setControlsShow] = useState(true);
  const [showPausedLogo, setShowPausedLogo] = useState(false);
  const [urlIndex, setUrlIndex] = useState(0);
  const allSrcs = useMemo(() => (srcs && srcs.length > 0 ? srcs : [src]), [src, srcs]);
  const currentSrc = allSrcs[urlIndex] || src;

  useEffect(() => {
    setUrlIndex(0);
  }, [src, srcs]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    setFailed(false);
    setStarted(false);
    setPaused(false);
    setShowPausedLogo(false);
    setMuted(true);
    video.muted = true;
    video.volume = 0;

    let hls: Hls | null = null;
    if (Hls.isSupported()) {
      hls = new Hls({ maxBufferLength: 30 });
      hls.on(Hls.Events.ERROR, (_event, data) => {
        if (data.fatal) {
          if (urlIndex < allSrcs.length - 1) {
            setUrlIndex((i) => i + 1);
          } else {
            setFailed(true);
          }
        }
      });
      hls.loadSource(currentSrc);
      hls.attachMedia(video);
    } else if (video.canPlayType("application/vnd.apple.mpegurl")) {
      // Safari plays HLS natively.
      video.src = currentSrc;
      video.addEventListener(
        "error",
        () => {
          if (urlIndex < allSrcs.length - 1) {
            setUrlIndex((i) => i + 1);
          } else {
            setFailed(true);
          }
        },
        { once: true },
      );
    } else {
      setFailed(true);
    }

    video.muted = true;
    void video.play().catch(() => undefined);
    return () => {
      hls?.destroy();
      video.removeAttribute("src");
    };
  }, [currentSrc, urlIndex, allSrcs.length]);

  // The brand card slides in two seconds after a pause and hides again the
  // moment playback resumes.
  useEffect(() => {
    if (!paused || failed || !started) {
      setShowPausedLogo(false);
      return;
    }
    const timer = window.setTimeout(() => setShowPausedLogo(true), 2000);
    return () => window.clearTimeout(timer);
  }, [paused, failed, started]);

  // Fullscreen can also be left with Esc, so derive the icon from the document.
  useEffect(() => {
    const listener = () => setFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", listener);
    return () => document.removeEventListener("fullscreenchange", listener);
  }, []);

  useEffect(
    () => () => {
      if (hideTimerRef.current !== null) {
        window.clearTimeout(hideTimerRef.current);
        hideTimerRef.current = null;
      }
    },
    [],
  );

  const revealControls = useCallback(() => {
    setControlsShow(true);
    if (hideTimerRef.current !== null) {
      window.clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
    if (!paused) {
      hideTimerRef.current = window.setTimeout(() => setControlsShow(false), 2600);
    }
  }, [paused]);

  useEffect(() => {
    if (paused) return;
    if (hideTimerRef.current !== null) {
      window.clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
    hideTimerRef.current = window.setTimeout(() => setControlsShow(false), 2600);
    return () => {
      if (hideTimerRef.current !== null) {
        window.clearTimeout(hideTimerRef.current);
        hideTimerRef.current = null;
      }
    };
  }, [paused]);

  const togglePlay = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) {
      void video.play().catch(() => undefined);
    } else {
      video.pause();
    }
  }, []);

  const toggleMute = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    const next = !muted;
    video.muted = next;
    setMuted(next);
    if (!next) void video.play().catch(() => undefined);
  }, [muted]);

  const toggleFullscreen = useCallback(async () => {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else {
        await boxRef.current?.requestFullscreen({ navigationUI: "hide" });
      }
    } catch {
      // Some Safari builds fullscreen only on the video element itself.
      try {
        if (document.fullscreenElement) await document.exitFullscreen();
        else await videoRef.current?.requestFullscreen();
      } catch {
        // Fullscreen simply is not available on this browser.
      }
    }
  }, []);

  if (failed) {
    return (
      <div className="absolute inset-0 grid place-items-center bg-black px-6 text-center text-[13px] text-white/60">
        This stream is unavailable right now. Try another channel.
      </div>
    );
  }

  const loading = !started;
  const controlButton =
    "grid h-9 w-9 place-items-center rounded-full bg-white/10 text-white backdrop-blur transition-colors hover:bg-white/25";

  return (
    <div
      ref={boxRef}
      onPointerMove={() => {
        if (!paused) {
          setControlsShow(true);
          if (hideTimerRef.current !== null) {
            window.clearTimeout(hideTimerRef.current);
            hideTimerRef.current = window.setTimeout(() => setControlsShow(false), 2600);
          }
        }
      }}
      className="absolute inset-0 h-full w-full overflow-hidden rounded-xl bg-black"
    >
      <video
        ref={videoRef}
        autoPlay
        muted
        playsInline
        onPlaying={() => {
          setStarted(true);
          setPaused(false);
          const v = videoRef.current;
          if (v) {
            v.muted = true;
            setMuted(true);
          }
        }}
        onPause={() => setPaused(true)}
        onPlay={() => setPaused(false)}
        className={cn(
          "absolute inset-0 block h-full w-full bg-black object-contain transition-transform duration-300",
          paused && started && "scale-[1.04]",
        )}
      />

      {loading ? (
        <div className="pointer-events-none absolute inset-0 grid place-items-center">
          <div className="flex flex-col items-center gap-3">
            <span className="relative grid h-16 w-16 place-items-center">
              <span className="absolute inset-0 animate-spin rounded-full border-2 border-white/15 border-t-white/80" />
            </span>
          </div>
        </div>
      ) : null}

      {paused && started && !loading ? (
        <button
          type="button"
          onClick={togglePlay}
          aria-label="Resume stream"
          className={cn(
            "absolute left-1/2 top-1/2 z-10 grid h-16 w-16 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-black/40 text-white transition-all hover:scale-105",
            showPausedLogo && "opacity-0",
          )}
        >
          <Play className="h-7 w-7 translate-x-[2px]" fill="currentColor" />
        </button>
      ) : null}

      {/* Paused logo only — shows 2s after pause */}
      <button
        type="button"
        onClick={togglePlay}
        aria-label="Resume stream"
        className={cn(
          "absolute bottom-16 left-4 z-10 transition-all duration-500",
          showPausedLogo
            ? "pointer-events-auto translate-y-0 opacity-100"
            : "pointer-events-none translate-y-3 opacity-0",
        )}
      >
        {logo ? (
          <img
            src={logo}
            alt=""
            className="max-h-12 max-w-36 object-contain drop-shadow-[0_2px_8px_rgba(0,0,0,0.8)]"
            draggable={false}
            onError={(event) => event.currentTarget.remove()}
          />
        ) : (
          <WatchWaveLogo
            alt=""
            className="max-h-12 max-w-36 object-contain drop-shadow-[0_2px_8px_rgba(0,0,0,0.8)]"
          />
        )}
      </button>

      <div
        className={cn(
          "absolute inset-x-0 bottom-0 z-10 flex items-center justify-between gap-2 bg-gradient-to-t from-black/85 via-black/35 to-transparent px-3 pb-2.5 pt-8 transition-opacity duration-300",
          controlsShow ? "opacity-100" : "pointer-events-none opacity-0",
          !controlsShow && paused && "opacity-0",
        )}
      >
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={togglePlay}
            aria-label={paused ? "Resume stream" : "Pause stream"}
            className={controlButton}
          >
            {paused ? (
              <Play className="h-4 w-4 translate-x-[1px]" fill="currentColor" />
            ) : (
              <Pause className="h-4 w-4" />
            )}
          </button>
          <button
            type="button"
            onClick={toggleMute}
            aria-label={muted ? "Unmute stream" : "Mute stream"}
            className={controlButton}
          >
            <span
              aria-hidden="true"
              className="h-4 w-4 bg-current"
              style={{
                maskImage: muted
                  ? "url('/icons/stream-muted-icon.png')"
                  : "url('/icons/stream-unmuted-icon.png')",
                maskPosition: "center",
                maskRepeat: "no-repeat",
                maskSize: "contain",
                WebkitMaskImage: muted
                  ? "url('/icons/stream-muted-icon.png')"
                  : "url('/icons/stream-unmuted-icon.png')",
                WebkitMaskPosition: "center",
                WebkitMaskRepeat: "no-repeat",
                WebkitMaskSize: "contain",
              }}
            />
          </button>
        </div>
        <button
          type="button"
          onClick={() => void toggleFullscreen()}
          aria-label={fullscreen ? "Exit fullscreen" : "Enter fullscreen"}
          className={controlButton}
        >
          {fullscreen ? <Minimize className="h-4 w-4" /> : <Maximize className="h-4 w-4" />}
        </button>
      </div>
    </div>
  );
}

/**
 * Featured live channel: title/progress on the left, a single native provider
 * iframe on the right. The selected channel's iframe is mounted immediately
 * and is never covered by app chrome once it is live.
 *
 * The hero uses the same solid background color as the live schedule.
 */
export function LiveHero({
  channel,
  now,
  onWatch,
  onOpenGuide,
  topControls,
}: {
  channel: LiveChannel;
  now: number;
  onWatch: () => void;
  onOpenGuide: () => void;
  /** Desktop controls positioned at the top of the hero. */
  topControls?: ReactNode;
}) {
  const [loadedSrc, setLoadedSrc] = useState<string | null>(null);
  const [isPip, setIsPip] = useState(false);
  const [isMobile, setIsMobile] = useState(false);
  // Only the floating mini-player needs a measured scale; the normal box is a fixed size.
  const [pipScale, setPipScale] = useState(FRAME_WIDTH / EMBED_WIDTH);
  const scale = isPip ? pipScale : FRAME_WIDTH / EMBED_WIDTH;
  const playerAnchorRef = useRef<HTMLDivElement>(null);
  const playerRef = useRef<HTMLDivElement>(null);
  const programme = channel.now;
  const live = programme ? now < Date.parse(programme.stop) : false;
  const left = programme ? minutesLeft(programme, now) : 0;
  // Keep the provider URL stable; PiP sizing is handled by the iframe transform
  // so moving the mounted player never navigates/restarts the stream.
  const src = useMemo(() => {
    if (channel.embedUrl) return channel.embedUrl;
    const url = new URL(channelEmbedUrl(channel.id));
    url.searchParams.set("accent", "2b2b2b");
    url.searchParams.set("scale", "1.5");
    url.searchParams.set("frame", "0");
    url.searchParams.set("muted", "1");
    url.searchParams.set("brand", "0");
    url.searchParams.set("volumebar", "0");
    url.searchParams.set("title", "0");
    url.searchParams.set("quality", "0");
    return url.toString();
  }, [channel.embedUrl, channel.id]);
  const loading = loadedSrc !== src;
  const mark = countryMark(channel);

  useEffect(() => {
    const mediaQuery = window.matchMedia("(max-width: 767px)");
    const updateViewport = () => setIsMobile(mediaQuery.matches);
    updateViewport();
    mediaQuery.addEventListener("change", updateViewport);
    return () => mediaQuery.removeEventListener("change", updateViewport);
  }, []);

  // Keep the embed scaled to the floating picture-in-picture box when it is showing.
  useEffect(() => {
    const el = playerRef.current;
    if (!el) return;
    const update = () => {
      if (el.clientWidth > 0 && el.clientHeight > 0) {
        setPipScale(Math.min(el.clientWidth / EMBED_WIDTH, el.clientHeight / EMBED_HEIGHT));
      }
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, [isMobile]);

  useEffect(() => {
    let frame = 0;
    const updatePip = () => {
      cancelAnimationFrame(frame);
      if (window.matchMedia("(max-width: 767px)").matches) {
        setIsPip(false);
        return;
      }
      frame = requestAnimationFrame(() => {
        const anchor = playerAnchorRef.current;
        if (!anchor) return;
        const shouldFloat = anchor.getBoundingClientRect().bottom <= 0;
        setIsPip((current) => (current === shouldFloat ? current : shouldFloat));
      });
    };

    updatePip();
    window.addEventListener("scroll", updatePip, { passive: true });
    window.addEventListener("resize", updatePip);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", updatePip);
      window.removeEventListener("resize", updatePip);
    };
  }, []);

  return (
    <section
      id="live-hero"
      className={cn("relative isolate", isPip && "z-[80]")}
      style={{ backgroundColor: DEFAULT_CHROME_AMBIENT }}
    >
      {topControls ? (
        <div className="absolute left-4 top-[72px] z-10 hidden md:left-8 md:block lg:left-10">
          {topControls}
        </div>
      ) : null}

      <div className="relative mx-auto max-w-[1800px] px-4 pb-5 pt-[88px] md:px-8 md:pb-8 md:pt-[126px] lg:px-10 lg:pt-[132px]">
        <div className="grid items-center gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,640px)] lg:gap-10">
          <div className="relative min-w-0">
            <h1 className="mt-3 max-w-3xl font-display text-[clamp(1.75rem,3.4vw,2.6rem)] font-semibold leading-[1.02] tracking-tight text-white [text-shadow:0_2px_12px_rgba(0,0,0,0.38)]">
              {programme?.title || shortenChannelName(channel.name)}
            </h1>

            <div className="mt-3 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[13px] text-white [text-shadow:0_1px_8px_rgba(0,0,0,0.4)]">
              <span className="font-medium text-white">{shortenChannelName(channel.name)}</span>
              {programme ? (
                <>
                  <span className="text-white">•</span>
                  <span>{formatTimeRange(programme)}</span>
                  {live ? (
                    <>
                      <span className="text-white">•</span>
                      <span className="font-medium text-[#ff6b73]">{durationLabel(left)} left</span>
                    </>
                  ) : null}
                </>
              ) : (
                <>
                  <span className="text-white">•</span>
                  <span>Guide data not available yet</span>
                </>
              )}
            </div>

            <p className="mt-3 max-w-xl text-[13px] leading-relaxed text-white [text-shadow:0_1px_8px_rgba(0,0,0,0.4)]">
              {programme
                ? programme.desc || "No description available for this programme."
                : "This channel is live, but the guide feed doesn't publish a schedule for it yet."}
            </p>
          </div>

          {!isMobile ? (
            <div
              ref={playerAnchorRef}
              className="live-player-frame relative hidden h-[360px] w-[640px] shrink-0 overflow-hidden rounded-xl md:block"
            >
              <div
                id="live-player"
                ref={playerRef}
                className={cn(
                  "relative h-full w-full overflow-hidden rounded-xl bg-black",
                  isPip && "live-player-pip",
                )}
              >
                {/* Fixed virtual viewport scaled to fit the box: nothing left to overflow or scroll. */}
                {channel.streamUrl ? (
                  <LiveStreamVideo
                    key={channel.streamUrl}
                    src={channel.streamUrl}
                    srcs={channel.streamUrls}
                    name={shortenChannelName(channel.name)}
                    logo={channel.logo}
                  />
                ) : (
                  <>
                    <iframe
                      key={src}
                      src={src}
                      title={`${channel.name} live stream`}
                      width={EMBED_WIDTH}
                      height={EMBED_HEIGHT}
                      frameBorder="0"
                      scrolling="no"
                      allow="autoplay; fullscreen; picture-in-picture"
                      allowFullScreen
                      style={{
                        width: EMBED_WIDTH,
                        height: EMBED_HEIGHT,
                        transform: `scale(${scale})`,
                        transformOrigin: "top left",
                      }}
                      className="absolute left-0 top-0 block max-w-none border-0 bg-transparent"
                      onLoad={() => setLoadedSrc(src)}
                    />
                    {loading ? (
                      <div className="pointer-events-none absolute inset-0 grid place-items-center">
                        <span className="h-11 w-11 animate-spin rounded-full border-2 border-white/15 border-t-[#e58a91]" />
                      </div>
                    ) : null}
                  </>
                )}
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </section>
  );
}

export function LiveHeroSkeleton() {
  return (
    <section style={{ backgroundColor: DEFAULT_CHROME_AMBIENT }}>
      <div className="mx-auto grid max-w-[1800px] items-center gap-6 px-4 pb-6 pt-[118px] md:px-8 md:pb-8 md:pt-[126px] lg:grid-cols-[minmax(0,1fr)_minmax(0,640px)] lg:gap-10 lg:px-10 lg:pt-[132px]">
        <div className="space-y-4">
          <div className="h-6 w-52 animate-pulse rounded-lg bg-[#252528]" />
          <div className="h-12 w-4/5 animate-pulse rounded-lg bg-[#252528]" />
          <div className="h-3 w-2/3 animate-pulse rounded bg-[#1d1d20]" />
          <div className="h-3 w-1/2 animate-pulse rounded bg-[#1d1d20]" />
          <div className="h-20 w-full max-w-2xl animate-pulse rounded-lg bg-[#1d1d20]" />
          <div className="h-11 w-64 animate-pulse rounded-lg bg-[#252528]" />
        </div>
        <div className="aspect-video w-full animate-pulse rounded-xl bg-[#17171a]" />
      </div>
    </section>
  );
}

export function LiveGuideError({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="mx-auto mt-10 max-w-xl rounded-xl border border-white/10 bg-white/[0.04] p-6 text-center">
      <h1 className={cn("font-display text-2xl font-semibold text-white")}>
        The live guide is offline
      </h1>
      <p className="mt-2 text-sm leading-relaxed text-white">
        We couldn&apos;t reach the live channel or schedule feed. Check your connection and try
        again.
      </p>
      <button
        type="button"
        onClick={onRetry}
        className="mt-5 inline-flex h-10 items-center rounded-md bg-[#e50914] px-5 text-sm font-semibold text-white transition-colors hover:bg-[#f6121d]"
      >
        Try again
      </button>
    </div>
  );
}
