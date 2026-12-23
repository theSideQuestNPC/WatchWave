// =============================================================
// searchFilters.ts — filter model + pure filtering/sorting logic
// used by the advanced search toolbar.
// =============================================================

import type { MediaItem } from "@/lib/api";
import { TMDB_GENRE_NAMES } from "@/lib/api";

export type MediaTab = "all" | "movies" | "tv" | "anime";
export type Maturity = "all" | "family" | "teen" | "mature";
export type SortKey = "relevance" | "popularity" | "newest" | "oldest" | "rating";

export type Filters = {
  tab: MediaTab;
  genres: string[];
  yearFrom: number | null;
  yearTo: number | null;
  studios: string[];
  networks: string[];
  minRating: number;
  maturity: Maturity;
  sort: SortKey;
};

export const CURRENT_YEAR = new Date().getFullYear();

export const DEFAULT_FILTERS: Filters = {
  tab: "all",
  genres: [],
  yearFrom: null,
  yearTo: null,
  studios: [],
  networks: [],
  minRating: 0,
  maturity: "all",
  sort: "relevance",
};

// ── Genre catalogs ──────────────────────────────────────────
export const LIVE_ACTION_GENRES = Array.from(new Set(Object.values(TMDB_GENRE_NAMES))).sort();

export const ANIME_GENRES = [
  "Action",
  "Adventure",
  "Comedy",
  "Drama",
  "Ecchi",
  "Fantasy",
  "Horror",
  "Isekai",
  "Mecha",
  "Music",
  "Mystery",
  "Psychological",
  "Romance",
  "School",
  "Sci-Fi",
  "Seinen",
  "Shoujo",
  "Shounen",
  "Slice of Life",
  "Sports",
  "Supernatural",
  "Thriller",
];

export function genresFor(tab: MediaTab): string[] {
  if (tab === "anime") return ANIME_GENRES;
  if (tab === "all") return Array.from(new Set([...LIVE_ACTION_GENRES, ...ANIME_GENRES])).sort();
  return LIVE_ACTION_GENRES;
}

// ── Studio catalog (autocomplete suggestions) ───────────────
export const ANIME_STUDIOS = [
  "MAPPA",
  "ufotable",
  "Madhouse",
  "Wit Studio",
  "Kyoto Animation",
  "Bones",
  "Studio Ghibli",
  "Toei Animation",
  "Sunrise",
  "A-1 Pictures",
  "CloverWorks",
  "Production I.G",
  "Trigger",
  "Shaft",
  "Pierrot",
];

export const LIVE_ACTION_STUDIOS = [
  "Marvel Studios",
  "Warner Bros. Pictures",
  "HBO",
  "A24",
  "Paramount Pictures",
  "Universal Pictures",
  "Walt Disney Pictures",
  "Netflix",
  "Legendary Entertainment",
  "Columbia Pictures",
  "20th Century Studios",
  "Lucasfilm Ltd.",
  "Pixar",
  "Blumhouse Productions",
  "Amazon MGM Studios",
];

export function studiosFor(tab: MediaTab): string[] {
  if (tab === "anime") return ANIME_STUDIOS;
  if (tab === "all") return [...ANIME_STUDIOS, ...LIVE_ACTION_STUDIOS];
  return LIVE_ACTION_STUDIOS;
}

// ── Streaming platforms (TMDB "watch providers", US) ────────
export const NETWORK_OPTIONS = [
  "Netflix",
  "Prime Video",
  "Apple TV+",
  "Disney Plus",
  "Hulu",
  "Max",
  "Paramount Plus",
  "Peacock",
];

// ── Decade presets ──────────────────────────────────────────
export const DECADES: { label: string; from: number; to: number }[] = [
  { label: `2024–${Math.max(CURRENT_YEAR, 2026)}`, from: 2024, to: Math.max(CURRENT_YEAR, 2026) },
  { label: "2020s", from: 2020, to: 2029 },
  { label: "2010s", from: 2010, to: 2019 },
  { label: "2000s", from: 2000, to: 2009 },
  { label: "1990s", from: 1990, to: 1999 },
  { label: "1980s & older", from: 1900, to: 1989 },
];

// ── Ratings & maturity ──────────────────────────────────────
export const RATING_STEPS: { label: string; value: number }[] = [
  { label: "Any rating", value: 0 },
  { label: "7.0+ Good", value: 7 },
  { label: "8.0+ High Quality", value: 8 },
  { label: "9.0+ Masterpieces", value: 9 },
];

export const MATURITY_OPTIONS: { label: string; value: Maturity }[] = [
  { label: "All ages", value: "all" },
  { label: "G / PG", value: "family" },
  { label: "PG-13 / TV-14", value: "teen" },
  { label: "R / TV-MA", value: "mature" },
];

export const SORT_OPTIONS: { label: string; value: SortKey }[] = [
  { label: "Most Relevant", value: "relevance" },
  { label: "Popularity", value: "popularity" },
  { label: "Release Date (Newest)", value: "newest" },
  { label: "Release Date (Oldest)", value: "oldest" },
  { label: "Top Rated", value: "rating" },
];

const FAMILY = ["g", "pg", "tv-g", "tv-y", "tv-y7", "tv-pg"];
const TEEN = ["pg-13", "tv-14"];
const MATURE = ["r", "r+", "rx", "nc-17", "tv-ma", "17+", "18+"];

/** MAL certs look like "PG-13 - Teens 13 or older" / "R - 17+ (violence...)". */
function normalizeCert(cert?: string): string {
  if (!cert) return "";
  return cert.split("-")[0].trim().toLowerCase() === ""
    ? cert.trim().toLowerCase()
    : cert.split(" - ")[0].trim().toLowerCase();
}

export function maturityBucket(cert?: string): Maturity | null {
  const c = normalizeCert(cert);
  if (!c) return null;
  if (TEEN.includes(c)) return "teen";
  if (MATURE.some((m) => c === m || c.startsWith(m + " "))) return "mature";
  if (FAMILY.includes(c)) return "family";
  return null;
}

/** True when the filter set needs studio/certification metadata that plain
 *  search results don't carry (TMDB items only). */
export function needsTmdbMeta(f: Filters): boolean {
  return f.studios.length > 0 || f.networks.length > 0 || f.maturity !== "all";
}

/** TMDB spells some provider names differently ("Apple TV Plus", "Amazon
 *  Prime Video") than the nicer labels shown in the filter menu. */
function normalizeNetwork(name: string): string {
  return name.toLowerCase().replace(/\+/g, " plus").replace(/[^a-z0-9]+/g, " ").trim();
}

export function isAnimeLike(item: MediaItem): boolean {
  if (item.type === "anime") return true;
  const animation = item.genre_ids?.includes(16) || item.genres?.includes("Animation");
  if (!animation) return false;
  // Animation alone isn't anime — require a Japanese-origin signal when we have one.
  const g = (item.genres || []).map((x) => x.toLowerCase());
  return g.some((x) => ANIME_GENRES.map((a) => a.toLowerCase()).includes(x)) || animation;
}

function matchTab(item: MediaItem, tab: MediaTab): boolean {
  if (tab === "all") return true;
  if (tab === "anime") return isAnimeLike(item);
  if (tab === "movies") return item.type === "movie" && !isAnimeLike(item);
  return item.type === "tv" && !isAnimeLike(item);
}

export function applyFilters(items: MediaItem[], f: Filters): MediaItem[] {
  const out = items.filter((item) => {
    if (!matchTab(item, f.tab)) return false;

    if (f.genres.length) {
      const names = (item.genres || []).map((g) => g.toLowerCase());
      if (!f.genres.some((g) => names.includes(g.toLowerCase()))) return false;
    }

    const year = item.year ? Number(item.year) : NaN;
    if (f.yearFrom != null && (!Number.isFinite(year) || year < f.yearFrom)) return false;
    if (f.yearTo != null && (!Number.isFinite(year) || year > f.yearTo)) return false;

    if (f.minRating > 0 && !(typeof item.rating === "number" && item.rating >= f.minRating))
      return false;

    if (f.studios.length) {
      const studios = (item.studios || []).map((s) => s.toLowerCase());
      if (!studios.length) return false;
      if (!f.studios.some((s) => studios.some((have) => have.includes(s.toLowerCase()))))
        return false;
    }

    if (f.networks.length) {
      const networks = (item.networks || []).map(normalizeNetwork);
      if (!networks.length) return false;
      if (!f.networks.some((n) => networks.some((have) => have.includes(normalizeNetwork(n)))))
        return false;
    }

    if (f.maturity !== "all" && maturityBucket(item.certification) !== f.maturity) return false;

    return true;
  });

  const byDate = (i: MediaItem) =>
    new Date(i.releaseDate || `${i.year || "1900"}-01-01`).getTime() || 0;

  switch (f.sort) {
    case "popularity":
      return [...out].sort((a, b) => (b.popularity ?? 0) - (a.popularity ?? 0));
    case "newest":
      return [...out].sort((a, b) => byDate(b) - byDate(a));
    case "oldest":
      return [...out].sort((a, b) => byDate(a) - byDate(b));
    case "rating":
      return [...out].sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0));
    default:
      return out;
  }
}

export type ActiveChip = { label: string; clear: (f: Filters) => Filters };

export function activeChips(f: Filters): ActiveChip[] {
  const chips: ActiveChip[] = [];
  if (f.tab !== "all") {
    const label = f.tab === "tv" ? "TV Shows" : f.tab === "movies" ? "Movies" : "Anime";
    chips.push({ label, clear: (p) => ({ ...p, tab: "all" }) });
  }
  for (const g of f.genres) {
    chips.push({ label: g, clear: (p) => ({ ...p, genres: p.genres.filter((x) => x !== g) }) });
  }
  if (f.yearFrom != null || f.yearTo != null) {
    chips.push({
      label: `${f.yearFrom ?? "…"} – ${f.yearTo ?? "…"}`,
      clear: (p) => ({ ...p, yearFrom: null, yearTo: null }),
    });
  }
  for (const s of f.studios) {
    chips.push({ label: s, clear: (p) => ({ ...p, studios: p.studios.filter((x) => x !== s) }) });
  }
  for (const n of f.networks) {
    chips.push({
      label: n,
      clear: (p) => ({ ...p, networks: p.networks.filter((x) => x !== n) }),
    });
  }
  if (f.minRating > 0) {
    chips.push({ label: `${f.minRating.toFixed(1)}+`, clear: (p) => ({ ...p, minRating: 0 }) });
  }
  if (f.maturity !== "all") {
    const label = MATURITY_OPTIONS.find((m) => m.value === f.maturity)?.label ?? f.maturity;
    chips.push({ label, clear: (p) => ({ ...p, maturity: "all" }) });
  }
  if (f.sort !== "relevance") {
    const label = SORT_OPTIONS.find((s) => s.value === f.sort)?.label ?? f.sort;
    chips.push({ label, clear: (p) => ({ ...p, sort: "relevance" }) });
  }
  return chips;
}

export function activeCount(f: Filters): number {
  return activeChips(f).length;
}
