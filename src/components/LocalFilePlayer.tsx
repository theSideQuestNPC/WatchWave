// A minimal in-app player for files WatchWave itself downloaded, so people
// don't have to hand them off to another app. Plain <video> + custom controls
// — no HLS/DASH needed, these are local files with native seek for free via
// each native shell's Range-aware file serving.
import { useEffect, useRef, useState } from "react";
import { Pause, Play, Volume2, VolumeX, X } from "lucide-react";

function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const total = Math.floor(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const mm = h > 0 ? String(m).padStart(2, "0") : String(m);
  const ss = String(s).padStart(2, "0");
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

export function LocalFilePlayer({
  src,
  title,
  onClose,
}: {
  src: string;
  title: string;
  onClose: () => void;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [playing, setPlaying] = useState(false);
  const [current, setCurrent] = useState(0);
  const [duration, setDuration] = useState(0);
  const [muted, setMuted] = useState(false);
  const [error, setError] = useState(false);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
      if (event.key === " ") {
        event.preventDefault();
        videoRef.current?.paused ? void videoRef.current?.play() : videoRef.current?.pause();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-[200] flex flex-col overflow-hidden bg-black">
      <div className="flex items-center justify-between gap-3 px-4 py-3">
        <span className="truncate text-[15px] font-semibold text-white">{title}</span>
        <button
          type="button"
          aria-label="Close player"
          onClick={onClose}
          className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-white/80 transition-colors hover:bg-white/10 hover:text-white"
        >
          <X size={20} />
        </button>
      </div>

      <div className="relative flex-1">
        {error ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 px-6 text-center">
            <p className="text-[15px] font-semibold text-white">Couldn't play this file here.</p>
            <p className="text-[13px] text-white/60">
              The format may not be supported by the built-in player.
            </p>
          </div>
        ) : (
          <video
            ref={videoRef}
            src={src}
            autoPlay
            className="h-full w-full"
            onClick={() => (videoRef.current?.paused ? void videoRef.current?.play() : videoRef.current?.pause())}
            onPlay={() => setPlaying(true)}
            onPause={() => setPlaying(false)}
            onTimeUpdate={(event) => setCurrent(event.currentTarget.currentTime)}
            onLoadedMetadata={(event) => setDuration(event.currentTarget.duration)}
            onError={() => setError(true)}
          />
        )}
      </div>

      {!error && (
        <div className="flex items-center gap-3 px-4 py-3">
          <button
            type="button"
            aria-label={playing ? "Pause" : "Play"}
            onClick={() => (videoRef.current?.paused ? void videoRef.current?.play() : videoRef.current?.pause())}
            className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-white/10 text-white transition-colors hover:bg-white/20"
          >
            {playing ? <Pause size={16} /> : <Play size={16} />}
          </button>
          <span className="w-12 shrink-0 text-right text-[12px] tabular-nums text-white/70">
            {formatTime(current)}
          </span>
          <input
            type="range"
            min={0}
            max={duration || 0}
            step={0.1}
            value={current}
            onChange={(event) => {
              const value = Number(event.target.value);
              if (videoRef.current) videoRef.current.currentTime = value;
              setCurrent(value);
            }}
            className="h-1 flex-1 cursor-pointer accent-[#E50914]"
          />
          <span className="w-12 shrink-0 text-[12px] tabular-nums text-white/70">
            {formatTime(duration)}
          </span>
          <button
            type="button"
            aria-label={muted ? "Unmute" : "Mute"}
            onClick={() => {
              if (videoRef.current) videoRef.current.muted = !videoRef.current.muted;
              setMuted((value) => !value);
            }}
            className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-white/80 transition-colors hover:bg-white/10 hover:text-white"
          >
            {muted ? <VolumeX size={16} /> : <Volume2 size={16} />}
          </button>
        </div>
      )}
    </div>
  );
}
