import { expect, test } from "bun:test";
import { resolveAnimeflix } from "../animeflix";

test("reports Animeflix search failures separately from empty search results", async () => {
  const originalFetch = globalThis.fetch;
  const token = crypto.randomUUID();
  let requestedCurrentTitlePage = false;
  let requestedLegacyTitlePage = false;
  const responseAt = (url: string, body: string) => {
    const response = new Response(body);
    Object.defineProperty(response, "url", { value: url });
    return response;
  };
  globalThis.fetch = async (input) => {
    const url = String(input);
    if (url.includes("search-outage")) throw new Error("fetch failed");
    if (url.includes("search-forbidden")) return new Response("", { status: 403 });
    if (url.includes("?s=Dandadan")) {
      return responseAt(
        url,
        `<a class="card" href="https://animeflix.my/dan-da-dan/" title="DAN DA DAN (2024)" data-ep="">
          <div class="card-m">Season 1-2</div>
          <div class="badge-light">FULL</div>
          <div class="card-t">DAN DA DAN</div>
        </a>`,
      );
    }
    if (url === "https://animeflix.my/dan-da-dan/") {
      requestedCurrentTitlePage = true;
      return responseAt(
        url,
        `<div class="dl-card"><span class="q">720p</span><span class="dl-sub">1 GB</span>
          <a class="btn" href="https://episodes.animeflix.my/archives/123">Download</a></div>`,
      );
    }
    if (url.includes("/download-dan-da-dan/")) requestedLegacyTitlePage = true;
    if (url.includes("/archives/123")) {
      return responseAt(
        url,
        `<a href="https://episodes.animeflix.my/getlink/episode1">Episode 1</a>`,
      );
    }
    if (url.includes("/getlink/episode1")) {
      return responseAt(
        url,
        `<a href="https://drive.google.com/file/d/1Abcdefghijk123456/view" class="btn-danger">Instant</a>`,
      );
    }
    return new Response("<html></html>", { status: 200 });
  };

  try {
    const outage = await resolveAnimeflix({
      type: "anime",
      id: `${token}-outage`,
      title: `${token} search-outage`,
    });
    expect(outage.status).toBe(502);
    expect(outage.payload.state).toBe("error");
    expect(outage.payload.error).toContain("fetch failed");

    const forbidden = await resolveAnimeflix({
      type: "anime",
      id: `${token}-forbidden`,
      title: `${token} search-forbidden`,
    });
    expect(forbidden.status).toBe(403);
    expect(forbidden.payload.state).toBe("error");

    const empty = await resolveAnimeflix({
      type: "anime",
      id: `${token}-empty`,
      title: `${token} search-empty`,
    });
    expect(empty.status).toBe(200);
    expect(empty.payload.state).toBe("empty");
    expect(empty.payload.error).toBe("not in the catalogue");

    const currentRoute = await resolveAnimeflix({
      type: "anime",
      id: `${token}-current-route`,
      title: "Dandadan",
      episode: 1,
    });
    expect(currentRoute.status).toBe(200);
    expect(currentRoute.payload.state).toBe("ok");
    expect(currentRoute.payload.count).toBe(1);
    expect(currentRoute.payload.results?.[0].url).toContain("drive.google.com/uc?export=download");
    expect(requestedCurrentTitlePage).toBe(true);
    expect(requestedLegacyTitlePage).toBe(false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
