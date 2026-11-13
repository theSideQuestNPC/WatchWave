/** Only an advancing playback clock proves a loaded embed is playing. */
export function readPlayerSignal(value: unknown): { time: number; duration: number; failed: boolean } | null {
  if (!value || typeof value !== "object") return null;
  const message = value as Record<string, unknown>;
  const payload = message.data && typeof message.data === "object"
    ? message.data as Record<string, unknown> : message;
  const event = String(payload.event ?? message.type ?? "").toLowerCase();
  const failed = ["error", "playererror", "playbackerror", "vidrift:error"].includes(event);
  const time = Number(payload.currentTime ?? payload.current_time ?? payload.position ?? payload.time);
  const duration = Number(payload.duration ?? payload.totalDuration);
  if (failed) return { time: 0, duration: 0, failed: true };
  if (!Number.isFinite(time) || !Number.isFinite(duration) || duration <= 0 || time < 0) return null;
  return { time, duration, failed: false };
}