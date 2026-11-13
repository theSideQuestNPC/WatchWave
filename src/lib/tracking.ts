/**
 * Release reminders — up to 10 titles at once.
 *
 * The list is ordered by when each title was added: the FIRST entry is the
 * "primary" reminder gets the big countdown on the Upcoming & New page; the
 * rest show as compact chips. Persisted to localStorage and shared across pages.
 */

export type TrackedTitle = {
  type: "movie" | "tv" | "anime";
  id: string;
  title: string;
  poster?: string | null;
  backdrop?: string | null;
  /** Target date in local YYYY-MM-DD — the countdown runs to local midnight of this day. */
  releaseDate: string;
};

const KEY = "ww_tracked_titles_v2";
export const MAX_TRACKED = 10;

let list: TrackedTitle[] = [];
let loaded = false;
const listeners = new Set<() => void>();

function isValid(t: unknown): t is TrackedTitle {
  if (!t || typeof t !== "object") return false;
  const x = t as Record<string, unknown>;
  return (
    typeof x.type === "string" &&
    typeof x.id === "string" &&
    typeof x.title === "string" &&
    typeof x.releaseDate === "string"
  );
}

function load() {
  if (typeof window === "undefined") return;
  try {
    const raw = window.localStorage.getItem(KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    list = Array.isArray(parsed) ? parsed.filter(isValid).slice(0, MAX_TRACKED) : [];
  } catch {
    list = [];
  }
  loaded = true;
}

function persist() {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(list));
  } catch {
    /* storage unavailable — keep in-memory only */
  }
}

function emit() {
  listeners.forEach((fn) => fn());
}

export function getTrackedList(): TrackedTitle[] {
  if (!loaded) load();
  return list;
}

export function isTracked(type: string, id: string): boolean {
  if (!loaded) load();
  return list.some((t) => t.type === type && t.id === id);
}

/**
 * Add a title to the tracker. The first tracked title stays at index 0 (the
 * big countdown). Returns "added", "exists" (already tracked), or "full"
 * (tracker already has MAX_TRACKED titles).
 */
export function addTracked(t: TrackedTitle): "added" | "exists" | "full" {
  if (!loaded) load();
  if (list.some((x) => x.type === t.type && x.id === t.id)) return "exists";
  if (list.length >= MAX_TRACKED) return "full";
  list = [...list, t];
  persist();
  emit();
  return "added";
}

export function removeTracked(type: string, id: string) {
  if (!loaded) load();
  const next = list.filter((t) => !(t.type === type && t.id === id));
  if (next.length !== list.length) {
    list = next;
    persist();
    emit();
  }
}

/**
 * Reorder the tracked list by moving the item at `fromIndex` to `toIndex`.
 * The first item always becomes the primary (big) countdown.
 */
export function reorderTracked(fromIndex: number, toIndex: number) {
  if (!loaded) load();
  if (fromIndex < 0 || fromIndex >= list.length) return;
  if (toIndex < 0 || toIndex >= list.length) return;
  if (fromIndex === toIndex) return;
  const next = [...list];
  const [moved] = next.splice(fromIndex, 1);
  next.splice(toIndex, 0, moved);
  list = next;
  persist();
  emit();
}

/** Subscribe to tracking changes. Returns an unsubscribe function. */
export function subscribeTracked(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}
