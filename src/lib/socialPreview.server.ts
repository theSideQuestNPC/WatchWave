const SITE_ORIGIN = "https://watchwave.pro";
const DEFAULT_IMAGE = `${SITE_ORIGIN}/images/watchwave-share.jpg`;
// Branded share card for Sports pages and old Live TV links.
const LIVE_IMAGE = `${SITE_ORIGIN}/images/watchwave-sports-share.jpg`;
// Only intercept dedicated social-card fetchers. In-app browser tokens (Line,
// Snapchat, KakaoTalk, Teams, etc.) belong to real people too, and search bots
// must receive the complete SSR document rather than metadata with an empty body.
const SOCIAL_CRAWLER =
  /telegrambot|discordbot|whatsapp|twitterbot|facebookexternalhit|facebot|meta-externalagent|slackbot|linkedinbot|pinterest|vkshare|skypeuripreview|microsoftpreview|redditbot|embedly|iframely|mastodon|bluesky|cardyb|tumblr|outbrain|bitlybot/i;

type Preview = {
  title: string;
  description: string;
  image: string;
  mediaType?: "movie" | "tv" | "anime";
};

const PAGE_PREVIEWS: Record<string, Omit<Preview, "image">> = {
  "/": {
    title: "WatchWave — Home",
    description: "Discover movies, TV shows, anime, and live sports with WatchWave.",
  },
  "/movies": {
    title: "Movies — WatchWave",
    description: "Discover popular movies, new releases, and films picked for you.",
  },
  "/tv": {
    title: "TV Shows — WatchWave",
    description: "Discover TV shows, new episodes, and series picked for you.",
  },
  "/anime": {
    title: "Anime — WatchWave",
    description: "Discover anime series and movies on WatchWave.",
  },
  "/live": {
    title: "Sports — WatchWave",
    description: "Browse live sports streams and upcoming matches on WatchWave.",
  },
  "/sports": {
    title: "Sports — WatchWave",
    description: "Browse live sports streams and upcoming matches on WatchWave.",
  },
  "/categories": {
    title: "Categories — WatchWave",
    description: "Explore genres, collections, services, franchises, and more.",
  },
  "/collections": {
    title: "Collections — WatchWave",
    description: "Keep your favorite movies, shows, and anime together.",
  },
  "/upcoming": {
    title: "Upcoming & New — WatchWave",
    description: "Find upcoming movies, new releases, and recently added titles.",
  },
  "/my-list": {
    title: "My List — WatchWave",
    description: "Your saved movies, TV shows, and anime, all in one place.",
  },
  "/search": {
    title: "Search — WatchWave",
    description: "Search movies, TV shows, and anime on WatchWave.",
  },
  "/explore": {
    title: "Explore — WatchWave",
    description: "Explore movies, shows, and anime by category.",
  },
  "/awards": {
    title: "Awards — WatchWave",
    description: "Discover award-winning movies and television on WatchWave.",
  },
  "/profile": {
    title: "Settings — WatchWave",
    description: "Manage your WatchWave profile and preferences.",
  },
  "/auth": {
    title: "Sign in — WatchWave",
    description: "Sign in to your WatchWave account.",
  },
  "/faq": {
    title: "FAQ — WatchWave",
    description: "Answers to common questions about using WatchWave.",
  },
  "/privacy": {
    title: "Privacy policy — WatchWave",
    description: "Read the WatchWave privacy policy.",
  },
  "/terms": {
    title: "Terms of use — WatchWave",
    description: "Read the WatchWave terms of use.",
  },
  "/disclaimer": {
    title: "Disclaimer — WatchWave",
    description: "Important information about WatchWave.",
  },
};

const escapeHtml = (value: string) =>
  value.replace(/[&<>"']/g, (character) => {
    switch (character) {
      case "&":
        return "&amp;";
      case "<":
        return "&lt;";
      case ">":
        return "&gt;";
      case '"':
        return "&quot;";
      default:
        return "&#39;";
    }
  });

function isSocialCrawler(request: Request): boolean {
  return SOCIAL_CRAWLER.test(request.headers.get("user-agent") ?? "");
}

function tmdbImage(path: unknown): string | null {
  return typeof path === "string" && /^\/[a-zA-Z0-9/_-]+\.(?:jpg|jpeg|png|webp)$/.test(path)
    ? `https://image.tmdb.org/t/p/w1280${path}`
    : null;
}

async function fetchTmdbPreview(type: "movie" | "tv", id: number): Promise<Preview | null> {
  const apiKey = typeof process !== "undefined" ? process.env.TMDB_API_KEY?.trim() : undefined;
  if (!apiKey) return null;

  const url = new URL(`https://api.themoviedb.org/3/${type}/${id}`);
  url.searchParams.set("api_key", apiKey);
  url.searchParams.set("language", "en-US");

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);
  try {
    const response = await fetch(url, {
      headers: { accept: "application/json" },
      signal: controller.signal,
    });
    if (!response.ok) return null;
    const data: unknown = await response.json();
    if (!data || typeof data !== "object") return null;
    const record = data as Record<string, unknown>;
    const title = record.title ?? record.name;
    if (typeof title !== "string" || !title.trim()) return null;
    return {
      title: `${title.trim()} — WatchWave`,
      mediaType: type,
      description:
        typeof record.overview === "string" && record.overview.trim()
          ? record.overview.trim()
          : `Discover ${title.trim()} on WatchWave.`,
      image: tmdbImage(record.backdrop_path) ?? tmdbImage(record.poster_path) ?? DEFAULT_IMAGE,
    };
  } finally {
    clearTimeout(timeout);
  }
}

async function fetchTmdbAnimePreview(title: string, year?: string): Promise<Preview | null> {
  const query = title.trim().slice(0, 160);
  if (!query) return null;

  const apiKey = typeof process !== "undefined" ? process.env.TMDB_API_KEY?.trim() : undefined;
  if (!apiKey) return null;

  const url = new URL("https://api.themoviedb.org/3/search/multi");
  url.searchParams.set("api_key", apiKey);
  url.searchParams.set("query", query);
  url.searchParams.set("include_adult", "false");
  url.searchParams.set("language", "en-US");
  if (year && /^\d{4}$/.test(year)) url.searchParams.set("year", year);

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);
  try {
    const response = await fetch(url, {
      headers: { accept: "application/json" },
      signal: controller.signal,
    });
    if (!response.ok) return null;
    const payload: unknown = await response.json();
    const results =
      payload &&
      typeof payload === "object" &&
      Array.isArray((payload as Record<string, unknown>).results)
        ? ((payload as Record<string, unknown>).results as unknown[])
        : [];
    const normalize = (value: string) => value.toLocaleLowerCase().replace(/[^a-z0-9]/g, "");
    const wantedTitle = normalize(query);
    const matches = results.filter((result): result is Record<string, unknown> => {
      if (!result || typeof result !== "object") return false;
      const record = result as Record<string, unknown>;
      if (record.media_type !== "movie" && record.media_type !== "tv") return false;
      return [record.title, record.name, record.original_title, record.original_name].some(
        (value) => typeof value === "string" && normalize(value) === wantedTitle,
      );
    });
    const record =
      matches.find((result) => {
        const date = result.release_date ?? result.first_air_date;
        return !year || typeof date !== "string" || date.slice(0, 4) === year;
      }) ?? matches[0];
    if (!record) return null;

    const resultTitle = record.title ?? record.name;
    if (typeof resultTitle !== "string" || !resultTitle.trim()) return null;
    const type = record.media_type as "movie" | "tv";
    return {
      title: `${resultTitle.trim()} — WatchWave`,
      mediaType: type,
      description:
        typeof record.overview === "string" && record.overview.trim()
          ? record.overview.trim()
          : `Discover ${resultTitle.trim()} on WatchWave.`,
      image: tmdbImage(record.backdrop_path) ?? tmdbImage(record.poster_path) ?? DEFAULT_IMAGE,
    };
  } finally {
    clearTimeout(timeout);
  }
}

async function previewForUrl(url: URL): Promise<Preview | null> {
  const pathname = url.pathname;
  const titleMatch = /^\/title\/(movie|tv|anime)\/(\d+)$/.exec(pathname);
  if (titleMatch) {
    const id = Number(titleMatch[2]);
    const type = titleMatch[1];
    if (!Number.isSafeInteger(id) || id <= 0) return null;
    try {
      if (type === "anime") {
        const title = url.searchParams.get("title")?.trim().slice(0, 160);
        const year = url.searchParams.get("year")?.trim();
        const preview = title ? await fetchTmdbAnimePreview(title, year) : null;
        return (
          preview ?? {
            title: title ? `${title} — WatchWave` : "Anime on WatchWave",
            description: "Discover anime on WatchWave.",
            image: DEFAULT_IMAGE,
            mediaType: "anime",
          }
        );
      }
      if (type === "movie" || type === "tv") {
        const preview = await fetchTmdbPreview(type, id);
        return (
          preview ?? {
            title: `${type === "movie" ? "Movie" : "TV show"} on WatchWave`,
            description: "Discover movies and TV shows on WatchWave.",
            image: DEFAULT_IMAGE,
            mediaType: type,
          }
        );
      }
      return null;
    } catch (error) {
      console.warn("[social-preview] Couldn't load title metadata", error);
      return {
        title: `${type === "movie" ? "Movie" : type === "tv" ? "TV show" : "Anime"} on WatchWave`,
        description: "Discover movies, TV shows, and anime on WatchWave.",
        image: DEFAULT_IMAGE,
        ...(type === "movie" || type === "tv" || type === "anime" ? { mediaType: type } : {}),
      };
    }
  }

  const page = PAGE_PREVIEWS[pathname];
  if (page) {
    const live = pathname === "/live" || pathname === "/sports";
    return { ...page, image: live ? LIVE_IMAGE : DEFAULT_IMAGE };
  }
  if (
    pathname.startsWith("/api/") ||
    pathname.startsWith("/_serverFn") ||
    pathname.startsWith("/assets/") ||
    pathname.startsWith("/fonts/") ||
    /\.[a-z0-9]{2,8}$/i.test(pathname)
  ) {
    return null;
  }
  return {
    title: "WatchWave",
    description: "Discover movies, TV shows, and anime on WatchWave.",
    image: DEFAULT_IMAGE,
  };
}

function previewTags(url: URL, preview: Preview): string {
  const title = escapeHtml(preview.title);
  const description = escapeHtml(preview.description.slice(0, 500));
  const image = escapeHtml(preview.image);
  const canonical = escapeHtml(`${SITE_ORIGIN}${url.pathname}`);
  const brandedImageSize =
    preview.image === DEFAULT_IMAGE || preview.image === LIVE_IMAGE
      ? '\n<meta property="og:image:width" content="1200">\n<meta property="og:image:height" content="630">'
      : "";
  const openGraphType =
    preview.mediaType === "movie"
      ? "video.movie"
      : preview.mediaType === "tv"
        ? "video.tv_show"
        : preview.mediaType === "anime"
          ? "video.other"
          : "website";
  return `<title>${title}</title>
<meta name="description" content="${description}">
<link rel="canonical" href="${canonical}">
<meta property="og:type" content="${openGraphType}">
<meta property="og:site_name" content="WatchWave">
<meta property="og:url" content="${canonical}">
<meta property="og:title" content="${title}">
<meta property="og:description" content="${description}">
<meta property="og:image" content="${image}">${brandedImageSize}
<meta property="og:image:alt" content="${title}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${title}">
<meta name="twitter:description" content="${description}">
<meta name="twitter:image" content="${image}">`;
}

function renderPreviewPage(url: URL, preview: Preview): Response {
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
${previewTags(url, preview)}
</head>
<body></body>
</html>`;
  return new Response(html, {
    status: 200,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      vary: "user-agent",
    },
  });
}

export async function getSocialPreviewResponse(request: Request): Promise<Response | null> {
  if (!isSocialCrawler(request)) return null;
  const url = new URL(request.url);
  if (request.method !== "GET") return null;
  const preview = await previewForUrl(url);
  return preview ? renderPreviewPage(url, preview) : null;
}

/**
 * Link-preview apps that don't announce themselves as bots (Signal, some
 * iMessage/Teams fetches, chat apps using a browser user agent) get the normal
 * app page. For shared title links, swap the generic home tags in that page
 * for the title's own poster, name and description so every app shows the
 * right thumbnail. Gives up quietly if the lookup is slow.
 */
export async function withTitlePreviewTags(
  request: Request,
  response: Response,
): Promise<Response> {
  if (request.method !== "GET" || response.status !== 200) return response;
  if (!(response.headers.get("content-type") ?? "").includes("text/html")) return response;
  // A real browser navigation gets the original streamed SSR response. Only
  // metadata-less preview fetches need the provider lookup and body rewrite.
  if (
    request.headers.get("sec-fetch-dest") === "document" &&
    request.headers.get("sec-fetch-mode") === "navigate"
  ) {
    return response;
  }
  const url = new URL(request.url);
  if (!/^\/title\/(movie|tv|anime)\/\d+$/.test(url.pathname)) return response;

  const preview = await Promise.race([
    previewForUrl(url).catch(() => null),
    new Promise<null>((resolve) => setTimeout(() => resolve(null), 2500)),
  ]);
  if (!preview) return response;

  const html = await response.text();
  const cleaned = html
    .replace(/<title>[\s\S]*?<\/title>/gi, "")
    .replace(/<meta\s+(?:property|name)="(?:og:[^"]*|twitter:[^"]*|description)"[^>]*>/gi, "")
    .replace(/<link\s+rel="canonical"[^>]*>/gi, "");
  const withTags = cleaned.replace(/<\/head>/i, `${previewTags(url, preview)}</head>`);
  const headers = new Headers(response.headers);
  headers.delete("content-length");
  return new Response(withTags, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}
