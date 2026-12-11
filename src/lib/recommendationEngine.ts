// =============================================================
// recommendationEngine.ts
// Scores how likely the user is to enjoy a title based on profile signals,
// with time decay and a popularity/rating fallback for cold starts.
// =============================================================

import { getAllTitleStates, type TitleState } from "@/lib/titleState";
import { getActiveId, getCurrentUserId, isGuestMode } from "@/lib/profileDb";
import { type MediaItem } from "@/lib/api";
import { getOnboardingGenres } from "@/lib/onboardingPreferences";
import { setItemSafe } from "@/lib/safeStorage";
import { collectionsForTitle, USER_COLLECTIONS_EVENT } from "@/lib/userCollections";

// How strongly each signal moves a genre's affinity. These match the point
// values shown in the UI: fire-like +15, normal like +7, My List +10, watched
// +3, dropped −15, dislike −7, disgust −15. One disliked vs disgusted state
// differ only in intensity, so both live on the same axis but with two tiers.
const W_FIRE_LIKE = 15;
const W_THUMB_LIKE = 7;
const W_LIST = 10;
const W_WATCHED = 3;
const W_DROPPED = -15;
const W_DISLIKE = -7;
const W_DISGUST = -15;
const W_COLLECTION = 6;

// Genre name mapping (TMDB IDs → normalized names)
const TMDB_GENRES: Record<number, string> = {
  28: "action",
  12: "adventure",
  16: "animation",
  35: "comedy",
  80: "crime",
  99: "documentary",
  18: "drama",
  10751: "family",
  14: "fantasy",
  36: "history",
  27: "horror",
  10402: "music",
  9648: "mystery",
  10749: "romance",
  878: "sci-fi",
  53: "thriller",
  10752: "war",
  37: "western",
};

// ── Persistent genre memory ──────────────────────────────────
// The user's liked / watched / listed titles are stored without genre data,
// so we remember each title's genres the first time we see it. Persisting per
// profile means match scores stay meaningful after a reload instead of
// collapsing to a meaningless default.
const genreCache = new Map<string, string[]>();
let loadedFor: string | null = null;

function storeKey(): string | null {
  const pid = getActiveId();
  return pid ? `ww_genres_${pid}` : null;
}

function loadGenreCache(): void {
  if (typeof window === "undefined") return;
  const key = storeKey();
  if (!key || loadedFor === key) return;
  loadedFor = key;
  genreCache.clear();
  try {
    const raw = window.localStorage.getItem(key);
    if (raw) {
      const obj = JSON.parse(raw) as Record<string, string[]>;
      for (const [k, v] of Object.entries(obj)) {
        if (Array.isArray(v)) genreCache.set(k, v);
      }
    }
  } catch {
    /* corrupt cache — start clean */
  }
}

let persistTimer: ReturnType<typeof setTimeout> | null = null;
function persistGenreCache(): void {
  if (typeof window === "undefined") return;
  if (persistTimer) return;
  persistTimer = setTimeout(() => {
    persistTimer = null;
    const key = storeKey();
    if (!key) return;
    try {
      window.localStorage.setItem(key, JSON.stringify(Object.fromEntries(genreCache)));
    } catch {
      /* quota — ignore */
    }
  }, 500);
}

/** Real genre names for a media item (type labels excluded). */
function realGenres(item: MediaItem): string[] {
  const out: string[] = [];
  const any = item as any;
  if (Array.isArray(any.genres)) {
    for (const g of any.genres) {
      if (typeof g === "string" && g.trim()) out.push(g.trim().toLowerCase());
      else if (g && typeof g.name === "string") out.push(g.name.trim().toLowerCase());
    }
  }
  if (out.length === 0 && Array.isArray(any.genre_ids)) {
    for (const id of any.genre_ids) {
      const name = TMDB_GENRES[id];
      if (name) out.push(name);
    }
  }
  return Array.from(new Set(out));
}

/** Register genre info for a title so the engine can score with real data. */
export function cacheItemGenres(item: MediaItem): void {
  loadGenreCache();
  const key = `${item.type}:${item.id}`;
  const genres = realGenres(item);
  if (genres.length === 0) return;
  const existing = genreCache.get(key);
  if (existing && existing.length >= genres.length) return;
  genreCache.set(key, genres);
  persistGenreCache();
  // New genre knowledge can change every score.
  invalidateRecommendationCache();
}

// ── Taste index ──────────────────────────────────────────────
let _lastStateHash = "";
let _scoreMemo = new Map<string, number>();
const DAY_MS = 24 * 60 * 60 * 1000;
const SIGNAL_HALF_LIFE_DAYS = 60;

function signalWeight(state: TitleState, scale = 1): number {
  let weight = 0;
  // Explicit dislike tier: disgust hits harder than a plain dislike.
  if (state.disliked) {
    weight = state.dislikeKind === "disgust" ? W_DISGUST : W_DISLIKE;
  }
  // Explicit like tier: fire (love it) counts for ~2x a thumbs-up.
  else if (state.liked) weight = state.likeKind === "fire" ? W_FIRE_LIKE : W_THUMB_LIKE;
  else if (state.watchStatus === "watched") weight = W_WATCHED;
  else if (state.watchStatus === "dropped") weight = W_DROPPED;
  else if (state.inWatchlist) weight = W_LIST;
  return weight * scale;
}

function profileMatchKey(): string {
  return getActiveId() ?? getCurrentUserId() ?? "local";
}

function excludedTitlesKey(): string {
  return `ww_match_exclusions_${profileMatchKey()}`;
}

function getExcludedTitles(): Set<string> {
  if (typeof window === "undefined") return new Set();
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(excludedTitlesKey()) ?? "[]");
    return new Set(
      Array.isArray(parsed) ? parsed.filter((key): key is string => typeof key === "string") : [],
    );
  } catch {
    return new Set();
  }
}

export function isMatchScoreExcluded(item: MediaItem): boolean {
  return getExcludedTitles().has(`${item.type}:${item.id}`);
}

export function setMatchScoreExcluded(item: MediaItem, excluded: boolean): boolean {
  if (typeof window === "undefined") return false;
  try {
    const titles = getExcludedTitles();
    const key = `${item.type}:${item.id}`;
    if (excluded) titles.add(key);
    else titles.delete(key);
    if (!setItemSafe(excludedTitlesKey(), JSON.stringify([...titles]))) return false;
    invalidateRecommendationCache();
    window.dispatchEvent(new Event("ww-match-score-reset"));
    return true;
  } catch {
    return false;
  }
}

/**
 * Score a title against profile taste and global quality signals.
 * The public score stays in a believable 60-99% range.
 */
export function getMatchPercentile(item: MediaItem): number {
  if (isGuestMode()) return 0;
  cacheItemGenres(item);
  loadGenreCache();

  const resetAt = getMatchScoreResetAt();
  const signalScale = getMatchScoreScale();
  const preferences = getOnboardingGenres(getCurrentUserId()).map(normalizeGenre);
  const states = getAllTitleStates().filter((state) => state.updatedAt > resetAt);
  const excludedTitles = getExcludedTitles();
  const today = Math.floor(Date.now() / DAY_MS);
  const hash =
    states
      .map(
        (s) =>
          `${s.type}${s.id}:${s.liked ? (s.likeKind ?? "thumb") : ""}${s.disliked ? (s.dislikeKind ?? "normal") : ""}${s.inWatchlist ? 1 : 0}${s.watchStatus ?? ""}:${s.updatedAt}`,
      )
      .join(",") +
    `|${preferences.join(",")}|${resetAt}|${signalScale}|${today}|${[...excludedTitles].sort().join(",")}`;
  if (_lastStateHash !== hash) {
    _lastStateHash = hash;
    _scoreMemo = new Map();
  }

  const memoKey = `${item.type}:${item.id}`;
  const memo = _scoreMemo.get(memoKey);
  if (memo !== undefined) return memo;

  const itemGenres = genreCache.get(memoKey) ?? realGenres(item);
  const itemGenreSet = new Set(itemGenres.map(normalizeGenre));
  const itemDecade = getDecade(item.year);
  const collectionCount = collectionsForTitle(item.type, item.id).length;
  let netSignal = Math.min(18, collectionCount * W_COLLECTION);
  let evidence = collectionCount > 0 ? 1 : 0;
  const genreExposure = new Map<string, number>();
  const candidateState = states.find((state) => state.type === item.type && state.id === item.id);

  for (const state of states) {
    if (excludedTitles.has(`${state.type}:${state.id}`)) continue;
    const weight = signalWeight(state, signalScale);
    if (weight === 0) continue;
    const decay = signalDecay(state.updatedAt);
    const decayedWeight = weight * decay;
    evidence += (Math.abs(weight) / 15) * decay;

    if (state.type === item.type && state.id === item.id) {
      netSignal += decayedWeight;
      continue;
    }
    const g = genreCache.get(`${state.type}:${state.id}`) ?? [];
    const normalizedGenres = g.map(normalizeGenre);
    let similarity = 0;
    if (itemGenreSet.size > 0 && normalizedGenres.length > 0) {
      const overlap = normalizedGenres.filter((genre) => itemGenreSet.has(genre)).length;
      similarity = overlap / Math.max(itemGenreSet.size, normalizedGenres.length);
    }
    if (state.type === item.type) similarity += 0.12;
    if (itemDecade && itemDecade === getDecade(state.year)) similarity += 0.08;
    similarity = Math.min(1, similarity);
    netSignal += decayedWeight * similarity;

    if (weight > 0) {
      for (const genre of normalizedGenres) {
        if (itemGenreSet.has(genre)) {
          genreExposure.set(genre, (genreExposure.get(genre) ?? 0) + decay);
        }
      }
    }
  }

  const rating =
    typeof item.rating === "number" && Number.isFinite(item.rating)
      ? Math.max(0, Math.min(10, item.rating))
      : null;
  const popularity =
    typeof item.popularity === "number" && Number.isFinite(item.popularity)
      ? Math.max(0, item.popularity)
      : 0;
  const qualityScore =
    (rating === null ? 68 : 63 + rating * 3.2) + Math.min(5, Math.log1p(popularity) * 0.8);
  const personalScore = 80 + 20 * Math.tanh(netSignal / 24);
  const personalWeight = evidence / (evidence + 2.5);
  let result = qualityScore * (1 - personalWeight) + personalScore * personalWeight;
  if (candidateState?.watchStatus === "watched") result -= 9;
  if (candidateState?.watchStatus === "dropped") result -= 18;
  if (candidateState?.watchStatus === "watching" || candidateState?.watchStatus === "paused") {
    result += 4;
  }

  const normalizedItemGenres = [...itemGenreSet];
  const preferenceMatch = preferences.some((genre) =>
    genre === "anime" ? item.type === "anime" : normalizedItemGenres.includes(genre),
  );
  if (preferenceMatch) result += 5;

  if (itemGenreSet.size > 0) {
    const rarity =
      [...itemGenreSet].reduce((sum, genre) => sum + 1 / (1 + (genreExposure.get(genre) ?? 0)), 0) /
      itemGenreSet.size;
    result += rarity * 2.5;
  }

  const score = clamp(result);
  _scoreMemo.set(memoKey, score);
  return score;
}

/** A concise explanation for the strongest available profile signal. */
export function getMatchReason(item: MediaItem): string {
  cacheItemGenres(item);
  loadGenreCache();
  if (getExcludedTitles().has(`${item.type}:${item.id}`)) {
    return "Excluded from your taste profile";
  }
  const itemGenres = new Set(
    (genreCache.get(`${item.type}:${item.id}`) ?? realGenres(item)).map(normalizeGenre),
  );
  const preferences = getOnboardingGenres(getCurrentUserId()).map(normalizeGenre);
  const states = getAllTitleStates().filter((state) => state.updatedAt > getMatchScoreResetAt());
  const excludedTitles = getExcludedTitles();
  const genreAffinity = new Map<string, number>();

  for (const state of states) {
    if (excludedTitles.has(`${state.type}:${state.id}`)) continue;
    const weight = signalWeight(state);
    if (weight <= 0) continue;
    for (const genre of genreCache.get(`${state.type}:${state.id}`) ?? []) {
      const normalized = normalizeGenre(genre);
      if (itemGenres.has(normalized)) {
        genreAffinity.set(
          normalized,
          (genreAffinity.get(normalized) ?? 0) + weight * signalDecay(state.updatedAt),
        );
      }
    }
  }

  const bestGenre = [...genreAffinity.entries()].sort((a, b) => b[1] - a[1])[0];
  if (bestGenre?.[1] > 0) {
    const label = bestGenre[0].replace(/\b\w/g, (letter) => letter.toUpperCase());
    return `Matches your love of ${label}`;
  }
  if (
    preferences.some((genre) => (genre === "anime" ? item.type === "anime" : itemGenres.has(genre)))
  ) {
    return "Matches a genre you picked";
  }
  if (typeof item.rating === "number" && item.rating >= 7.5) return "A highly rated pick";
  return "Based on your viewing patterns";
}

function matchScoreResetKey(): string {
  return `ww_match_score_reset_${profileMatchKey()}`;
}

function matchScoreScaleKey(): string {
  return `ww_match_score_scale_${profileMatchKey()}`;
}

function getMatchScoreScale(): number {
  if (typeof window === "undefined") return 1;
  try {
    const value = Number(window.localStorage.getItem(matchScoreScaleKey()));
    return Number.isFinite(value) && value > 0 && value <= 1 ? value : 1;
  } catch {
    return 1;
  }
}

function getMatchScoreResetAt(): number {
  if (typeof window === "undefined") return 0;
  try {
    const value = Number(window.localStorage.getItem(matchScoreResetKey()));
    return Number.isFinite(value) ? value : 0;
  } catch {
    return 0;
  }
}

export function resetMatchScore(): boolean {
  if (typeof window === "undefined") return false;
  try {
    const scale = Math.max(0.0625, getMatchScoreScale() * 0.5);
    if (!setItemSafe(matchScoreScaleKey(), String(scale))) return false;
    invalidateRecommendationCache();
    window.dispatchEvent(new Event("ww-match-score-reset"));
    return true;
  } catch {
    return false;
  }
}

function normalizeGenre(genre: string): string {
  const normalized = genre.trim().toLowerCase();
  if (normalized === "science fiction" || normalized === "sci fi") return "sci-fi";
  return normalized;
}

function signalDecay(updatedAt: number): number {
  if (!Number.isFinite(updatedAt) || updatedAt <= 0) return 1;
  const daysAgo = Math.max(0, (Date.now() - updatedAt) / DAY_MS);
  return Math.pow(0.5, daysAgo / SIGNAL_HALF_LIFE_DAYS);
}

function getDecade(year?: string): number | null {
  if (!year) return null;
  const parsed = Number.parseInt(year.slice(0, 4), 10);
  return Number.isFinite(parsed) && parsed >= 1880 ? Math.floor(parsed / 10) * 10 : null;
}

function clamp(n: number): number {
  return Math.round(Math.max(60, Math.min(99, n)));
}

/** Invalidate cached scores. Call after title states change. */
export function invalidateRecommendationCache(): void {
  _lastStateHash = "";
  _scoreMemo = new Map();
}

if (typeof window !== "undefined") {
  window.addEventListener(USER_COLLECTIONS_EVENT, invalidateRecommendationCache);
}
