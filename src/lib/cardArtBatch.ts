export type CardArt = {
  logos: {
    file_path: string;
    width?: number;
    height?: number;
    iso_639_1?: string | null;
    vote_average?: number;
    vote_count?: number;
  }[];
  backdrops: { file_path: string; iso_639_1?: string | null }[];
};

type MediaType = "movie" | "tv";
type PendingRequest = {
  key: string;
  type: MediaType;
  id: number;
  resolve: (value: CardArt) => void;
  reject: (reason: unknown) => void;
};

const MAX_BATCH_SIZE = 24;
const pending = new Map<string, Promise<CardArt>>();
const queue: PendingRequest[] = [];
let flushScheduled = false;

function scheduleFlush() {
  if (flushScheduled) return;
  flushScheduled = true;
  setTimeout(() => {
    flushScheduled = false;
    void flushQueue();
  }, 0);
}

async function flushQueue() {
  while (queue.length > 0) {
    const batch = queue.splice(0, MAX_BATCH_SIZE);
    const params = new URLSearchParams({
      ids: batch.map(({ type, id }) => `${type}:${id}`).join(","),
    });
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 35_000);
    try {
      const response = await fetch(`/api/public/card-art?${params}`, {
        signal: controller.signal,
      });
      if (!response.ok) throw new Error(`Card artwork request failed (${response.status})`);
      const data = (await response.json()) as Record<string, CardArt>;
      for (const request of batch) {
        const result = data[request.key];
        if (!result) throw new Error(`Card artwork response omitted ${request.key}`);
        request.resolve(result);
        pending.delete(request.key);
      }
    } catch (error) {
      for (const request of batch) {
        request.reject(error);
        pending.delete(request.key);
      }
    } finally {
      clearTimeout(timeout);
    }
  }
}

export function requestCardArt(type: MediaType, id: number): Promise<CardArt> {
  const key = `${type}:${id}`;
  const existing = pending.get(key);
  if (existing) return existing;

  let resolve!: (value: CardArt) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<CardArt>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  pending.set(key, promise);
  queue.push({ key, type, id, resolve, reject });
  scheduleFlush();
  return promise;
}
