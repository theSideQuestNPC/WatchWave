// =============================================================
// animeApi.ts — Consumet HiAnime client
// Talks to a Consumet instance (self-hosted by default).
// Override the base URL with VITE_CONSUMET_API_URL.
// =============================================================

export const API_BASE_URL =
  (import.meta.env["VITE_CONSUMET_API_URL"] as string | undefined) || "http://localhost:3000";

export interface HiAnimeSearchItem {
  id: string;
  title: string;
  image?: string;
  url?: string;
  type?: string;
  sub?: number;
  dub?: number;
  episodes?: number;
  japaneseTitle?: string;
}

export interface HiAnimeEpisode {
  id: string;
  number: number;
  title?: string;
  isFiller?: boolean;
}

export interface HiAnimeInfo {
  id: string;
  title: string;
  japaneseTitle?: string;
  image?: string;
  description?: string;
  type?: string;
  status?: string;
  totalEpisodes?: number;
  genres?: string[];
  episodes: HiAnimeEpisode[];
}

export interface StreamSource {
  url: string;
  quality?: string;
  isM3U8?: boolean;
}

export interface StreamSubtitle {
  url: string;
  lang: string;
}

export interface EpisodeStream {
  headers?: Record<string, string>;
  sources: StreamSource[];
  subtitles?: StreamSubtitle[];
  intro?: { start: number; end: number };
  outro?: { start: number; end: number };
}

async function getJson<T>(path: string): Promise<T> {
  const res = await fetch(`${API_BASE_URL}${path}`, {
    headers: { Accept: "application/json" },
  });
  if (!res.ok) {
    throw new Error(
      `Consumet request failed (${res.status}). Is the API reachable at ${API_BASE_URL}?`,
    );
  }
  return (await res.json()) as T;
}

/** GET /anime/hianime/{query} */
export async function searchAnime(query: string): Promise<HiAnimeSearchItem[]> {
  const q = query.trim();
  if (!q) return [];
  const data = await getJson<{ results?: HiAnimeSearchItem[] }>(
    `/anime/hianime/${encodeURIComponent(q)}`,
  );
  return data.results ?? [];
}

/** GET /anime/hianime/info?id={animeId} */
export async function getAnimeInfo(animeId: string): Promise<HiAnimeInfo> {
  const data = await getJson<HiAnimeInfo>(`/anime/hianime/info?id=${encodeURIComponent(animeId)}`);
  return { ...data, episodes: data.episodes ?? [] };
}

/** GET /anime/hianime/watch?episodeId={episodeId} */
export async function getEpisodeStream(episodeId: string): Promise<EpisodeStream> {
  const data = await getJson<EpisodeStream>(
    `/anime/hianime/watch?episodeId=${encodeURIComponent(episodeId)}`,
  );
  if (!data.sources?.length) throw new Error("No playable sources returned for this episode.");
  return data;
}

/** Picks the master .m3u8 (or the first available source). */
export function pickMasterSource(stream: EpisodeStream): StreamSource {
  return (
    stream.sources.find((s) => s.quality?.toLowerCase() === "auto" && s.url.includes(".m3u8")) ||
    stream.sources.find((s) => s.url.includes(".m3u8")) ||
    stream.sources[0]
  );
}
