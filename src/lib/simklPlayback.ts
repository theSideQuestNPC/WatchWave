import { submitSimklScrobble } from "./simkl.functions";

type ScrobblePayload = {
  userId: string;
  action: "start" | "pause" | "stop";
  mediaType: "movie" | "tv" | "anime";
  mediaId: number;
  imdbId?: string;
  tmdbId?: number;
  malId?: number;
  title: string;
  year?: number;
  season?: number;
  episode?: number;
  progress: number;
};

type QueuedScrobble = {
  payload: ScrobblePayload;
  attempts: number;
  retryDelayMs?: number;
};

const SCROBBLE_INTERVAL_MS = 20_000;
const MAX_QUEUE_SIZE = 100;
const MAX_ATTEMPTS = 5;
const queue: QueuedScrobble[] = [];
const lastActionByItem = new Map<string, ScrobblePayload["action"]>();
let retryTimer: number | null = null;
let sending = false;
let lastSentAt = 0;

function itemKey(payload: ScrobblePayload) {
  return `${payload.userId}:${payload.mediaType}:${payload.mediaId}:${payload.season ?? 0}:${payload.episode ?? 0}`;
}

function queueKey(payload: ScrobblePayload) {
  return `${itemKey(payload)}:${payload.action}`;
}

function scheduleRetry(delayOverride?: number) {
  if (
    retryTimer !== null ||
    queue.length === 0 ||
    typeof window === "undefined" ||
    !navigator.onLine
  )
    return;
  const attempts = queue[0].attempts;
  const backoff = queue[0].retryDelayMs ?? Math.min(60_000, 2_000 * 2 ** Math.max(0, attempts - 1));
  const intervalWait = Math.max(0, SCROBBLE_INTERVAL_MS - (Date.now() - lastSentAt));
  const delay = Math.max(delayOverride ?? backoff, intervalWait);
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
    const intervalWait = SCROBBLE_INTERVAL_MS - (Date.now() - lastSentAt);
    if (intervalWait > 0) {
      sending = false;
      scheduleRetry(intervalWait);
      return;
    }

    try {
      const { payload } = queued;
      const result = await submitSimklScrobble({
        data: {
          userId: payload.userId,
          action: payload.action,
          mediaType: payload.mediaType,
          mediaId: payload.mediaId,
          ...(payload.imdbId ? { imdbId: payload.imdbId } : {}),
          ...(payload.tmdbId ? { tmdbId: payload.tmdbId } : {}),
          ...(payload.malId ? { malId: payload.malId } : {}),
          title: payload.title,
          ...(payload.year ? { year: payload.year } : {}),
          ...(payload.season ? { season: payload.season } : {}),
          ...(payload.episode ? { episode: payload.episode } : {}),
          progress: payload.progress,
        },
      });
      if (!result.sent && "retryAfter" in result && result.retryAfter) {
        queued.attempts += 1;
        if (queued.attempts >= MAX_ATTEMPTS) queue.shift();
        else queued.retryDelayMs = Math.max(5_000, result.retryAfter * 1000);
        break;
      }
      queue.shift();
      if (result.sent) {
        lastSentAt = Date.now();
        lastActionByItem.set(itemKey(payload), payload.action);
      }
    } catch (error) {
      if (error instanceof Error && /reconnect|account changed/i.test(error.message)) {
        queue.shift();
        console.error("[simkl] Scrobble stopped because Simkl needs reconnection.", error);
        break;
      }
      queued.attempts += 1;
      console.error(`[simkl] Scrobble ${queued.payload.action} failed; queued for retry`, error);
      if (queued.attempts >= MAX_ATTEMPTS) {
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

export function queueSimklScrobble(payload: ScrobblePayload) {
  if (
    !payload.userId ||
    !payload.title.trim() ||
    !Number.isFinite(payload.progress) ||
    !Number.isSafeInteger(payload.mediaId) ||
    payload.mediaId <= 0
  ) {
    return;
  }

  const key = itemKey(payload);
  const hasInterveningAction = queue.some(
    (item) =>
      itemKey(item.payload) === key &&
      (item.payload.action === "pause" || item.payload.action === "stop"),
  );
  if (
    payload.action === "start" &&
    lastActionByItem.get(key) === "start" &&
    !hasInterveningAction
  ) {
    return;
  }

  const next = {
    ...payload,
    progress: Math.min(100, Math.max(0, Number(payload.progress.toFixed(2)))),
  };
  let existing: QueuedScrobble | undefined;
  for (let index = queue.length - 1; index >= 0; index -= 1) {
    const queued = queue[index];
    if (itemKey(queued.payload) !== key) continue;
    if (queueKey(queued.payload) === queueKey(next)) existing = queued;
    break;
  }
  if (existing) {
    existing.payload = next;
  } else if (queue.length < MAX_QUEUE_SIZE) {
    queue.push({ payload: next, attempts: 0 });
  } else {
    console.error("[simkl] Scrobble retry queue is full; playback event was skipped.");
    return;
  }
  void drainQueue();
}
