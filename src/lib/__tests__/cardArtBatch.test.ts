import { expect, test } from "bun:test";
import { requestCardArt } from "@/lib/cardArtBatch";

test("batches card artwork requests from the same render turn", async () => {
  const originalFetch = globalThis.fetch;
  const requests: string[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = new URL(String(input), "http://localhost");
    requests.push(url.searchParams.get("ids") || "");
    const response = Object.fromEntries(
      (url.searchParams.get("ids") || "")
        .split(",")
        .map((key) => [key, { logos: [], backdrops: [] }]),
    );
    return new Response(JSON.stringify(response), {
      headers: { "content-type": "application/json" },
    });
  }) as typeof fetch;

  try {
    const results = await Promise.all([
      requestCardArt("movie", 981234),
      requestCardArt("tv", 981235),
      requestCardArt("movie", 981236),
    ]);

    expect(requests).toHaveLength(1);
    expect(requests[0]).toBe("movie:981234,tv:981235,movie:981236");
    expect(results).toHaveLength(3);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
