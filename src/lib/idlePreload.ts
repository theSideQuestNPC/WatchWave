// =============================================================
// idlePreload.ts — the idle-time work queue.
//
// The idea: while the user is just sitting on a page, the browser is doing
// nothing. That is free time to fetch the artwork, logos, hover details and
// trailer ids that a scroll or a hover is about to need, so the scroll/hover
// itself only ever READS from cache.
//
// Rules (they matter — a naive preloader makes scrolling worse):
//   • at most 2 tasks run at once
//   • the whole queue pauses while the user is scrolling (scroll/wheel/touch
//     in the last 150ms) or the tab is hidden, and resumes 150ms after it stops
//   • tasks carry a priority; high runs first, insertion order breaks ties
//   • tasks belong to a scope ("home", "tv", …) and a page can cancel its own
//     tasks on unmount so nothing fires for a page that is gone
// =============================================================

export type IdlePriority = "high" | "normal" | "low";

const RANK: Record<IdlePriority, number> = { high: 0, normal: 1, low: 2 };
const MAX_CONCURRENT = 2;
/** How long after the last scroll/wheel we stay paused. */
const SCROLL_QUIET_MS = 150;
/** requestIdleCallback timeout: run even if the browser never goes idle. */
const IDLE_TIMEOUT_MS = 600;
/**
 * Backstop: a page can queue hundreds of card preloads. If the queue ever grows
 * past this, new low/normal work is dropped (art still gets in) so a bad
 * network can never turn "preloading" into a request storm.
 */
const MAX_PENDING = 160;
/** Fallback delay when requestIdleCallback is unavailable. */
const FALLBACK_DELAY_MS = 200;

interface IdleTask {
  seq: number;
  scope: string;
  priority: IdlePriority;
  run: () => unknown;
}

let queue: IdleTask[] = [];
let running = 0;
let seq = 0;
let paused = false;
let lastScrollAt = 0;
let resumeTimer: ReturnType<typeof setTimeout> | null = null;

const hasWindow = typeof window !== "undefined";

// ── Scroll / visibility gating ──────────────────────────────────────────────
// One shared set of passive listeners for the whole page. Capture is required
// because a row's horizontal scroller doesn't bubble its scroll events.
function noteScroll() {
  lastScrollAt = Date.now();
  paused = true;
  if (resumeTimer) clearTimeout(resumeTimer);
  resumeTimer = setTimeout(() => {
    resumeTimer = null;
    if (Date.now() - lastScrollAt < SCROLL_QUIET_MS) return; // still scrolling
    paused = false;
    drain();
  }, SCROLL_QUIET_MS);
}

if (hasWindow) {
  const opts = { capture: true, passive: true } as const;
  window.addEventListener("scroll", noteScroll, opts);
  window.addEventListener("wheel", noteScroll, opts);
  window.addEventListener("touchmove", noteScroll, opts);
  window.addEventListener(
    "visibilitychange",
    () => {
      if (document.hidden) {
        paused = true;
      } else {
        paused = false;
        drain();
      }
    },
    { passive: true },
  );
  // A pointer moving fast over the page is also "the user is busy" — cheap to
  // notice and it keeps the queue from competing with hover work.
  window.addEventListener(
    "pointermove",
    () => {
      lastScrollAt = Date.now();
    },
    { passive: true, capture: true },
  );
}

// ── Scheduler ───────────────────────────────────────────────────────────────
function scheduleIdle(run: () => void) {
  if (typeof requestIdleCallback === "function") {
    requestIdleCallback(run, { timeout: IDLE_TIMEOUT_MS });
  } else {
    setTimeout(run, FALLBACK_DELAY_MS);
  }
}

function drain() {
  if (paused || !hasWindow || document.hidden) return;
  while (running < MAX_CONCURRENT && queue.length > 0) {
    // Highest priority first; seq keeps it FIFO within a priority level.
    let best = 0;
    for (let i = 1; i < queue.length; i++) {
      const a = queue[i];
      const b = queue[best];
      if (RANK[a.priority] < RANK[b.priority] || (RANK[a.priority] === RANK[b.priority] && a.seq < b.seq)) {
        best = i;
      }
    }
    const [task] = queue.splice(best, 1);
    running++;
    scheduleIdle(() => {
      if (paused || document.hidden) {
        // Became busy while waiting for an idle slot — hold it for later.
        queue.push(task);
        running--;
        return;
      }
      let result: unknown;
      try {
        result = task.run();
      } catch {
        result = undefined;
      }
      const done = () => {
        running--;
        drain();
      };
      if (result && typeof (result as Promise<unknown>).then === "function") {
        (result as Promise<unknown>).then(done, done);
      } else {
        done();
      }
    });
  }
}

// ── Public API ──────────────────────────────────────────────────────────────

/**
 * Run `run` when the browser is idle. Returns nothing: the queue owns the
 * task and drops it when the scope is cancelled.
 */
export function queueIdleTask(scope: string, priority: IdlePriority, run: () => unknown): void {
  if (!hasWindow) return;
  if (queue.length >= MAX_PENDING && priority !== "high") return;
  if (queue.length >= MAX_PENDING) {
    // Make room for high-priority work by dropping the furthest-back low task.
    for (let i = queue.length - 1; i >= 0; i--) {
      if (queue[i].priority === "low") {
        queue.splice(i, 1);
        break;
      }
    }
    if (queue.length >= MAX_PENDING) return;
  }
  queue.push({ seq: seq++, scope, priority, run });
  drain();
}

/** Drop every pending task that belongs to a page (call on unmount). */
export function cancelIdleScope(scope: string): void {
  queue = queue.filter((t) => t.scope !== scope);
}

/** Drop everything — used when the active profile changes. */
export function cancelAllIdleTasks(): void {
  queue = [];
}

/** Diagnostics for the dev console / measurements. */
export function idleStats() {
  return { pending: queue.length, running, paused, scopes: [...new Set(queue.map((t) => t.scope))] };
}

// ── Image preloading ────────────────────────────────────────────────────────
const preloadedImages = new Set<string>();
const MAX_REMEMBERED = 600;

/**
 * Warm the HTTP cache for one image at the exact URL a card renders, so the
 * <img> later resolves without a network round-trip. `decode()` is deliberately
 * not awaited — this is fire-and-forget background work.
 */
export function preloadImage(scope: string, url: string | undefined | null, priority: IdlePriority = "normal") {
  if (!url || !hasWindow) return;
  const key = url;
  if (preloadedImages.has(key)) return;
  preloadedImages.add(key);
  if (preloadedImages.size > MAX_REMEMBERED) {
    // Cheap cap: forget the oldest half so a long session can't grow forever.
    const keep = [...preloadedImages].slice(-Math.floor(MAX_REMEMBERED / 2));
    preloadedImages.clear();
    keep.forEach((u) => preloadedImages.add(u));
  }
  queueIdleTask(scope, priority, () => {
    const img = new Image();
    img.decoding = "async";
    img.src = url;
    // No await: the request starts here, the browser caches the bytes.
    return undefined;
  });
}
