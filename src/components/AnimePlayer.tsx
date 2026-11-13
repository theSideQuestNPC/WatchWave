// =============================================================
// AnimePlayer.tsx — hls.js player for Consumet HiAnime streams
// Sends the megacloud Referer header on XHR requests, exposes
// quality switching and renders .vtt subtitle tracks.
// =============================================================
import { useEffect, useMemo, useRef, useState } from "react";
import Hls from "hls.js";
import { AlertTriangle, RefreshCcw } from "lucide-react";
import type { StreamSubtitle } from "@/lib/animeApi";

interface Props {
  /** Master .m3u8 playlist URL. */
  src: string;
  subtitles?: StreamSubtitle[];
  poster?: string;
  onRetry?: () => void;
}

interface Level {
  index: number;
  label: string;
}

export function AnimePlayer({ src, subtitles = [], poster, onRetry }: Props) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const hlsRef = useRef<Hls | null>(null);
  const [levels, setLevels] = useState<Level[]>([]);
  const [currentLevel, setCurrentLevel] = useState(-1);
  const [error, setError] = useState("");

  const vtt = useMemo(
    () => subtitles.filter((s) => s.url.endsWith(".vtt") && !/thumbnail/i.test(s.lang)),
    [subtitles],
  );

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !src) return;
    setError("");
    hlsRef.current?.destroy();
    hlsRef.current = null;

    if (Hls.isSupported()) {
      const hls = new Hls({
        maxBufferLength: 30,
        xhrSetup: (xhr) => {
          // megacloud CDN requires this referer on segment/manifest requests.
          try {
            xhr.setRequestHeader("Referer", "https://megacloud.tv/");
          } catch {
            /* browsers may forbid this header — proxy handles it server-side */
          }
        },
      });
      hlsRef.current = hls;
      hls.on(Hls.Events.MANIFEST_PARSED, () => {
        setLevels(
          hls.levels.map((l, index) => ({
            index,
            label: l.height ? `${l.height}p` : `${Math.round((l.bitrate || 0) / 1000)}k`,
          })),
        );
        setCurrentLevel(-1);
        void video.play().catch(() => undefined);
      });
      hls.on(Hls.Events.ERROR, (_e, data) => {
        if (data.fatal) setError(`Playback failed (${data.type}). The stream may have expired.`);
      });
      hls.loadSource(src);
      hls.attachMedia(video);
      return () => {
        hls.destroy();
        hlsRef.current = null;
      };
    }

    // Safari — native HLS.
    video.src = src;
    const onErr = () => setError("This browser could not play the stream.");
    video.addEventListener("error", onErr);
    return () => video.removeEventListener("error", onErr);
  }, [src]);

  const selectLevel = (index: number) => {
    setCurrentLevel(index);
    if (hlsRef.current) hlsRef.current.currentLevel = index;
  };

  if (error) {
    return (
      <div className="w-full aspect-video grid place-items-center bg-black rounded-xl">
        <div className="max-w-md text-center px-6 py-8">
          <div className="mx-auto mb-3 w-12 h-12 rounded-full bg-destructive/15 text-destructive grid place-items-center">
            <AlertTriangle size={22} />
          </div>
          <div className="text-lg font-semibold text-foreground mb-2">Stream unavailable</div>
          <p className="text-sm text-muted-foreground mb-5">{error}</p>
          {onRetry && (
            <button
              onClick={onRetry}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-md bg-primary text-primary-foreground text-sm font-semibold"
            >
              <RefreshCcw size={16} /> Retry
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="w-full">
      <div className="relative w-full aspect-video bg-black rounded-xl overflow-hidden">
        <video
          ref={videoRef}
          poster={poster}
          controls
          playsInline
          crossOrigin="anonymous"
          className="w-full h-full"
        >
          {vtt.map((s, i) => (
            <track
              key={s.url}
              kind="subtitles"
              src={s.url}
              label={s.lang}
              srcLang={s.lang.slice(0, 2).toLowerCase()}
              default={i === 0 && /english/i.test(s.lang)}
            />
          ))}
        </video>
      </div>

      {levels.length > 1 && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <span className="text-xs tracking-wide text-muted-foreground">Quality</span>
          <button
            onClick={() => selectLevel(-1)}
            className={`px-3 py-1 rounded-md text-xs font-semibold border ${
              currentLevel === -1
                ? "bg-primary text-primary-foreground border-transparent"
                : "border-border text-muted-foreground hover:text-foreground"
            }`}
          >
            Auto
          </button>
          {levels.map((l) => (
            <button
              key={l.index}
              onClick={() => selectLevel(l.index)}
              className={`px-3 py-1 rounded-md text-xs font-semibold border ${
                currentLevel === l.index
                  ? "bg-primary text-primary-foreground border-transparent"
                  : "border-border text-muted-foreground hover:text-foreground"
              }`}
            >
              {l.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
