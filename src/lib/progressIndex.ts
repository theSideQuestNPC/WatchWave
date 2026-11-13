// =============================================================
// progressIndex.ts — ONE pass over saved progress, shared by every card.
//
// Cards used to call storage.getAllProgress() and loop over every saved row
// (and, for completion, every completed episode) once per card, per render.
// With a shelf of 20 cards that is thousands of localStorage parses for one
// scroll frame. This module builds the answers once per storage change and
// hands each card a map lookup.
// =============================================================

import { useEffect, useState } from "react";
import type { MediaType } from "./api";
import { storage } from "./storage";
import { latestProgressForTitle } from "./progress";

type LatestProgress = ReturnType<typeof latestProgressForTitle>;

interface Index {
  /** `${type}:${id}` → last watched percentage (0 when none/completed). */
  pct: Map<string, number>;
  /** `${type}:${id}` → latest resume anchor (computed lazily per title). */
  latest: Map<string, LatestProgress>;
  /** `${type}:${id}:${season}` → completed episode numbers. */
  completed: Map<string, number[]>;
  version: number;
}

let index: Index | null = null;
let version = 0;
const listeners = new Map<string, Set<() => void>>();
const allListeners = new Set<() => void>();

function rebuild(): Index {
  version += 1;
  const rows = storage.getAllProgress();
  const done = storage.getCompletedMap();

  // ── Percentage: mirrors getTitlePercentage(), but in a single pass ──
  const best = new Map<string, { pct: number; ts: number }>();
  for (const [pk, row] of Object.entries(rows)) {
    const [pType, idStr, sStr, eStr] = pk.split(":");
    if (done[pk]) continue; // completed titles show no bar
    if (!row?.duration || row.duration <= 0) continue;
    const key = `${pType}:${Number(idStr)}`;
    const pct = Math.min(100, Math.max(0, (row.position / row.duration) * 100));
    const prev = best.get(key);
    if (!prev || row.updatedAt > prev.ts) best.set(key, { pct, ts: row.updatedAt });
  }
  const pct = new Map<string, number>();
  for (const [k, v] of best) pct.set(k, v.pct);

  return { pct, latest: new Map(), completed: new Map(), version };
}

function getIndex(): Index {
  if (!index) index = rebuild();
  return index;
}

/** Invalidate now and let every subscriber re-render on the next frame. */
let flushScheduled = false;
let invalidateAll = false;
const invalidatedTitles = new Set<string>();
function scheduleInvalidate(titleKey?: string) {
  if (titleKey) invalidatedTitles.add(titleKey);
  else invalidateAll = true;
  if (flushScheduled) return;
  flushScheduled = true;
  const flush = () => {
    flushScheduled = false;
    index = null;
    getIndex();
    if (invalidateAll) {
      allListeners.forEach((fn) => fn());
      listeners.forEach((set) => set.forEach((fn) => fn()));
    } else {
      for (const key of invalidatedTitles) listeners.get(key)?.forEach((fn) => fn());
    }
    invalidateAll = false;
    invalidatedTitles.clear();
  };
  if (typeof requestAnimationFrame === "function") requestAnimationFrame(flush);
  else setTimeout(flush, 16);
}

export function invalidateProgressIndex() {
  scheduleInvalidate();
}

if (typeof window !== "undefined") {
  window.addEventListener("pf-storage", (event) => {
    const key = (event as CustomEvent<string>).detail;
    if (key === "batch") scheduleInvalidate();
  });
  window.addEventListener("pf-progress-title", (event) =>
    scheduleInvalidate((event as CustomEvent<string>).detail),
  );
  window.addEventListener("pf-hydrate", () => scheduleInvalidate());
  window.addEventListener("pf-active-profile", () => scheduleInvalidate());
}

/** Current index generation — a cheap dependency for memoisation. */
export function getProgressVersion(): number {
  return getIndex().version;
}

/** Subscribe to progress/completion changes for one title or for all titles. */
export function subscribeProgressIndex(cb: () => void, titleKey?: string): () => void {
  if (!titleKey) {
    allListeners.add(cb);
    return () => allListeners.delete(cb);
  }
  let set = listeners.get(titleKey);
  if (!set) {
    set = new Set();
    listeners.set(titleKey, set);
  }
  set.add(cb);
  return () => {
    set!.delete(cb);
    if (set!.size === 0) listeners.delete(titleKey);
  };
}

/**
 * Re-render cards for the changed title without waking every shelf card on
 * every playback progress write.
 */
export function useProgressTick(type: string, id: number): number {
  const [v, setV] = useState(getProgressVersion);
  useEffect(() => {
    // Catch changes that landed between render and subscribe.
    setV(getProgressVersion());
    return subscribeProgressIndex(() => setV(getProgressVersion()), `${type}:${id}`);
  }, [type, id]);
  return v;
}

export function getTitlePct(type: string, id: number): number {
  return getIndex().pct.get(`${type}:${id}`) ?? 0;
}

export function getLatestProgress(type: MediaType, id: number): LatestProgress {
  const idx = getIndex();
  const key = `${type}:${id}`;
  if (!idx.latest.has(key)) idx.latest.set(key, latestProgressForTitle(type, id));
  return idx.latest.get(key) ?? null;
}

export function getCompletedEpisodesCached(type: MediaType, id: number, season?: number): number[] {
  const idx = getIndex();
  const key = `${type}:${id}:${season ?? "*"}`;
  const hit = idx.completed.get(key);
  if (hit) return hit;
  const list = storage.getCompletedEpisodes(type, id, season);
  idx.completed.set(key, list);
  return list;
}

export function getNextUnwatchedEpisode(
  completedEpisodes: readonly number[],
  season: number,
): { season: number; episode: number } | null {
  const completed = new Set(completedEpisodes);
  if (completed.size === 0) return null;

  let hasWatched = false;
  for (let episode = 1; episode <= Math.max(...completed) + 1; episode++) {
    if (completed.has(episode)) hasWatched = true;
    else if (hasWatched) return { season, episode };
  }
  return null;
}
