import { submitTraktScrobble } from "./trakt.functions";

type ScrobblePayload = {
  userId: string;
  action: "start" | "pause" | "stop";
  mediaType: "movie" | "tv" | "anime";
  mediaId: number;
  imdbId?: string;
  season?: number;
  episode?: number;
  progress: number;
};

type QueuedScrobble = {
  payload: ScrobblePayload;
  attempts: number;
  retryDelayMs?: number;
};
const queue: QueuedScrobble[] = [];
let retryTimer: number | null = null;
let sending = false;

function scheduleRetry() {
  if (retryTimer || queue.length === 0 || typeof window === "undefined" || !navigator.onLine)
    return;
  const attempts = queue[0].attempts;
  const delay = queue[0].retryDelayMs ?? Math.min(60_000, 2_000 * 2 ** Math.max(0, attempts - 1));
  queue[0].retryDelayMs = undefined;
  retryTimer = window.setTimeout(() => {
    retryTimer = null;
    void drainQueue();
  }, delay);
}

async function drainQueue() {
  if (sending || typeof window === "undefined" || !navigator.onLine) return;
  sending = true;
  while (queue.length && navigator.onLine) {
    const queued = queue[0];
    try {
      const result = await submitTraktScrobble({
        data: {
          userId: queued.payload.userId,
          action: queued.payload.action,
          mediaType: queued.payload.mediaType,
          mediaId: queued.payload.mediaId,
          ...(queued.payload.imdbId ? { imdbId: queued.payload.imdbId } : {}),
          ...(queued.payload.season ? { season: queued.payload.season } : {}),
          ...(queued.payload.episode ? { episode: queued.payload.episode } : {}),
          progress: queued.payload.progress,
        },
      });
      if (!result.sent && "retryAfter" in result) {
        queued.attempts += 1;
        if (queued.attempts >= 5) queue.shift();
        else queued.retryDelayMs = Math.max(5_000, (result.retryAfter ?? 5) * 1000);
        break;
      }
      queue.shift();
    } catch (error) {
      queued.attempts += 1;
      console.error(`[trakt] Scrobble ${queued.payload.action} failed; queued for retry`, error);
      if (queued.attempts >= 5) {
        queue.shift();
      } else {
        break;
      }
    }
  }
  sending = false;
  scheduleRetry();
}

if (typeof window !== "undefined") {
  window.addEventListener("online", () => void drainQueue());
}

export function queueTraktScrobble(payload: ScrobblePayload) {
  if (!payload.userId || !Number.isFinite(payload.progress)) return;
  const roundedProgress = Math.min(100, Math.max(0, Math.round(payload.progress)));
  const queueKey = `${payload.userId}:${payload.action}:${payload.mediaType}:${payload.mediaId}:${payload.season ?? 0}:${payload.episode ?? 0}`;
  const existing = queue.find(
    (item) =>
      `${item.payload.userId}:${item.payload.action}:${item.payload.mediaType}:${item.payload.mediaId}:${item.payload.season ?? 0}:${item.payload.episode ?? 0}` ===
      queueKey,
  );
  const next = { ...payload, progress: roundedProgress };
  if (existing) {
    existing.payload = next;
  } else {
    queue.push({ payload: next, attempts: 0 });
  }
  void drainQueue();
}
