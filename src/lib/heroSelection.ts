import type { MediaItem } from "@/lib/api";

const DAY_MS = 24 * 60 * 60 * 1000;
const HERO_RECENT_WINDOW_MS = 2 * 365 * DAY_MS;
const HERO_UPCOMING_WINDOW_MS = 180 * DAY_MS;

export function isRecentHeroItem(item: MediaItem, now = Date.now()): boolean {
  const releaseDate = item.releaseDate?.slice(0, 10);
  const parsedRelease = releaseDate ? Date.parse(releaseDate) : Number.NaN;
  const releaseYear = Number.parseInt(item.year ?? "", 10);
  const timestamp = Number.isFinite(parsedRelease)
    ? parsedRelease
    : Number.isFinite(releaseYear) && releaseYear > 0
      ? Date.UTC(releaseYear, 0, 1)
      : Number.NaN;

  return (
    Number.isFinite(timestamp) &&
    timestamp >= now - HERO_RECENT_WINDOW_MS &&
    timestamp <= now + HERO_UPCOMING_WINDOW_MS
  );
}

export function selectPersonalizedHeroItems(
  items: MediaItem[],
  getMatchScore: (item: MediaItem) => number,
  now = Date.now(),
  limit = 7,
): MediaItem[] {
  return items
    .map((item, index) => ({ item, index }))
    .filter(({ item }) => isRecentHeroItem(item, now))
    .map(({ item, index }) => ({ item, index, score: getMatchScore(item) }))
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .slice(0, limit)
    .map(({ item }) => item);
}
