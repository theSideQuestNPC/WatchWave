export const SITE_URL = "https://watchwave.pro";
export const DEFAULT_SHARE_IMAGE = `${SITE_URL}/images/watchwave-share.jpg`;
export const SPORTS_SHARE_IMAGE = `${SITE_URL}/images/watchwave-sports-share.jpg`;

type PublicPageMetadata = {
  path: string;
  title: string;
  description: string;
  image?: string;
  imageAlt?: string;
  type?: "website" | "article";
};

/** Search and social tags for WatchWave's public, indexable pages. */
export function publicPageHead({
  path,
  title,
  description,
  image = DEFAULT_SHARE_IMAGE,
  imageAlt = "WatchWave — movies, shows, anime, live TV and sports in one place with no ads",
  type = "website",
}: PublicPageMetadata) {
  const url = `${SITE_URL}${path}`;
  return {
    meta: [
      { title },
      { name: "description", content: description },
      { property: "og:title", content: title },
      { property: "og:description", content: description },
      { property: "og:type", content: type },
      { property: "og:url", content: url },
      { property: "og:image", content: image },
      { property: "og:image:width", content: "1200" },
      { property: "og:image:height", content: "630" },
      { property: "og:image:alt", content: imageAlt },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "twitter:title", content: title },
      { name: "twitter:description", content: description },
      { name: "twitter:image", content: image },
      { name: "twitter:image:alt", content: imageAlt },
    ],
    links: [{ rel: "canonical", href: url }],
  };
}
