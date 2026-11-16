import { expect, test } from "bun:test";
import { getSocialPreviewResponse } from "../socialPreview.server";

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

test("uses escaped title metadata and official artwork for movie share links", async () => {
  const originalFetch = globalThis.fetch;
  const originalApiKey = process.env.TMDB_API_KEY;
  process.env.TMDB_API_KEY = "server-only-test-key";
  globalThis.fetch = async () =>
    new Response(
      JSON.stringify({
        title: 'A & "Great" Movie',
        overview: "A <great> story & more.",
        backdrop_path: "/safe-art.jpg",
      }),
      { headers: { "content-type": "application/json" } },
    );

  try {
    const response = await getSocialPreviewResponse(
      new Request("https://watchwave.pro/title/movie/123", {
        headers: { "user-agent": "TelegramBot" },
      }),
    );
    const html = await response?.text();

    expect(html).toContain("A &amp; &quot;Great&quot; Movie — WatchWave");
    expect(html).toContain("A &lt;great&gt; story &amp; more.");
    expect(html).toContain("https://image.tmdb.org/t/p/w1280/safe-art.jpg");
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
    expect(html).toContain("https://image.tmdb.org/t/p/w1280/anime-art.jpg");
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

test("regular-browser title pages get the title's preview tags instead of the home ones", async () => {
  const originalFetch = globalThis.fetch;
  const originalApiKey = process.env.TMDB_API_KEY;
  process.env.TMDB_API_KEY = "server-only-test-key";
  globalThis.fetch = async () =>
    new Response(JSON.stringify({ title: "Fight Club", overview: "Soap.", poster_path: "/p.jpg" }), {
      headers: { "content-type": "application/json" },
    });
  try {
    const { withTitlePreviewTags } = await import("../socialPreview.server");
    const page = new Response(
      '<html><head><title>WatchWave</title><meta property="og:title" content="WatchWave — Home"/><meta property="og:image" content="https://x/home.png"/></head><body>app</body></html>',
      { headers: { "content-type": "text/html; charset=utf-8" } },
    );
    const out = await withTitlePreviewTags(
      new Request("https://watchwave.pro/title/movie/550", { headers: { "user-agent": "Mozilla/5.0" } }),
      page,
    );
    const html = await out.text();
    expect(html).toContain('<meta property="og:title" content="Fight Club — WatchWave">');
    expect(html).toContain('<meta property="og:image" content="https://image.tmdb.org/t/p/w1280/p.jpg">');
    expect(html).not.toContain("home.png");
    expect(html).toContain("<body>app</body>");
  } finally {
    globalThis.fetch = originalFetch;
    process.env.TMDB_API_KEY = originalApiKey;
  }
});
