import { useCallback, useEffect, useState } from "react";
import { api, type MediaType } from "@/lib/api";
import { useAuth } from "@/lib/authContext";
import { useActiveProfile } from "@/lib/profileDb";
import { storage, type ProgressRow } from "@/lib/storage";
import { getAllTitleStates, type TitleState } from "@/lib/titleState";

export const RANGE_MONTHS = 6;

export interface HistoryDay {
  date: string;
  minutes: number;
}

export interface HeatmapCell extends HistoryDay {
  inRange: boolean;
}

export interface HeatmapWeek {
  monday: string;
  cells: HeatmapCell[];
}

export interface HeatmapRange {
  start: Date;
  end: Date;
}

export interface GenreTitle {
  type: MediaType;
  id: number;
  title: string;
  genres: string[];
  minutes: number;
}

export interface GenreStat {
  genre: string;
  titleCount: number;
  minutes: number;
}

export interface HistoryStats {
  loading: boolean;
  genresLoading: boolean;
  error: boolean;
  days: HistoryDay[];
  titleCount: number;
  activeDays: number;
  streak: number;
  totalMinutes: number;
  genres: GenreStat[];
  retry: () => void;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const dateKey = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
const parseLocalDate = (key: string) => {
  const [year, month, day] = key.split("-").map(Number);
  return new Date(year, month - 1, day);
};
const midnight = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate());

function subtractMonths(date: Date, count: number): Date {
  const result = new Date(date);
  const day = result.getDate();
  result.setDate(1);
  result.setMonth(result.getMonth() - count);
  const lastDay = new Date(result.getFullYear(), result.getMonth() + 1, 0).getDate();
  result.setDate(Math.min(day, lastDay));
  return midnight(result);
}

export function getLevel(minutes: number): 0 | 1 | 2 | 3 | 4 {
  if (minutes < 1) return 0;
  if (minutes < 30) return 1;
  if (minutes < 90) return 2;
  if (minutes < 180) return 3;
  return 4;
}

export function buildHeatmap(days: HistoryDay[], range: HeatmapRange): HeatmapWeek[] {
  const values = new Map(days.map((day) => [day.date, day.minutes]));
  const start = midnight(range.start);
  const end = midnight(range.end);
  const firstMonday = new Date(start);
  firstMonday.setDate(firstMonday.getDate() - ((firstMonday.getDay() + 6) % 7));
  const weeks: HeatmapWeek[] = [];

  for (let monday = new Date(firstMonday); monday <= end; monday.setDate(monday.getDate() + 7)) {
    const weekStart = new Date(monday);
    const cells = Array.from({ length: 7 }, (_, row) => {
      const date = new Date(weekStart);
      date.setDate(date.getDate() + row);
      const key = dateKey(date);
      return {
        date: key,
        minutes: values.get(key) ?? 0,
        inRange: date >= start && date <= end,
      };
    });
    weeks.push({ monday: dateKey(weekStart), cells });
  }
  return weeks;
}

export function computeStreak(activeDays: string[], today: Date | string): number {
  const active = new Set(activeDays);
  const current = typeof today === "string" ? parseLocalDate(today) : midnight(today);
  const cursor = new Date(current);
  if (!active.has(dateKey(cursor))) cursor.setDate(cursor.getDate() - 1);
  let streak = 0;
  while (active.has(dateKey(cursor))) {
    streak += 1;
    cursor.setDate(cursor.getDate() - 1);
  }
  return streak;
}

export function aggregateGenres(titles: GenreTitle[]): GenreStat[] {
  const stats = new Map<string, GenreStat>();
  for (const title of titles) {
    for (const genre of new Set(title.genres.filter(Boolean))) {
      const stat = stats.get(genre) ?? { genre, titleCount: 0, minutes: 0 };
      stat.titleCount += 1;
      stat.minutes += title.minutes;
      stats.set(genre, stat);
    }
  }
  return Array.from(stats.values())
    .sort((a, b) => b.titleCount - a.titleCount || a.genre.localeCompare(b.genre))
    .slice(0, 5);
}

function getRangeMonths(rangeMonths: number): { start: Date; end: Date } {
  const end = midnight(new Date());
  return { start: subtractMonths(end, rangeMonths), end };
}

function countDistinct<T>(values: Iterable<T>): number {
  return new Set(values).size;
}

type WatchedRecord = {
  type: MediaType;
  id: number;
  season: number;
  episode: number;
  row?: ProgressRow;
  completed: boolean;
};

function getGenreCache(): Record<string, string[]> {
  try {
    const raw = localStorage.getItem("historyStats:genres");
    const value: unknown = raw ? JSON.parse(raw) : {};
    if (value && typeof value === "object" && !Array.isArray(value)) {
      return value as Record<string, string[]>;
    }
  } catch {
    return {};
  }
  return {};
}

function setGenreCache(cache: Record<string, string[]>) {
  try {
    localStorage.setItem("historyStats:genres", JSON.stringify(cache));
  } catch {
    // History remains usable when the browser blocks optional genre caching.
  }
}

async function loadGenres(
  titles: Array<Pick<GenreTitle, "type" | "id" | "title">>,
): Promise<Map<string, string[]>> {
  const cache = getGenreCache();
  const result = new Map<string, string[]>();
  const pending = titles.filter(({ type, id }) => !cache[`${type}:${id}`]);
  let cursor = 0;
  const workers = Array.from({ length: Math.min(4, pending.length) }, async () => {
    while (cursor < pending.length) {
      const title = pending[cursor++];
      try {
        let genres: string[];
        if (title.type === "anime") {
          const detail = await api.animeDetail(title.id);
          genres = (detail?.genres ?? [])
            .map((genre: { name?: string } | string) =>
              typeof genre === "string" ? genre : (genre.name ?? ""),
            )
            .filter(Boolean);
        } else {
          const detail = await api.titleMeta(title.type, title.id);
          genres = detail.genres;
        }
        cache[`${title.type}:${title.id}`] = genres;
      } catch (error) {
        console.warn(`[historyStats] Couldn't load genres for ${title.type}:${title.id}.`, error);
      }
    }
  });
  await Promise.all(workers);
  setGenreCache(cache);
  for (const title of titles)
    result.set(`${title.type}:${title.id}`, cache[`${title.type}:${title.id}`] ?? []);
  return result;
}

function titleDescription(state: TitleState | undefined, type: MediaType, id: number) {
  return {
    type,
    id,
    title: state?.title ?? `${type} ${id}`,
  };
}

function collectHistory(rangeMonths: number) {
  const range = getRangeMonths(rangeMonths);
  const startTime = range.start.getTime();
  const endTime = range.end.getTime() + DAY_MS - 1;
  const states = getAllTitleStates();
  const stateMap = new Map(states.map((state) => [`${state.type}:${state.id}`, state]));
  const progress = storage.getAllProgress();
  const completedMap = storage.getCompletedMap();
  const records = new Map<string, WatchedRecord>();
  const minutesByDay = new Map<string, number>();
  const titleMinutes = new Map<string, number>();
  const activeTitles = new Set<string>();

  for (const [key, row] of Object.entries(progress)) {
    const [type, idRaw, seasonRaw, episodeRaw] = key.split(":");
    if (!["movie", "tv", "anime"].includes(type)) continue;
    const id = Number(idRaw);
    if (!Number.isFinite(id) || id <= 0) continue;
    const season = Number(seasonRaw) || 0;
    const episode = Number(episodeRaw) || 0;
    const completed =
      !!completedMap[key] ||
      !!row.completed ||
      (!!row.duration && row.position / row.duration >= 0.9);
    if (completed)
      records.set(key, { type: type as MediaType, id, season, episode, row, completed });
    if (!completed && row.position > 0 && row.updatedAt >= startTime && row.updatedAt <= endTime) {
      const day = dateKey(new Date(row.updatedAt));
      const playedMinutes = Math.max(1, Math.round(row.position / 60));
      minutesByDay.set(day, (minutesByDay.get(day) ?? 0) + playedMinutes);
      const titleKey = `${type}:${id}`;
      titleMinutes.set(titleKey, (titleMinutes.get(titleKey) ?? 0) + playedMinutes);
      activeTitles.add(titleKey);
    }
  }

  for (const [key, completed] of Object.entries(completedMap)) {
    if (!completed || records.has(key)) continue;
    const [type, idRaw, seasonRaw, episodeRaw] = key.split(":");
    if (!["movie", "tv", "anime"].includes(type)) continue;
    const id = Number(idRaw);
    if (Number.isFinite(id) && id > 0) {
      records.set(key, {
        type: type as MediaType,
        id,
        season: Number(seasonRaw) || 0,
        episode: Number(episodeRaw) || 0,
        completed: true,
      });
    }
  }

  for (const [key, record] of records) {
    const timestamp =
      record.row?.updatedAt ?? stateMap.get(`${record.type}:${record.id}`)?.updatedAt ?? 0;
    if (timestamp < startTime || timestamp > endTime) continue;
    const day = dateKey(new Date(timestamp));
    const minutes = record.row?.duration
      ? Math.max(1, Math.round(record.row.duration / 60))
      : record.type === "anime"
        ? 24
        : 42;
    minutesByDay.set(day, (minutesByDay.get(day) ?? 0) + minutes);
    const titleKey = `${record.type}:${record.id}`;
    titleMinutes.set(titleKey, (titleMinutes.get(titleKey) ?? 0) + minutes);
    activeTitles.add(titleKey);
  }

  for (const state of states) {
    if (state.watchStatus !== "watched" || state.updatedAt < startTime || state.updatedAt > endTime)
      continue;
    const key = `${state.type}:${state.id}`;
    if (activeTitles.has(key)) continue;
    const minutes = state.type === "anime" ? 24 : 42;
    const day = dateKey(new Date(state.updatedAt));
    minutesByDay.set(day, (minutesByDay.get(day) ?? 0) + minutes);
    titleMinutes.set(key, (titleMinutes.get(key) ?? 0) + minutes);
    activeTitles.add(key);
  }

  const days: HistoryDay[] = [];
  for (let date = new Date(range.start); date <= range.end; date.setDate(date.getDate() + 1)) {
    const key = dateKey(date);
    days.push({ date: key, minutes: minutesByDay.get(key) ?? 0 });
  }
  const titleItems = Array.from(activeTitles, (key) => {
    const [type, idRaw] = key.split(":");
    const id = Number(idRaw);
    const description = titleDescription(stateMap.get(key), type as MediaType, id);
    return { ...description, minutes: titleMinutes.get(key) ?? 0 };
  });
  const totalMinutes = titleItems.reduce((total, item) => total + item.minutes, 0);
  const activeDays = days.filter((day) => day.minutes > 0).map((day) => day.date);

  return {
    days,
    titleCount: countDistinct(activeTitles),
    activeDays: activeDays.length,
    streak: computeStreak(activeDays, range.end),
    totalMinutes,
    titleItems,
  };
}

export function useHistoryStats(rangeMonths = RANGE_MONTHS): HistoryStats {
  const { user } = useAuth();
  const profile = useActiveProfile();
  const signedIn = !!user && !user.isGuest;
  const profileId = profile?.id;
  const [attempt, setAttempt] = useState(0);
  const [data, setData] = useState<
    Omit<HistoryStats, "loading" | "genresLoading" | "error" | "retry">
  >({
    days: [],
    titleCount: 0,
    activeDays: 0,
    streak: 0,
    totalMinutes: 0,
    genres: [],
  });
  const [loading, setLoading] = useState(true);
  const [genresLoading, setGenresLoading] = useState(true);
  const [error, setError] = useState(false);
  const retry = useCallback(() => setAttempt((value) => value + 1), []);

  useEffect(() => {
    if (!signedIn || !profileId) {
      setLoading(false);
      setGenresLoading(false);
      return;
    }
    let active = true;
    setLoading(true);
    setGenresLoading(true);
    setError(false);
    try {
      const { titleItems, ...stats } = collectHistory(rangeMonths);
      setData({ ...stats, genres: [] });
      setLoading(false);
      void loadGenres(titleItems).then(
        (genreMap) => {
          if (!active) return;
          setData((current) => ({
            ...current,
            genres: aggregateGenres(
              titleItems.map((item) => ({
                ...item,
                genres: genreMap.get(`${item.type}:${item.id}`) ?? [],
              })),
            ),
          }));
          setGenresLoading(false);
        },
        (genreError) => {
          if (!active) return;
          console.warn("[historyStats] Couldn't finish loading genre summaries.", genreError);
          setGenresLoading(false);
        },
      );
    } catch (historyError) {
      console.error("[historyStats] Couldn't build profile history.", historyError);
      setError(true);
      setLoading(false);
      setGenresLoading(false);
    }
    return () => {
      active = false;
    };
  }, [attempt, profileId, rangeMonths, signedIn]);

  useEffect(() => {
    const refresh = () => retry();
    window.addEventListener("pf-storage", refresh);
    window.addEventListener("pf-title-state", refresh);
    window.addEventListener("pf-active-profile", refresh);
    window.addEventListener("pf-hydrate", refresh);
    return () => {
      window.removeEventListener("pf-storage", refresh);
      window.removeEventListener("pf-title-state", refresh);
      window.removeEventListener("pf-active-profile", refresh);
      window.removeEventListener("pf-hydrate", refresh);
    };
  }, [retry]);

  return { ...data, loading, genresLoading, error, retry };
}
