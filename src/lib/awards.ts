import { api, mapTmdb, type MediaItem } from "@/lib/api";

export type AwardCategory = {
  id: string;
  name: string;
  logo: string;
  logoInset?: string;
  logoBlendMode?: "multiply" | "normal";
};

export const AWARD_CATEGORIES: AwardCategory[] = [
  {
    id: "Oscar",
    name: "Oscar",
    logo: "https://images.seeklogo.com/logo-png/29/3/academy-award-oscar-a-m-p-a-s-logo-png_seeklogo-297570.png",
    logoInset: "8% 32% 28%",
  },
  {
    id: "Emmy",
    name: "Emmy",
    logo: "https://images.seeklogo.com/logo-png/19/2/emmy-award-logo-png_seeklogo-199053.png",
    logoInset: "14% 20% 30%",
  },
  {
    id: "Annie",
    name: "Annie",
    logo: "https://images.seeklogo.com/logo-png/52/1/annie-awards-logo-png_seeklogo-520518.png",
  },
  {
    id: "Grammy",
    name: "Grammy",
    logo: "https://images.seeklogo.com/logo-png/43/2/grammy-awards-logo-png_seeklogo-439124.png",
  },
  {
    id: "Golden Globe",
    name: "Golden Globe",
    logo: "/logos/golden-globe.png",
    logoInset: "3% 29% 27%",
    logoBlendMode: "normal",
  },
  {
    id: "BAFTA",
    name: "BAFTA",
    logo: "https://images.seeklogo.com/logo-png/33/2/bafta-logo-png_seeklogo-333270.png",
    logoInset: "14% 25% 30%",
  },
  {
    id: "Cannes",
    name: "Cannes",
    logo: "/logos/cannes.png",
    logoInset: "12% 18% 30%",
  },
  {
    id: "Sundance",
    name: "Sundance",
    logo: "/logos/sundance.png",
    logoInset: "12% 16% 30%",
  },
  {
    id: "Critics' Choice",
    name: "Critics' Choice",
    logo: "https://images.seeklogo.com/logo-png/52/1/29th-critics-choice-awards-logo-png_seeklogo-523566.png",
    logoInset: "8% 31% 28%",
  },
  {
    id: "Saturn",
    name: "Saturn Awards",
    logo: "https://images.seeklogo.com/logo-png/12/1/saturn-logo-png_seeklogo-122894.png",
    logoInset: "8% 34% 28%",
  },
];

export type AwardWinners = {
  items: MediaItem[];
  failedCount: number;
};

type AwardRecord = {
  title: string;
  media_type: "movie" | "tv" | "anime";
  tmdb_id: number;
};

function isAwardRecord(value: unknown): value is AwardRecord {
  if (!value || typeof value !== "object") return false;
  const record = value as Record<string, unknown>;
  return (
    typeof record.title === "string" &&
    (record.media_type === "movie" ||
      record.media_type === "tv" ||
      record.media_type === "anime") &&
    typeof record.tmdb_id === "number" &&
    Number.isInteger(record.tmdb_id) &&
    record.tmdb_id > 0
  );
}

export async function fetchAwardWinners(award: string): Promise<AwardWinners> {
  const response = await fetch("/awards.json");
  if (!response.ok) throw new Error(`Couldn't load awards list: ${response.status}`);

  const data: unknown = await response.json();
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    throw new Error("Awards list has an invalid format.");
  }

  const records = (data as Record<string, unknown>)[award];
  if (!Array.isArray(records) || !records.every(isAwardRecord)) {
    throw new Error(`Awards list has no valid entries for ${award}.`);
  }

  const items: MediaItem[] = [];
  let failedCount = 0;
  for (let offset = 0; offset < records.length; offset += 6) {
    const batch = records.slice(offset, offset + 6);
    const results = await Promise.allSettled(
      batch.map(async (record) => {
        if (record.media_type === "anime") {
          const [movie, tv] = await Promise.allSettled([
            api.detail("movie", record.tmdb_id),
            api.detail("tv", record.tmdb_id),
          ]);
          const candidates: MediaItem[] = [];
          if (movie.status === "fulfilled") candidates.push(mapTmdb(movie.value, "movie"));
          if (tv.status === "fulfilled") candidates.push(mapTmdb(tv.value, "tv"));
          const normalizedTitle = record.title.trim().toLocaleLowerCase();
          const item =
            candidates.find(
              (candidate) => candidate.title.trim().toLocaleLowerCase() === normalizedTitle,
            ) ?? candidates[0];
          if (!item) throw new Error(`Couldn't resolve anime title ${record.title}.`);
          return { ...item, isAnime: true };
        }

        const detail = await api.detail(record.media_type, record.tmdb_id);
        return mapTmdb(detail, record.media_type);
      }),
    );
    for (const result of results) {
      if (result.status === "fulfilled") items.push(result.value);
      else failedCount++;
    }
  }

  if (items.length === 0 && failedCount > 0) {
    throw new Error(`Couldn't load any ${award} titles. Please try again.`);
  }

  return { items, failedCount };
}
