// Central progress-recorder used by the player.
// Every progress tick:
//   1. writes the position/duration to storage.setProgress
//   2. mirrors the row into "Continue Watching"
//   3. auto-promotes the title's watchStatus to "watching" when the user
//      hasn't explicitly parked it in paused/dropped
//
// Also exposes getContinueRow() which merges Continue Watching with the
// per-title watchStatus map, sorted by most recent progress across the
// four statuses (watching/paused/dropped + watchlist as separate field).
import type { MediaItem, MediaType } from "./api";
import { shouldInitializeWatching, shouldMarkWatchedOnFinish } from "./playbackStatus";
import { storage, type ContinueItem, type ProgressRow } from "./storage";
import {
  getAllTitleStates,
  getTitleState,
  setWatchStatus,
  WATCH_STATUSES,
  type TitleState,
} from "./titleState";

// A row counts as "in progress" (worthy of Continue Watching) only after the
// user has actually pressed play and the provider has emitted a real
// position. Watchlist / paused / dropped titles with zero playback do NOT
// belong here — that was the bug: adding a title to Watchlist made it
// appear in Continue Watching before it had been watched at all.
const MIN_POSITION_SEC = 5;
// Per-page-session memory: episode key -> saw a near-start position.
// Used to distinguish a real re-watch from a provider reporting garbage.
const session = new Map<string, boolean>();

// Helper to check if all episodes are completed for TV/anime
function checkAllEpisodesCompleted(item: MediaItem): boolean {
  // This is a simplified check - in a real implementation you'd need
  // to access the seasons data and check all episodes across all seasons
  // For now, we'll just check if the current episode is completed
  // The full implementation would need access to the seasons data
  return false; // Placeholder - would need seasons data to implement properly
}

export function recordProgress(
  item: MediaItem,
  season: number,
  episode: number,
  position: number,
  duration: number,
  provider?: string,
  completed = false,
) {
  if (!item || !item.id) return;
  const isTv = item.type === "tv";
  const isAnime = item.type === "anime";
  const s = isTv ? season : 0;
  const e = isTv || isAnime ? episode : 0;

  const wasCompleted = storage.isCompleted(item.type, item.id, s, e);

  // Sticky-completed (hard): once an episode is marked complete, later ticks
  // from a flaky provider (or a fresh iframe reporting position 0 as the user
  // exits the player) must never un-check it or resurrect a Continue row.
  if (wasCompleted) {
    storage.removeContinue(item.id, item.type);
    return;
  }

  // Trivial ticks (a fresh iframe emitting 0–4s, or a player that never
  // starts) must not touch the anchor: writing one creates a brand-new row
  // stamped NOW, which out-ranks the real S3:E4 progress and made the next
  // Resume from the card play the wrong season.
  if (position >= MIN_POSITION_SEC) {
    storage.setProgress(item.type, item.id, s, e, position, duration, provider);
  }

  const ratio = duration > 0 ? position / duration : 0;

  if (completed) {
    if (!storage.isCompleted(item.type, item.id, s, e)) {
      storage.toggleCompleted(item.type, item.id, s, e);
    }
    storage.removeContinue(item.id, item.type);
  } else if (position >= MIN_POSITION_SEC) {
    storage.pushContinue({
      ...item,
      season: isTv ? season : undefined,
      episode: isTv || isAnime ? episode : undefined,
      position,
      duration,
      progress: ratio || undefined,
    });
  }

  // Auto-promote to "watching" once real playback started, unless the user
  // already set paused/dropped. Does NOT put the title on My List — watchlist
  // is only set via the explicit + button.
  // A finished movie is Watched, matching its Rewatch button. Shows are
  // promoted by the details page, which knows the full episode list.
  const cur = getTitleState(item.type, item.id);
  if (completed && item.type === "movie") {
    if (shouldMarkWatchedOnFinish(cur?.watchStatus)) void setWatchStatus(item, "watched");
  } else if (position >= MIN_POSITION_SEC) {
    if (shouldInitializeWatching(cur?.watchStatus)) {
      void setWatchStatus(item, "watching");
    }
  }
}

// Remove a title from Continue Watching and clear all saved playback markers.
export function removeFromContinue(type: MediaType, id: number) {
  storage.clearPlaybackFor(type, id);
}

// Latest progress row (across all seasons/episodes) for a given title.
// Used by the title page to auto-resume at the last-watched episode + time
// when the user opens a title from Continue Watching.
//
// Important: the newest row wins even when it is already completed — in that
// case we advance to the NEXT episode at position 0 instead of falling back to
// an older, unfinished episode (that fallback was resuming the wrong episode).
// The Continue Watching row is treated as authoritative when it is at least as
// fresh as the newest progress row, so what the card shows is what plays.
export function latestProgressForTitle(
  type: MediaType,
  id: number,
): {
  season: number;
  episode: number;
  position: number;
  duration: number;
  updatedAt: number;
} | null {
  const progress = storage.getAllProgress();
  let newest: { season: number; episode: number; row: ProgressRow } | null = null;
  for (const [pk, row] of Object.entries(progress)) {
    const [pType, idStr, sStr, eStr] = pk.split(":");
    if (pType !== type || Number(idStr) !== id) continue;
    // Abandoned provider ticks must not out-rank real progress, but a manually
    // completed episode is a fresh resume anchor even though it has no position.
    if ((row.position ?? 0) < MIN_POSITION_SEC && !row.completed) continue;
    if (!newest || row.updatedAt > newest.row.updatedAt) {
      newest = { season: Number(sStr) || 0, episode: Number(eStr) || 0, row };
    }
  }

  // Continue Watching entry for this title (kept in sync by recordProgress).
  const contItem = storage.getContinue().find((c) => c.type === type && c.id === id);
  const contUpdated = contItem?.updatedAt ?? 0;

  if (contItem && (!newest || (!newest.row.completed && contUpdated >= newest.row.updatedAt))) {
    // Prefer the Continue Watching entry's season/episode when present (it is
    // the authoritative resume anchor), but fall back to the progress row's
    // season when the continue entry was created before season tracking existed
    // (or was hydrated from a cloud row that omitted the field). Using 0 there
    // would send the player to Season 1 with the right episode number.
    const s = type === "tv" ? (contItem.season ?? newest?.season ?? 0) : 0;
    const e = type === "tv" || type === "anime" ? (contItem.episode ?? newest?.episode ?? 0) : 0;
    if (!storage.isCompleted(type, id, s, e)) {
      return {
        season: s,
        episode: e,
        position: contItem.position ?? 0,
        duration: contItem.duration ?? 0,
        updatedAt: contUpdated,
      };
    }
  }

  if (!newest) return null;

  const isEpisodic = type === "tv" || type === "anime";
  if (storage.isCompleted(type, id, newest.season, newest.episode)) {
    if (!isEpisodic) return null;
    // Finished this episode — resume at the start of the next one.
    return {
      season: newest.season,
      episode: newest.episode + 1,
      position: 0,
      duration: 0,
      updatedAt: newest.row.updatedAt,
    };
  }

  return {
    season: newest.season,
    episode: newest.episode,
    position: newest.row.position,
    duration: newest.row.duration,
    updatedAt: newest.row.updatedAt,
  };
}

// Continue Watching row: ONLY titles the user actually started watching.
// A watch-status alone (e.g. "watchlist") no longer surfaces a row here —
// the user must have pressed play and produced real progress. Rows are
// sorted by most recent progress across the four statuses.
export function getContinueRow(): ContinueItem[] {
  const cont = storage.getContinue();
  const progress = storage.getAllProgress();

  const byKey = new Map<string, { it: ContinueItem; ts: number; hasStatus: boolean }>();

  const seed = (it: ContinueItem, ts: number, hasStatus: boolean) => {
    const k = `${it.type}_${it.id}`;
    const prev = byKey.get(k);
    if (!prev || ts > prev.ts) byKey.set(k, { it, ts, hasStatus });
    else if (!prev.hasStatus && hasStatus) prev.hasStatus = true;
  };

  // 1. Existing continue rows (best metadata: season/episode/position).
  for (const it of cont) {
    // Skip anything already marked completed.
    if (storage.isCompleted(it.type, it.id, it.season ?? 0, it.episode ?? 0)) continue;
    // Require actual playback progress.
    if (!it.position || it.position < MIN_POSITION_SEC) continue;
    const st = getTitleState(it.type, it.id);
    if (st?.watchStatus === "watched") continue;
    const p = storage.getProgress(it.type, it.id, it.season ?? 0, it.episode ?? 0);
    const ts = Math.max(p?.updatedAt ?? 0, it.updatedAt ?? 0);
    seed(it, ts, !!st?.watchStatus);
  }

  // 2. Progress rows the continue list doesn't know about (self-heal).
  for (const [pk, row] of Object.entries(progress)) {
    // key shape: `${type}:${id}:${season}:${episode}`
    const [type, idStr, sStr, eStr] = pk.split(":");
    const id = Number(idStr);
    const s = Number(sStr);
    const e = Number(eStr);
    if (!type || !id) continue;
    if (!row.position || row.position < MIN_POSITION_SEC) continue;
    if (storage.isCompleted(type as MediaType, id, s, e)) continue;
    const k = `${type}_${id}`;
    if (byKey.has(k)) {
      const cur = byKey.get(k)!;
      if ((row.updatedAt ?? 0) > cur.ts) {
        cur.it = {
          ...cur.it,
          season: s || cur.it.season,
          episode: e || cur.it.episode,
          position: row.position,
          duration: row.duration,
          progress: row.duration > 0 ? row.position / row.duration : cur.it.progress,
          updatedAt: row.updatedAt,
        };
        cur.ts = row.updatedAt;
      }
      continue;
    }
    const st = getTitleState(type as MediaType, id);
    if (!st) continue; // no metadata to render
    if (st.watchStatus === "watched") continue;
    const it: ContinueItem = {
      type: st.type,
      id: st.id,
      title: st.title,
      poster: st.poster ?? "",
      backdrop: st.backdrop ?? "",
      year: st.year ?? "",
      rating: st.rating ?? 0,
      overview: st.overview ?? "",
      season: s || undefined,
      episode: e || undefined,
      position: row.position,
      duration: row.duration,
      progress: row.duration > 0 ? row.position / row.duration : undefined,
      updatedAt: row.updatedAt,
    };
    seed(it, row.updatedAt, !!st.watchStatus);
  }

  const scored = Array.from(byKey.values());
  scored.sort((a, b) => b.ts - a.ts);
  return scored.map((s) => s.it);
}

export function getContinueRowFor(
  status: "watching" | "paused" | "dropped" | "watchlist",
): ContinueItem[] {
  return getContinueRow().filter((it) => {
    const st = getTitleState(it.type as MediaType, it.id);
    if (status === "watchlist") {
      return st?.inWatchlist;
    }
    return st?.watchStatus === status;
  });
}

// Latest percentage (0-100) watched across all seasons/episodes for a title.
// Used by cards to render a thin Netflix-style progress bar. Returns 0 when
// the title is already completed or has no meaningful progress.
export function getTitlePercentage(type: MediaType, id: number): number {
  const progress = storage.getAllProgress();
  let best: { pct: number; ts: number } | null = null;
  for (const [pk, row] of Object.entries(progress)) {
    const [pType, idStr, sStr, eStr] = pk.split(":");
    if (pType !== type || Number(idStr) !== id) continue;
    if (storage.isCompleted(type, id, Number(sStr) || 0, Number(eStr) || 0)) continue;
    if (!row.duration || row.duration <= 0) continue;
    const pct = Math.min(100, Math.max(0, (row.position / row.duration) * 100));
    if (!best || row.updatedAt > best.ts) best = { pct, ts: row.updatedAt };
  }
  return best?.pct ?? 0;
}

// ── "Because you watched X" seeds ─────────────────────────────────────────
// The seed for each catalog is the title this profile watched the MOST, not
// simply the newest one: score = total watched seconds + completed episodes.
//
// Playback and "marked as watched" are independent actions in this app — a
// viewer can press play for an hour without ever marking anything, and can mark
// a title watched without playing it. The seed therefore walks down three
// levels instead of demanding both, which is what used to leave the row
// invisible on a profile that had clearly watched plenty:
//   1. marked watched AND actually played  (the strongest signal)
//   2. actually played, whatever its status (marking is optional)
//   3. marked watched with no playback yet (most recently marked first)
export function mostWatchedByType(type: MediaType): MediaItem | null {
  const progress = storage.getAllProgress();
  const scores = new Map<number, number>();
  for (const [pk, row] of Object.entries(progress)) {
    const [pType, idStr] = pk.split(":");
    if (pType !== type) continue;
    const id = Number(idStr);
    if (!id || !row?.position) continue;
    const done = row.duration > 0 && row.position / row.duration >= 0.9;
    scores.set(id, (scores.get(id) ?? 0) + row.position + (done ? 1800 : 0));
  }

  const states = getAllTitleStates().filter((t) => t.type === type);
  const toItem = (st: TitleState): MediaItem => ({
    id: st.id,
    type: st.type,
    title: st.title,
    overview: st.overview ?? "",
    poster: st.poster ?? "",
    backdrop: st.backdrop ?? "",
    year: st.year,
    rating: st.rating,
  });

  const pickBest = (candidates: TitleState[]): TitleState | null => {
    let best: TitleState | null = null;
    for (const st of candidates) {
      const score = scores.get(st.id) ?? 0;
      const bestScore = best ? (scores.get(best.id) ?? 0) : -1;
      if (!best || score > bestScore || (score === bestScore && st.updatedAt > best.updatedAt)) {
        best = st;
      }
    }
    return best;
  };

  const markedWatched = states.filter((st) => st.watchStatus === "watched");

  const watchedAndPlayed = pickBest(markedWatched.filter((st) => (scores.get(st.id) ?? 0) > 0));
  if (watchedAndPlayed) return toItem(watchedAndPlayed);

  const played = pickBest(states.filter((st) => (scores.get(st.id) ?? 0) > 0));
  if (played) return toItem(played);

  const recentlyMarked = [...markedWatched].sort((a, b) => b.updatedAt - a.updatedAt)[0];
  return recentlyMarked ? toItem(recentlyMarked) : null;
}
