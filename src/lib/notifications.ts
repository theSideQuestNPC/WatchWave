/**
 * Notification feed for the navbar bell.
 *
 * There is no push backend here: the feed is derived from data we already have
 * locally — the titles the user tracks, plus the release calendar's own lists
 * (movies, on-air shows, series premieres, seasonal anime) — and "read" state
 * is simply the set of notification keys the user has acknowledged.
 *
 * A notification key is stable per title *per event date*, so acknowledging
 * an alert prevents it from reappearing, while a rescheduled event is new.
 */
import { useCallback, useEffect, useState } from "react";
import type { MediaItem, MediaType } from "@/lib/api";
import type { TrackedTitle } from "@/lib/tracking";

export type AppNotification = {
  key: string;
  type: MediaType;
  /** Numeric for TMDB/AniList-backed titles, string for local-only tracked ids. */
  id: number | string;
  title: string;
  poster?: string | null;
  backdrop?: string | null;
  /** Whole days until the event: 0 = today, negative = just happened. */
  daysLeft: number;
  /** Short status line displayed above the title. */
  headline: string;
  /** Formatted event date, e.g. "Fri 9 Oct". */
  dateLabel: string;
  /** Latest aired episode details, present for released TV episodes. */
  episodeTitle?: string | null;
  episodeTag?: string | null;
  /** Came from the user's own tracked list rather than a public calendar. */
  tracked: boolean;
};

const SEEN_KEY = "ww_notifications_seen_v1";
const DISMISSED_KEY = "ww_notifications_dismissed_v1";
const SEEN_LIMIT = 300;

/** Parse "YYYY-MM-DD" as local midnight so a release date never shifts a day. */
function localMidnight(dateStr?: string | null): Date | null {
  if (!dateStr) return null;
  const clean = String(dateStr).split("T")[0];
  const parts = clean.split("-");
  if (parts.length === 3) {
    const d = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
    return Number.isNaN(d.getTime()) ? null : d;
  }
  const fallback = new Date(dateStr);
  if (Number.isNaN(fallback.getTime())) return null;
  fallback.setHours(0, 0, 0, 0);
  return fallback;
}

export function localToday(): Date {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d;
}

/** Whole days between two local midnights (b − a). */
function daysBetween(a: Date, b: Date): number {
  const aDay = Date.UTC(a.getFullYear(), a.getMonth(), a.getDate());
  const bDay = Date.UTC(b.getFullYear(), b.getMonth(), b.getDate());
  return (bDay - aDay) / 86400000;
}

function dateLabel(d: Date): string {
  return d.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" });
}

function releasedEpisodeTag(season?: number | null, episode?: number | null) {
  if (!season || !episode) return null;
  return `Season ${season}, Episode ${episode}`;
}

function episodeNotification(item: MediaItem, today: Date): AppNotification | null {
  const aired = localMidnight(item.lastEpisodeDate);
  if (!aired || daysBetween(today, aired) !== 0) return null;
  const episodeTag = releasedEpisodeTag(item.lastEpisodeSeason, item.lastEpisodeNumber);
  return {
    key: `episode-${item.type}-${item.id}-${item.lastEpisodeSeason ?? 0}-${item.lastEpisodeNumber ?? 0}-${item.lastEpisodeDate}`,
    type: item.type,
    id: item.id,
    title: item.title,
    poster: item.poster,
    backdrop: item.backdrop,
    daysLeft: 0,
    headline: "New episode released",
    dateLabel: dateLabel(aired),
    episodeTitle: item.lastEpisodeTitle,
    episodeTag,
    tracked: false,
  };
}

/**
 * The release tracker only knows dates, not episode airings. Keep its movie
 * alerts, but require actual aired-episode data before notifying for a series.
 */
export function trackedNotifications(tracked: TrackedTitle[], today: Date): AppNotification[] {
  const out: AppNotification[] = [];
  for (const t of tracked) {
    if (t.type !== "movie") continue;
    const when = localMidnight(t.releaseDate);
    if (!when) continue;
    const daysLeft = daysBetween(today, when);
    if (daysLeft !== 0) continue;
    out.push({
      key: `tracked-${t.type}-${t.id}-${t.releaseDate}`,
      type: t.type,
      id: t.id,
      title: t.title,
      poster: t.poster,
      backdrop: t.backdrop,
      daysLeft,
      headline: "This movie has released",
      dateLabel: dateLabel(when),
      tracked: true,
    });
  }
  return out;
}

/**
 * Movies notify on release day. Series notify only after TMDB confirms an
 * episode has aired, never from a scheduled next-episode date.
 */
export function releaseNotifications(
  items: MediaItem[],
  today: Date,
  limit = 12,
): AppNotification[] {
  const out: AppNotification[] = [];
  const seenIds = new Set<string>();
  for (const item of items) {
    const notification =
      item.type === "movie"
        ? (() => {
            const when = localMidnight(item.releaseDate);
            if (!when || daysBetween(today, when) !== 0) return null;
            return {
              key: `release-movie-${item.id}-${item.releaseDate}`,
              type: item.type,
              id: item.id,
              title: item.title,
              poster: item.poster,
              backdrop: item.backdrop,
              daysLeft: 0,
              headline: "This movie has released",
              dateLabel: dateLabel(when),
              tracked: false,
            } satisfies AppNotification;
          })()
        : episodeNotification(item, today);
    if (!notification) continue;
    const titleKey = `${item.type}-${item.id}`;
    if (seenIds.has(titleKey)) continue;
    seenIds.add(titleKey);
    out.push(notification);
  }
  return out.slice(0, limit);
}

/**
 * Merge both sources: tracked titles always win, with one entry per title.
 */
export function buildNotifications({
  tracked,
  releases,
  today,
}: {
  tracked: TrackedTitle[];
  releases: MediaItem[];
  today: Date;
}): AppNotification[] {
  const seenTitles = new Set<string>();
  const feed: AppNotification[] = [];

  for (const n of trackedNotifications(tracked, today)) {
    seenTitles.add(`${n.type}-${n.id}`);
    feed.push(n);
  }
  const trackedTitles = new Set(tracked.map((item) => `${item.type}-${item.id}`));
  const prioritizedReleases = [...releases].sort((a, b) => {
    const aTracked = trackedTitles.has(`${a.type}-${a.id}`);
    const bTracked = trackedTitles.has(`${b.type}-${b.id}`);
    return Number(bTracked) - Number(aTracked);
  });
  for (const n of releaseNotifications(prioritizedReleases, today)) {
    if (seenTitles.has(`${n.type}-${n.id}`)) continue;
    seenTitles.add(`${n.type}-${n.id}`);
    feed.push({
      ...n,
      tracked: trackedTitles.has(`${n.type}-${n.id}`),
    });
  }

  return feed.sort((a, b) => {
    if (a.daysLeft !== b.daysLeft) return a.daysLeft - b.daysLeft;
    if (a.tracked !== b.tracked) return a.tracked ? -1 : 1;
    return a.title.localeCompare(b.title);
  });
}

/* ── Read state (localStorage, shared across tabs) ─────────────────────── */

let seenKeys: Set<string> | null = null;
let dismissedKeys: Set<string> | null = null;
const listeners = new Set<() => void>();

function loadSeen(): Set<string> {
  if (seenKeys) return seenKeys;
  let parsed: unknown = [];
  try {
    const raw = window.localStorage.getItem(SEEN_KEY);
    parsed = raw ? JSON.parse(raw) : [];
  } catch {
    parsed = [];
  }
  seenKeys = new Set(
    Array.isArray(parsed) ? parsed.filter((k): k is string => typeof k === "string") : [],
  );
  return seenKeys;
}

function persist(keys: Set<string>) {
  try {
    window.localStorage.setItem(SEEN_KEY, JSON.stringify([...keys].slice(-SEEN_LIMIT)));
  } catch {
    /* private mode — read state just won't persist */
  }
}

function loadDismissed(): Set<string> {
  if (dismissedKeys) return dismissedKeys;
  try {
    const raw = window.localStorage.getItem(DISMISSED_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    dismissedKeys = new Set(
      Array.isArray(parsed) ? parsed.filter((key): key is string => typeof key === "string") : [],
    );
  } catch {
    dismissedKeys = new Set();
  }
  return dismissedKeys;
}

function persistDismissed(keys: Set<string>) {
  try {
    window.localStorage.setItem(DISMISSED_KEY, JSON.stringify([...keys].slice(-SEEN_LIMIT)));
  } catch {
    /* private mode — dismissed state just won't persist */
  }
}

function emit() {
  listeners.forEach((fn) => fn());
}

export function getSeenKeys(): Set<string> {
  return loadSeen();
}

export function markNotificationSeen(key: string) {
  const keys = loadSeen();
  if (keys.has(key)) return;
  keys.add(key);
  persist(keys);
  emit();
}

export function markAllNotificationsSeen(keys: string[]) {
  const current = loadSeen();
  let changed = false;
  for (const k of keys) {
    if (!current.has(k)) {
      current.add(k);
      changed = true;
    }
  }
  if (!changed) return;
  persist(current);
  emit();
}

export function dismissNotifications(keys: string[]) {
  const seen = loadSeen();
  const dismissed = loadDismissed();
  let changed = false;
  for (const key of keys) {
    if (!seen.has(key)) {
      seen.add(key);
      changed = true;
    }
    if (!dismissed.has(key)) {
      dismissed.add(key);
      changed = true;
    }
  }
  if (!changed) return;
  persist(seen);
  persistDismissed(dismissed);
  emit();
}

export function subscribeNotifications(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

/** Re-render on changes here or in another tab. */
export function useSeenKeys(): Set<string> {
  const [keys, setKeys] = useState<Set<string>>(() => new Set<string>());
  useEffect(() => {
    setKeys(new Set(loadSeen()));
    const sync = () => setKeys(new Set(loadSeen()));
    const off = subscribeNotifications(sync);
    const onStorage = (e: StorageEvent) => {
      if (e.key === SEEN_KEY) {
        seenKeys = null;
        sync();
      }
    };
    window.addEventListener("storage", onStorage);
    return () => {
      off();
      window.removeEventListener("storage", onStorage);
    };
  }, []);
  return keys;
}

export function useDismissedKeys(): Set<string> {
  const [keys, setKeys] = useState<Set<string>>(() => new Set<string>());
  useEffect(() => {
    setKeys(new Set(loadDismissed()));
    const sync = () => setKeys(new Set(loadDismissed()));
    const off = subscribeNotifications(sync);
    const onStorage = (event: StorageEvent) => {
      if (event.key === DISMISSED_KEY) {
        dismissedKeys = null;
        sync();
      }
    };
    window.addEventListener("storage", onStorage);
    return () => {
      off();
      window.removeEventListener("storage", onStorage);
    };
  }, []);
  return keys;
}

/** Tick once a minute so "today"/"in 2 days" stays honest on a long session. */
export function useToday(): Date {
  const [today, setToday] = useState<Date>(() => localToday());
  useEffect(() => {
    const id = setInterval(() => setToday(localToday()), 60_000);
    return () => clearInterval(id);
  }, []);
  return today;
}

export function useMarkAllSeen() {
  return useCallback((keys: string[]) => markAllNotificationsSeen(keys), []);
}
