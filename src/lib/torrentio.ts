// =============================================================
// torrentio.ts — Torrentio scraper helper for WatchWave.
//
// Torrentio is NOT installed as a Stremio addon here. We query its public
// JSON stream manifest directly (by IMDB id, optional season/episode) and
// turn the result into usable magnet / torrent links for the download menu.
//
// Movies:  https://torrentio.strem.fun/stream/movie/{imdbId}.json
// Shows:   https://torrentio.strem.fun/stream/series/{imdbId}:{season}:{episode}.json
// Custom/debrid instances: swap in the base URL you get from
//   https://torrentio.strem.fun/configure
// =============================================================

export interface TorrentioStream {
  name?: string;
  title?: string;
  url?: string;
  infoHash?: string;
  info_hash?: string;
}

export interface TorrentioParsed {
  title: string;
  rawTitle?: string;
  quality: string;
  magnet: string | null;
  torrentLink: string | null;
  seeders?: string;
  size?: string;
  source?: string;
}

// Quality rank helper (higher = better).
export function qualityRank(title: string, name?: string): number {
  const t = (title || name || "").toLowerCase();
  if (t.includes("4k") || t.includes("2160p")) return 50;
  if (t.includes("1080p")) return 40;
  if (t.includes("720p")) return 30;
  if (t.includes("660p")) return 25;
  if (t.includes("576p")) return 22;
  if (t.includes("480p") || t.includes("sd")) return 20;
  if (t.includes("360p")) return 15;
  return 10;
}

export function parseTorrentioQuality(stream: TorrentioStream): string {
  const name = (stream.name || "").replace(/\n/g, " ");
  const m = name.match(/(4k|2160p|1080p|720p|660p|576p|480p|360p|sd)/i);
  return m ? m[1].toLowerCase() : "torrent";
}

/** Extract seeders/size/source from a Torrentio title line like:
 *  "The Film 2024 1080p WEBRip\n👤 123 💾 1.55 GB ⚙️ YTS"
 */
export function parseTorrentMeta(stream: TorrentioStream): {
  seeders?: string;
  size?: string;
  source?: string;
} {
  const body = (stream.title || stream.name || "").replace(/\n/g, " ");
  const seeders = body.match(/👤\s*([\d,]+)/)?.[1];
  const size = body.match(/💾\s*([^\s⚙]+(?:\s*[KMGT]iB)?)/)?.[1];
  const m = body.match(/⚙️\s*(.+?)\s*$/u);
  const source = m ? m[1].trim() : undefined;
  return { seeders, size, source };
}

/** Keep the original torrent name; strip only Torrentio's seed/size/source glyphs. */
export function torrentDisplayName(title: string): string {
  return (title || "")
    .replace(/\n/g, " ")
    .replace(/👤\s*[\d,]+\s*/g, " ")
    .replace(/💾\s*[^\s⚙]+(?:\s*[KMGT]iB)?\s*/gi, " ")
    .replace(/⚙️\s*\S+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export async function fetchAndSortTorrentioStreams(
  streamId: string,
  season?: number,
  episode?: number,
  baseUrl: string = "https://torrentio.strem.fun",
  type: "movie" | "tv" | "anime" = "movie",
): Promise<TorrentioParsed[]> {
  const id = (streamId || "").trim();
  if (!id) return [];

  const isKitsu = /^kitsu:\d+$/i.test(id);
  const path = isKitsu
    ? episode != null
      ? `/stream/anime/${id}:${episode}.json`
      : `/stream/anime/${id}.json`
    : type !== "movie" && episode != null
      ? `/stream/series/${id}:${season ?? 1}:${episode}.json`
      : `/stream/movie/${id}.json`;

  const res = await fetch(`${baseUrl}${path}`, {
    headers: { accept: "application/json" },
    signal: AbortSignal.timeout(18_000),
  });
  if (!res.ok) return [];
  const data = (await res.json()) as { streams?: TorrentioStream[] };
  const streams = data.streams || [];

  // 1. Sort by quality, high → low.
  const sorted = streams
    .map((stream) => ({
      stream,
      rank: qualityRank(stream.title ?? "", stream.name ?? ""),
    }))
    .sort((a, b) => b.rank - a.rank);

  // 2. Separate: magnets first (infoHash, or url that starts with magnet:),
  //    then any .torrent/http download links.
  const out: TorrentioParsed[] = [];
  const seen = new Set<string>();

  function addMagnet(stream: TorrentioStream, magnet: string) {
    const hash = stream.infoHash ?? (stream as unknown as { info_hash?: string }).info_hash;
    const key = hash ? `m:${hash}` : magnet;
    if (seen.has(key)) return;
    seen.add(key);
    const rawTitle = (stream.title ?? stream.name ?? "").replace(/\n/g, " ").trim();
    const quality = parseTorrentioQuality(stream);
    out.push({
      title: torrentDisplayName(rawTitle) || rawTitle,
      rawTitle,
      quality,
      magnet: magnet ?? null,
      torrentLink: null,
      ...parseTorrentMeta(stream),
    });
  }

  function addTorrent(stream: TorrentioStream, torrentLink: string) {
    const hash = stream.infoHash ?? (stream as unknown as { info_hash?: string }).info_hash;
    const key = hash ? `t:${hash}` : torrentLink;
    if (seen.has(key)) return;
    seen.add(key);
    const rawTitle = (stream.title ?? stream.name ?? "").replace(/\n/g, " ").trim();
    const quality = parseTorrentioQuality(stream);
    out.push({
      title: torrentDisplayName(rawTitle) || rawTitle,
      rawTitle,
      quality,
      magnet: null,
      torrentLink: torrentLink ?? null,
      ...parseTorrentMeta(stream),
    });
  }

  for (const { stream } of sorted) {
    const infoHash = stream.infoHash ?? (stream as unknown as { info_hash?: string }).info_hash;
    const url = stream.url ?? "";

    if (infoHash) {
      const magnet = `magnet:?xt=urn:btih:${infoHash}${
        stream.title ? `&dn=${encodeURIComponent(stream.title)}` : ""
      }`;
      addMagnet(stream, magnet);
    } else if (url.startsWith("magnet:")) {
      addMagnet(stream, url);
    } else if (url) {
      addTorrent(stream, url);
    }
  }

  return out;
}
