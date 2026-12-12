import { expect, test } from "bun:test";
import {
  fetchTmdbPreview,
  getSocialPreviewResponse,
  titleArtworkFallback,
} from "../socialPreview.server";

test("returns social metadata for crawlers but not regular visitors", async () => {
  const crawlerRequest = new Request("https://watchwave.pro/movies", {
    headers: { "user-agent": "Discordbot/2.0" },
  });
  const response = await getSocialPreviewResponse(crawlerRequest);

  expect(response?.status).toBe(200);
  expect(response?.headers.get("content-type")).toContain("text/html");
  expect(await response?.text()).toContain(
    '<meta property="og:title" content="Movies — WatchWave">',
  );
  expect(
    await getSocialPreviewResponse(
      new Request("https://watchwave.pro/movies", {
        headers: { "user-agent": "Mozilla/5.0" },
      }),
    ),
  ).toBeNull();
});

test("uses escaped details, logos and a generated card for movie share links", async () => {
  const originalFetch = globalThis.fetch;
  const originalApiKey = process.env.TMDB_API_KEY;
  process.env.TMDB_API_KEY = "server-only-test-key";
  let requestedUrl = "";
  globalThis.fetch = async (input) => {
    requestedUrl = String(input);
    return new Response(
      JSON.stringify({
        title: 'A & "Great" Movie',
        overview: "A <great> story & more.",
        backdrop_path: "/safe-art.jpg",
        release_date: "2024-03-01",
        vote_average: 8.74,
        genres: [{ name: "Drama" }, { name: "Thriller" }, { name: "Mystery" }, { name: "Crime" }],
        images: { logos: [{ iso_639_1: "en", file_path: "/movie-logo.png" }] },
      }),
      { headers: { "content-type": "application/json" } },
    );
  };

  try {
    const response = await getSocialPreviewResponse(
      new Request("https://watchwave.pro/title/movie/123", {
        headers: { "user-agent": "TelegramBot" },
      }),
    );
    const html = await response?.text();
    const preview = await fetchTmdbPreview("movie", 123);

    expect(html).toContain("A &amp; &quot;Great&quot; Movie — WatchWave");
    expect(html).toContain("Movie · 2024 · ★ 8.7 · Drama · Thriller · Mystery");
    expect(html).toContain("A &lt;great&gt; story &amp; more.");
    expect(html).toContain("https://watchwave.pro/api/public/title-card/movie/123");
    expect(html).not.toContain("Crime");
    expect(preview?.titleLogo).toBe("https://image.tmdb.org/t/p/w500/movie-logo.png");
    expect(new URL(requestedUrl).searchParams.get("append_to_response")).toBe("images");
    expect(html).not.toContain("server-only-test-key");
  } finally {
    globalThis.fetch = originalFetch;
    if (originalApiKey === undefined) delete process.env.TMDB_API_KEY;
    else process.env.TMDB_API_KEY = originalApiKey;
  }
});

test("resolves anime share titles through TMDB rather than an AniList id", async () => {
  const originalFetch = globalThis.fetch;
  const originalApiKey = process.env.TMDB_API_KEY;
  process.env.TMDB_API_KEY = "server-only-test-key";
  let requestedUrl = "";
  globalThis.fetch = async (input) => {
    requestedUrl = String(input);
    return new Response(
      JSON.stringify({
        results: [
          {
            media_type: "tv",
            name: "Example Anime",
            first_air_date: "2024-04-01",
            overview: "A TMDB anime overview.",
            backdrop_path: "/anime-art.jpg",
          },
        ],
      }),
      { headers: { "content-type": "application/json" } },
    );
  };

  try {
    const response = await getSocialPreviewResponse(
      new Request("https://watchwave.pro/title/anime/456?title=Example%20Anime&year=2024", {
        headers: { "user-agent": "WhatsApp" },
      }),
    );
    const html = await response?.text();
    const searchUrl = new URL(requestedUrl);

    expect(searchUrl.hostname).toBe("api.themoviedb.org");
    expect(searchUrl.pathname).toBe("/3/search/multi");
    expect(searchUrl.searchParams.get("query")).toBe("Example Anime");
    expect(searchUrl.searchParams.get("year")).toBe("2024");
    expect(html).toContain('<meta property="og:type" content="video.tv_show">');
    expect(html).toContain("Example Anime — WatchWave");
    expect(html).toContain(
      "https://watchwave.pro/api/public/title-card/anime/456?v=3&amp;title=Example+Anime&amp;year=2024",
    );
  } finally {
    globalThis.fetch = originalFetch;
    if (originalApiKey === undefined) delete process.env.TMDB_API_KEY;
    else process.env.TMDB_API_KEY = originalApiKey;
  }
});

test("does not make a provider request for an anime link without a title", async () => {
  const originalFetch = globalThis.fetch;
  let fetchCalled = false;
  globalThis.fetch = async () => {
    fetchCalled = true;
    return new Response("unexpected", { status: 500 });
  };

  try {
    const response = await getSocialPreviewResponse(
      new Request("https://watchwave.pro/title/anime/456", {
        headers: { "user-agent": "TelegramBot" },
      }),
    );
    const html = await response?.text();

    expect(fetchCalled).toBe(false);
    expect(html).toContain("Anime on WatchWave");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("metadata-less title preview fetches get the title's tags instead of the home ones", async () => {
  const originalFetch = globalThis.fetch;
  const originalApiKey = process.env.TMDB_API_KEY;
  process.env.TMDB_API_KEY = "server-only-test-key";
  globalThis.fetch = async () =>
    new Response(
      JSON.stringify({ title: "Fight Club", overview: "Soap.", poster_path: "/p.jpg" }),
      {
        headers: { "content-type": "application/json" },
      },
    );
  try {
    const { withTitlePreviewTags } = await import("../socialPreview.server");
    const page = new Response(
      '<html><head><title>WatchWave</title><meta property="og:title" content="WatchWave — Home"/><meta property="og:image" content="https://x/home.png"/></head><body>app</body></html>',
      { headers: { "content-type": "text/html; charset=utf-8" } },
    );
    const out = await withTitlePreviewTags(
      new Request("https://watchwave.pro/title/movie/550", {
        headers: { "user-agent": "Mozilla/5.0" },
      }),
      page,
    );
    const html = await out.text();
    expect(html).toContain('<meta property="og:title" content="Fight Club — WatchWave">');
    expect(html).toContain(
      '<meta property="og:image" content="https://watchwave.pro/api/public/title-card/movie/550?v=3">',
    );
    expect(html).not.toContain("home.png");
    expect(html).toContain("<body>app</body>");
  } finally {
    globalThis.fetch = originalFetch;
    process.env.TMDB_API_KEY = originalApiKey;
  }
});

test("in-app browsers and search engines receive the app instead of a blank preview", async () => {
  const userAgents = [
    "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36 Line/13.1.0",
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Snapchat/12.0",
    "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36 KAKAOTALK",
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36 Teams/1.7",
    "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
    "Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)",
  ];

  for (const userAgent of userAgents) {
    expect(
      await getSocialPreviewResponse(
        new Request("https://watchwave.pro/movies", { headers: { "user-agent": userAgent } }),
      ),
    ).toBeNull();
  }
});

test("normal title navigation returns the streamed app without a metadata lookup", async () => {
  const originalFetch = globalThis.fetch;
  let fetchCalled = false;
  globalThis.fetch = async () => {
    fetchCalled = true;
    return new Response("unexpected", { status: 500 });
  };

  try {
    const { withTitlePreviewTags } = await import("../socialPreview.server");
    const page = new Response("<html><head></head><body>app</body></html>", {
      headers: { "content-type": "text/html; charset=utf-8" },
    });
    const out = await withTitlePreviewTags(
      new Request("https://watchwave.pro/title/movie/550", {
        headers: {
          "user-agent": "Mozilla/5.0",
          "sec-fetch-dest": "document",
          "sec-fetch-mode": "navigate",
        },
      }),
      page,
    );

    expect(out).toBe(page);
    expect(fetchCalled).toBe(false);
    expect(await out.text()).toBe("<html><head></head><body>app</body></html>");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("legacy Live TV and Sports share cards advertise only Sports", async () => {
  for (const path of ["/live", "/sports"]) {
    const response = await getSocialPreviewResponse(
      new Request(`https://watchwave.pro${path}`, {
        headers: { "user-agent": "Discordbot/2.0" },
      }),
    );
    const html = await response?.text();
    expect(html).toContain('<meta property="og:title" content="Sports — WatchWave">');
    expect(html).not.toContain("Live TV");
  }
});

test("a failed title card falls back to that title's artwork, not the website card", () => {
  const image = "https://image.tmdb.org/t/p/w1280/klaus.jpg";
  const response = titleArtworkFallback({ title: "Klaus", description: "Movie", image });
  expect(response.status).toBe(302);
  expect(response.headers.get("location")).toBe(image);
  expect(response.headers.get("cache-control")).toBe("no-store");
});

test("unavailable title artwork never redirects to the generic website image", () => {
  for (const preview of [
    null,
    {
      title: "Klaus",
      description: "Movie",
      image: "https://watchwave.pro/images/watchwave-share.jpg",
    },
  ]) {
    const response = titleArtworkFallback(preview);
    expect(response.status).toBe(503);
    expect(response.headers.get("location")).toBeNull();
    expect(response.headers.get("cache-control")).toBe("no-store");
  }
});

test("a failed movie metadata lookup still advertises a title-specific image", async () => {
  const originalFetch = globalThis.fetch;
  const originalApiKey = process.env.TMDB_API_KEY;
  process.env.TMDB_API_KEY = "server-only-test-key";
  globalThis.fetch = async () => new Response("Unavailable", { status: 503 });
  try {
    const response = await getSocialPreviewResponse(
      new Request("https://watchwave.pro/title/movie/508965", {
        headers: { "user-agent": "TelegramBot" },
      }),
    );
    const html = await response?.text();
    expect(html).toContain("https://watchwave.pro/api/public/title-card/movie/508965?v=3");
    expect(html).not.toContain("/images/watchwave-share.jpg");
  } finally {
    globalThis.fetch = originalFetch;
    if (originalApiKey === undefined) delete process.env.TMDB_API_KEY;
    else process.env.TMDB_API_KEY = originalApiKey;
  }
});
