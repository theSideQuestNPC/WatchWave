import { useSyncExternalStore } from "react";
import { setItemSafe } from "@/lib/safeStorage";
import { USER_COLLECTIONS_EVENT } from "@/lib/userCollections";

export const HOME_ROWS = [
  { id: "holidayReel", label: "The Holiday Reel", pinned: true },
  { id: "continueWatching", label: "Continue Watching", pinned: true },
  { id: "top10", label: "Top 10 Today" },
  { id: "liveTv", label: "Live TV" },
  { id: "trending", label: "Trending" },
  { id: "myList", label: "My List" },
  { id: "userCollections", label: "Your Collections" },
  { id: "services", label: "Browse by service" },
  { id: "productions", label: "Productions" },
  { id: "topOnService", label: "Popular on a platform" },
  { id: "recommended", label: "Because you watched" },
  { id: "forYou", label: "For You" },
  { id: "genres", label: "Browse genres" },
  { id: "newWave", label: "New Wave" },
  { id: "popularTv", label: "Popular TV Shows" },
  { id: "nostalgia", label: "Nostalgia" },
  { id: "topMovies", label: "Critically Acclaimed Films" },
  { id: "seasonalAnime", label: "This Season's Anime" },
  { id: "awards", label: "Awards" },
  { id: "airingTv", label: "Airing Now" },
  { id: "topAnime", label: "Top Anime of All Time" },
  { id: "franchises", label: "Franchises" },
  { id: "upcoming", label: "Coming Soon" },
] as const;

export type HomeRowId = (typeof HOME_ROWS)[number]["id"];
export type HomeRowDefinition = { id: HomeRowId; label: string; pinned?: boolean };

export type HomeRowPreferences = {
  order: HomeRowId[];
  hidden: HomeRowId[];
};

const STORAGE_KEY = "pf_home_row_preferences";
const CHANGE_EVENT = "pf-home-row-preferences";
const builtInIds = HOME_ROWS.map(({ id }) => id);
const pinnedIds = HOME_ROWS.filter((row) => "pinned" in row && row.pinned).map(({ id }) => id);
const defaultPreferences = (): HomeRowPreferences => ({
  order: [...builtInIds],
  hidden: [],
});
const DEFAULT_PREFERENCES = defaultPreferences();
export function getHomeRowDefinitions(): HomeRowDefinition[] {
  return [...HOME_ROWS];
}
function isValidId(id: string): id is HomeRowId {
  return builtInIds.includes(id as (typeof HOME_ROWS)[number]["id"]);
}

let snapshot = DEFAULT_PREFERENCES;
let initialized = false;

function readPreferences(): HomeRowPreferences {
  if (typeof window === "undefined") return defaultPreferences();

  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaultPreferences();
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return defaultPreferences();

    const saved = parsed as { order?: unknown; hidden?: unknown };
    const order = Array.isArray(saved.order)
      ? saved.order.filter((id): id is HomeRowId => typeof id === "string" && isValidId(id))
      : [];
    const hidden = Array.isArray(saved.hidden)
      ? saved.hidden.filter((id): id is HomeRowId => typeof id === "string" && isValidId(id))
      : [];
    const uniqueOrder = [...new Set(order)];
    for (const id of builtInIds) {
      if (!uniqueOrder.includes(id)) uniqueOrder.push(id);
    }

    return {
      order: [...pinnedIds, ...uniqueOrder.filter((id) => !pinnedIds.includes(id))],
      hidden: [...new Set(hidden.filter((id) => !pinnedIds.includes(id)))],
    };
  } catch {
    return defaultPreferences();
  }
}

function getSnapshot() {
  if (!initialized) {
    snapshot = readPreferences();
    initialized = true;
  }
  return snapshot;
}

function refreshSnapshot() {
  snapshot = readPreferences();
  initialized = true;
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

function subscribe(onChange: () => void) {
  if (typeof window === "undefined") return () => {};
  const handleStorage = (event: StorageEvent) => {
    if (event.key === STORAGE_KEY || event.key === null) refreshSnapshot();
  };
  const onCollections = () => refreshSnapshot();
  window.addEventListener(CHANGE_EVENT, onChange);
  window.addEventListener("storage", handleStorage);
  window.addEventListener(USER_COLLECTIONS_EVENT, onCollections);
  return () => {
    window.removeEventListener(CHANGE_EVENT, onChange);
    window.removeEventListener("storage", handleStorage);
    window.removeEventListener(USER_COLLECTIONS_EVENT, onCollections);
  };
}

export function updateHomeRowPreferences(next: HomeRowPreferences): boolean {
  const uniqueOrder = [
    ...new Set(next.order.filter((id) => isValidId(id))),
    ...builtInIds.filter((id) => !next.order.includes(id)),
  ];
  const order = [...pinnedIds, ...uniqueOrder.filter((id) => !pinnedIds.includes(id))];
  const hidden = [
    ...new Set(next.hidden.filter((id) => isValidId(id) && !pinnedIds.includes(id))),
  ];
  const updated = { order, hidden };
  if (!setItemSafe(STORAGE_KEY, JSON.stringify(updated))) return false;
  snapshot = updated;
  initialized = true;
  if (typeof window !== "undefined") window.dispatchEvent(new Event(CHANGE_EVENT));
  return true;
}

export function resetHomeRowPreferences(): boolean {
  return updateHomeRowPreferences(defaultPreferences());
}

export function useHomeRowPreferences() {
  return useSyncExternalStore(subscribe, getSnapshot, () => DEFAULT_PREFERENCES);
}
