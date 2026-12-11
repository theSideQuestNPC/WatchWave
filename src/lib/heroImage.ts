const TMDB_HERO_SIZES = [300, 780, 1280] as const;

export function getHeroImageSource(
  backdrop: string | null | undefined,
  poster: string | null | undefined,
  isMobile: boolean,
): string {
  return isMobile ? poster || backdrop || "" : backdrop || poster || "";
}

/**
 * Use responsive widths for TMDB art so mobile gets the smallest viable image
 * while desktop still gets full-resolution backdrops. The browser will use the
 * matching source from the srcset based on viewport and DPR, which is the
 * correct LCP optimization for hero art.
 */
export function getResponsiveTmdbSrcSet(url: string | null | undefined): string {
  if (!url) return "";
  if (!/^https?:\/\/image\.tmdb\.org\/t\/p\//i.test(url)) return url;

  const match = url.match(/^(https?:\/\/image\.tmdb\.org\/t\/p\/)([^/]+)(\/.*)$/i);
  if (!match) return url;

  const [, prefix, size, suffix] = match;
  if (size === "original") return url;

  return TMDB_HERO_SIZES.map((width) => `${prefix}w${width}${suffix} ${width}w`).join(", ");
}
