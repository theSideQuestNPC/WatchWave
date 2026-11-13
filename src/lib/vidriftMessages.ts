export interface VidriftProgressMessage {
  currentTime: number;
  duration: number;
  event: "time" | "complete";
}

export function parseVidriftProgressMessage(data: unknown): VidriftProgressMessage | null {
  if (!data || typeof data !== "object") return null;
  const message = data as Record<string, unknown>;
  const currentTime = message.currentTime;
  const duration = message.duration;
  if (message.type === "vidrift:ended") {
    if (
      typeof currentTime === "number" &&
      Number.isFinite(currentTime) &&
      currentTime >= 0 &&
      typeof duration === "number" &&
      Number.isFinite(duration) &&
      duration > 0
    ) {
      return { currentTime, duration, event: "complete" };
    }
    return { currentTime: 0, duration: 0, event: "complete" };
  }
  if (
    (message.type !== "vidrift:progress" && message.type !== "vidrift:progress-ended") ||
    typeof currentTime !== "number" ||
    !Number.isFinite(currentTime) ||
    currentTime < 0 ||
    typeof duration !== "number" ||
    !Number.isFinite(duration) ||
    duration <= 0
  ) {
    return null;
  }
  return {
    currentTime,
    duration,
    event: message.type === "vidrift:progress-ended" ? "complete" : "time",
  };
}

export function isVidriftNextupPlay(data: unknown, season: number, episode: number): boolean {
  if (!data || typeof data !== "object") return false;
  const message = data as Record<string, unknown>;
  return (
    message.type === "vidrift:nextup-play" &&
    message.season === season &&
    message.episode === episode
  );
}
