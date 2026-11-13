// =============================================================
// cardPreload.ts — artwork a MediaCard will need, fetched while idle.
//
// Hover and trailer data are fetched only after user intent; rows only warm
// the exact artwork URLs the cards paint.
//
// Nothing here touches the network directly — every request is queued through
// lib/idlePreload, which pauses the whole queue while the user scrolls. Image
// URLs are computed by the same helpers the card itself uses, so a preloaded
// URL is a cache HIT, not a second copy of the same picture.
// =============================================================

import { api, type MediaItem } from "./api";
import { prefetchQuery, readQuery } from "./dataFetch";
import { preloadImage, queueIdleTask, type IdlePriority } from "./idlePreload";

const DAY = 24 * 60 * 60 * 1000;

/** Hand-picked horizontal (16:9) art, keyed `${type}:${id}`. */
export const BACKDROP_OVERRIDES: Record<string, string> = {
  "tv:45790": "https://media.themoviedb.org/t/p/w780/iZwAxspYlszZBBBGHu05EvUZNem.jpg",
};

/** Downsize TMDB artwork to what a card actually paints. */
export function resizedPoster(url?: string | null): string | undefined {
  if (!url) return undefined;
  if (url.includes("/t/p/original/")) return url.replace("/t/p/original/", "/t/p/w342/");
  if (url.includes("/t/p/w780/")) return url.replace("/t/p/w780/", "/t/p/w342/");
  if (url.includes("/t/p/w500/")) return url.replace("/t/p/w500/", "/t/p/w342/");
  return url;
}

export function resizedBackdrop(url?: string | null): string | undefined {
  if (!url) return undefined;
  if (url.includes("/t/p/original/")) return url.replace("/t/p/original/", "/t/p/w500/");
  if (url.includes("/t/p/w780/")) return url.replace("/t/p/w780/", "/t/p/w500/");
  return url;
}

/** Let the browser select a TMDB image size close to the card's rendered width. */
export function cardArtSrcSet(url: string | undefined, portrait: boolean): string | undefined {
  if (!url || !url.includes("/t/p/")) return undefined;
  const sizes = portrait ? [185, 342, 500] : [300, 500, 780];
  const entries = sizes.map((width) => {
    const sized = url.replace(/\/t\/p\/(?:original|w\d+)\//, `/t/p/w${width}/`);
    return `${sized} ${width}w`;
  });
  return entries.join(", ");
}

/** The art URL a card paints first (before the titled backdrop is known). */
export function cardArtUrl(item: MediaItem, portrait: boolean): string | undefined {
  if (!portrait) {
    const override = BACKDROP_OVERRIDES[`${item.type}:${item.id}`];
    if (override) return override;
  }
  return portrait ? resizedPoster(item.poster) : resizedBackdrop(item.backdrop);
}

/** The English-tagged backdrop, if the images payload carries one. */
function titledBackdrop(images: any): string | undefined {
  const backdrops: { file_path?: string; iso_639_1?: string | null }[] = images?.backdrops || [];
  const path = backdrops.find((b) => b.iso_639_1 === "en" && b.file_path)?.file_path;
  return path ? resizedBackdrop(`https://image.tmdb.org/t/p/w780${path}`) : undefined;
}

function tmdbType(item: MediaItem): "movie" | "tv" {
  return item.type === "movie" ? "movie" : "tv";
}

/** Poster / backdrop bytes only — use the priority assigned by the row. */
export function queueCardArt(scope: string, item: MediaItem, portrait: boolean, priority: IdlePriority) {
  preloadImage(scope, cardArtUrl(item, portrait), priority);
}

/**
 * Card image metadata (logo plus the English title backdrop). Requests from
 * nearby cards are combined by `requestCardArt` into a single batch.
 */
export function queueCardLogo(
  scope: string,
  item: MediaItem,
  portrait: boolean,
  priority: IdlePriority,
) {
  if (item.type !== "movie" && item.type !== "tv") return;
  const type = tmdbType(item);
  queueIdleTask(scope, priority, () => {
    const key = ["card-art", item.type, item.id] as const;
    const pending = prefetchQuery(key, () => api.cardArt(type, item.id), DAY, 0);
    const warmArt = () => {
      if (portrait) return;
      const images = readQuery<any>(key, DAY);
      const titled = titledBackdrop(images?.data);
      if (titled) preloadImage(scope, titled, priority);
    };
    if (pending) void pending.then(warmArt, warmArt);
  });
}

/** Warm only the art needed for nearby cards. */
export function queueCardPreload(
  scope: string,
  item: MediaItem,
  opts: { portrait: boolean; priority?: IdlePriority },
) {
  const priority = opts.priority ?? "normal";
  queueCardArt(scope, item, opts.portrait, priority);
  if (!opts.portrait) queueCardLogo(scope, item, false, priority);
}
