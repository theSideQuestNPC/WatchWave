import { isTmdbJapaneseAnime, mapTmdb, type MediaItem } from "@/lib/api";
import { getActiveId } from "@/lib/profileDb";
import { recordProgress } from "@/lib/progress";
import { storage } from "@/lib/storage";
import { setInWatchlist, setWatchStatus } from "@/lib/titleState";
import type { TraktSyncPayload } from "./trakt.server";

type JsonRecord = Record<string, unknown>;

function isRecord(value: unknown): value is JsonRecord {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function getRecord(value: unknown, key: string): JsonRecord | null {
  const result = isRecord(value) ? value[key] : null;
  return isRecord(result) ? result : null;
}

function getTmdbId(value: unknown): number | null {
  const ids = getRecord(value, "ids");
  const id = ids?.tmdb;
  return typeof id === "number" && Number.isSafeInteger(id) && id > 0 ? id : null;
}

type MediaWithRuntime = MediaItem & { runtimeMinutes?: number };

async function fetchMedia(tmdbId: number, kind: "movie" | "tv"): Promise<MediaWithRuntime> {
  const response = await fetch(`/api/public/tmdb/${kind}/${tmdbId}`);
  if (!response.ok) throw new Error(`Couldn't load Trakt ${kind} details (${response.status}).`);
  const raw: unknown = await response.json();
  if (!isRecord(raw) || raw.id !== tmdbId) throw new Error("Trakt returned invalid media details.");
  const mapped = mapTmdb(raw, kind);
  const runtime = raw.runtime;
  const episodeRuntime = Array.isArray(raw.episode_run_time) ? raw.episode_run_time[0] : undefined;
  const runtimeMinutes =
    typeof runtime === "number"
      ? runtime
      : typeof episodeRuntime === "number"
        ? episodeRuntime
        : undefined;
  return {
    ...(isTmdbJapaneseAnime(mapped) ? { ...mapped, type: "anime" as const } : mapped),
    runtimeMinutes,
  };
}

async function eachWithConcurrency<T>(
  values: T[],
  concurrency: number,
  visit: (value: T) => Promise<void>,
) {
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(concurrency, values.length) }, async () => {
      while (next < values.length) {
        const index = next++;
        await visit(values[index]);
      }
    }),
  );
}

function mediaFromEntry(entry: unknown, key: "movie" | "show") {
  return getRecord(entry, key);
}

async function applyWatchedMovies(items: unknown[]) {
  await eachWithConcurrency(items, 4, async (entry) => {
    const movie = mediaFromEntry(entry, "movie");
    const id = getTmdbId(movie);
    if (!id) return;
    try {
      setWatchStatus(await fetchMedia(id, "movie"), "watched");
    } catch (error) {
      console.error("[trakt] Couldn't import watched movie", error);
    }
  });
}

async function applyWatchedShows(items: unknown[]) {
  await eachWithConcurrency(items, 4, async (entry) => {
    const show = mediaFromEntry(entry, "show");
    const id = getTmdbId(show);
    if (!id) return;
    const seasons = isRecord(entry) && Array.isArray(entry.seasons) ? entry.seasons : [];
    const showWatchedAt =
      isRecord(entry) && typeof entry.last_watched_at === "string"
        ? Date.parse(entry.last_watched_at)
        : Date.now();
    try {
      const item = await fetchMedia(id, "tv");
      for (const seasonEntry of seasons) {
        if (!isRecord(seasonEntry) || !Array.isArray(seasonEntry.episodes)) continue;
        const seasonNumber =
          typeof seasonEntry.number === "number" &&
          Number.isSafeInteger(seasonEntry.number) &&
          seasonEntry.number >= 0
            ? seasonEntry.number
            : null;
        if (seasonNumber === null) continue;
        for (const episodeEntry of seasonEntry.episodes) {
          if (!isRecord(episodeEntry)) continue;
          const episodeNumber =
            typeof episodeEntry.number === "number" &&
            Number.isSafeInteger(episodeEntry.number) &&
            episodeEntry.number > 0
              ? episodeEntry.number
              : null;
          if (episodeNumber === null) continue;
          const episodeWatchedAt =
            typeof episodeEntry.last_watched_at === "string"
              ? Date.parse(episodeEntry.last_watched_at)
              : showWatchedAt;
          storage.setCompletedAt(
            item.type,
            id,
            item.type === "anime" ? 0 : seasonNumber,
            episodeNumber,
            Number.isFinite(episodeWatchedAt) ? episodeWatchedAt : Date.now(),
          );
        }
      }
    } catch (error) {
      console.error("[trakt] Couldn't import watched episodes", error);
    }
  });
}

async function applyWatchlist(items: unknown[]) {
  await eachWithConcurrency(items, 4, async (entry) => {
    const movie = mediaFromEntry(entry, "movie");
    const show = mediaFromEntry(entry, "show");
    const movieId = getTmdbId(movie);
    const showId = getTmdbId(show);
    if (!movieId && !showId) return;
    try {
      const item = await fetchMedia(movieId ?? showId!, movieId ? "movie" : "tv");
      setInWatchlist(item, true);
    } catch (error) {
      console.error("[trakt] Couldn't import a watchlist title", error);
    }
  });
}

async function applyPlayback(items: unknown[]) {
  await eachWithConcurrency(items, 4, async (entry) => {
    const record = isRecord(entry) ? entry : null;
    if (!record || typeof record.progress !== "number") return;
    const movie = getRecord(record, "movie");
    const show = getRecord(record, "show");
    const movieId = getTmdbId(movie);
    const showId = getTmdbId(show);
    const id = movieId ?? showId;
    if (!id) return;

    try {
      const item = await fetchMedia(id, movieId ? "movie" : "tv");
      const progress = Math.min(100, Math.max(0, record.progress)) / 100;
      if (movieId) {
        const runtime = item.runtimeMinutes ?? 0;
        if (runtime > 0) recordProgress(item, 0, 0, runtime * 60 * progress, runtime * 60, "trakt");
        return;
      }

      const episode = getRecord(record, "episode");
      const season = typeof episode?.season === "number" ? episode.season : 1;
      const episodeNumber = typeof episode?.number === "number" ? episode.number : 1;
      const episodeRuntime = typeof episode?.runtime === "number" ? episode.runtime : undefined;
      const runtime = episodeRuntime ?? item.runtimeMinutes ?? 0;
      if (runtime > 0) {
        recordProgress(item, season, episodeNumber, runtime * 60 * progress, runtime * 60, "trakt");
      }
    } catch (error) {
      console.error("[trakt] Couldn't import in-progress playback", error);
    }
  });
}

export async function applyTraktSync(payload: TraktSyncPayload) {
  if (!getActiveId()) throw new Error("Choose an active profile before syncing Trakt.");
  await Promise.all([
    applyWatchedMovies(payload.watchedMovies),
    applyWatchedShows(payload.watchedShows),
    applyPlayback(payload.playback),
    applyWatchlist(payload.watchlist),
  ]);
}
