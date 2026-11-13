import { isTmdbJapaneseAnime, mapTmdb, type MediaItem } from "@/lib/api";
import { getActiveId } from "@/lib/profileDb";
import { recordProgress } from "@/lib/progress";
import { storage } from "@/lib/storage";
import { setInWatchlist, setWatchStatus } from "@/lib/titleState";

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
  const numericId = typeof id === "string" ? Number(id) : id;
  return typeof numericId === "number" && Number.isSafeInteger(numericId) && numericId > 0
    ? numericId
    : null;
}

type MediaWithRuntime = MediaItem & { runtimeMinutes?: number };

async function fetchMedia(tmdbId: number, kind: "movie" | "tv"): Promise<MediaWithRuntime> {
  const response = await fetch(`/api/public/tmdb/${kind}/${tmdbId}`);
  if (!response.ok) throw new Error(`Couldn't load Simkl ${kind} details (${response.status}).`);
  const raw: unknown = await response.json();
  if (!isRecord(raw) || raw.id !== tmdbId) {
    throw new Error("Simkl returned invalid media details.");
  }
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

function getMediaEntry(entry: unknown, keys: string[]) {
  for (const key of keys) {
    const media = getRecord(entry, key);
    if (media) return media;
  }
  return null;
}

function isCompleted(entry: unknown): boolean {
  if (!isRecord(entry)) return false;
  const status = typeof entry.status === "string" ? entry.status.toLowerCase() : "";
  return (
    status === "completed" ||
    status === "watched" ||
    entry.completed === true ||
    entry.watched === true
  );
}

function isWatchedMovie(entry: unknown): boolean {
  return isCompleted(entry) || (isRecord(entry) && typeof entry.last_watched_at === "string");
}

function isOnWatchlist(entry: unknown): boolean {
  return isRecord(entry) && typeof entry.status === "string" && entry.status === "plantowatch";
}

async function applyWatchedMovies(items: unknown[]) {
  await eachWithConcurrency(items, 4, async (entry) => {
    if (!isWatchedMovie(entry)) return;
    const movie = getMediaEntry(entry, ["movie"]);
    const id = getTmdbId(movie);
    if (!id) return;
    try {
      setWatchStatus(await fetchMedia(id, "movie"), "watched");
    } catch (error) {
      console.error("[simkl] Couldn't import watched movie", error);
    }
  });
}

async function applyWatchedShows(items: unknown[]) {
  await eachWithConcurrency(items, 4, async (entry) => {
    const show = getMediaEntry(entry, ["show", "anime"]);
    const id = getTmdbId(show);
    if (!id) return;
    const parent = isRecord(entry) ? entry : null;
    const seasons = parent && Array.isArray(parent.seasons) ? parent.seasons : [];
    const hasWatchedEpisodes = seasons.some(
      (season) =>
        isRecord(season) &&
        Array.isArray(season.episodes) &&
        season.episodes.some(
          (episode) =>
            isRecord(episode) &&
            (episode.watched === true ||
              episode.completed === true ||
              typeof episode.last_watched_at === "string" ||
              typeof episode.watched_at === "string"),
        ),
    );
    if (!isCompleted(entry) && !hasWatchedEpisodes) return;
    try {
      const item = await fetchMedia(id, "tv");
      let completedEpisodes = 0;
      for (const seasonEntry of seasons) {
        if (!isRecord(seasonEntry) || !Array.isArray(seasonEntry.episodes)) continue;
        const season =
          typeof seasonEntry.number === "number" && Number.isSafeInteger(seasonEntry.number)
            ? seasonEntry.number
            : null;
        if (season === null) continue;
        for (const episodeEntry of seasonEntry.episodes) {
          if (!isRecord(episodeEntry)) continue;
          if (
            episodeEntry.watched !== true &&
            episodeEntry.completed !== true &&
            typeof episodeEntry.last_watched_at !== "string" &&
            typeof episodeEntry.watched_at !== "string"
          ) {
            continue;
          }
          const episode =
            typeof episodeEntry.number === "number" && Number.isSafeInteger(episodeEntry.number)
              ? episodeEntry.number
              : null;
          if (episode === null) continue;
          const watchedAt =
            typeof episodeEntry.last_watched_at === "string"
              ? Date.parse(episodeEntry.last_watched_at)
              : typeof episodeEntry.watched_at === "string"
                ? Date.parse(episodeEntry.watched_at)
                : typeof parent?.last_watched_at === "string"
                  ? Date.parse(parent.last_watched_at)
                  : Date.now();
          storage.setCompletedAt(
            item.type,
            id,
            item.type === "anime" ? 0 : season,
            episode,
            Number.isFinite(watchedAt) ? watchedAt : Date.now(),
          );
          completedEpisodes += 1;
        }
      }
      if (completedEpisodes === 0 && isCompleted(parent)) setWatchStatus(item, "watched");
    } catch (error) {
      console.error("[simkl] Couldn't import watched episodes", error);
    }
  });
}

async function applyWatchlist(items: unknown[]) {
  await eachWithConcurrency(items, 4, async (entry) => {
    if (!isOnWatchlist(entry)) return;
    const movie = getMediaEntry(entry, ["movie"]);
    const show = getMediaEntry(entry, ["show", "anime"]);
    const movieId = getTmdbId(movie);
    const showId = getTmdbId(show);
    if (!movieId && !showId) return;
    try {
      setInWatchlist(await fetchMedia(movieId ?? showId!, movieId ? "movie" : "tv"), true);
    } catch (error) {
      console.error("[simkl] Couldn't import a watchlist title", error);
    }
  });
}

async function applyPlayback(items: unknown[]) {
  await eachWithConcurrency(items, 4, async (entry) => {
    if (!isRecord(entry) || typeof entry.progress !== "number") return;
    const movie = getRecord(entry, "movie");
    const show = getRecord(entry, "show") ?? getRecord(entry, "anime");
    const movieId = getTmdbId(movie);
    const showId = getTmdbId(show);
    const id = movieId ?? showId;
    if (!id) return;

    try {
      const item = await fetchMedia(id, movieId ? "movie" : "tv");
      const progress = Math.min(100, Math.max(0, entry.progress)) / 100;
      if (movieId) {
        const runtime = item.runtimeMinutes ?? 0;
        if (runtime > 0) recordProgress(item, 0, 0, runtime * 60 * progress, runtime * 60, "simkl");
        return;
      }

      const episode = getRecord(entry, "episode");
      const seasonNumber = typeof episode?.season === "number" ? episode.season : 1;
      const episodeNumber = typeof episode?.number === "number" ? episode.number : 1;
      const runtime =
        typeof episode?.runtime === "number" ? episode.runtime : (item.runtimeMinutes ?? 0);
      if (runtime > 0) {
        recordProgress(
          item,
          seasonNumber,
          episodeNumber,
          runtime * 60 * progress,
          runtime * 60,
          "simkl",
        );
      }
    } catch (error) {
      console.error("[simkl] Couldn't import in-progress playback", error);
    }
  });
}

export async function applySimklSync(
  payload: {
    movies: unknown[];
    shows: unknown[];
    anime: unknown[];
    playback: unknown[];
  },
  preferences: { importWatchHistory: boolean; syncWatchlist: boolean },
) {
  if (!getActiveId()) throw new Error("Choose an active profile before syncing Simkl.");
  const tasks: Promise<void>[] = [applyPlayback(payload.playback)];
  if (preferences.importWatchHistory) {
    tasks.push(applyWatchedMovies(payload.movies), applyWatchedShows(payload.shows));
    tasks.push(applyWatchedShows(payload.anime));
  }
  if (preferences.syncWatchlist) {
    tasks.push(
      applyWatchlist(payload.movies),
      applyWatchlist(payload.shows),
      applyWatchlist(payload.anime),
    );
  }
  await Promise.all(tasks);
}
