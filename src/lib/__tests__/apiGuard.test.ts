import { expect, test } from "bun:test";
import { apiGuard } from "@/server";

function apiRequest(
  path: string,
  options: { ip?: string; method?: string; headers?: Record<string, string> } = {},
): Request {
  const headers = new Headers(options.headers);
  if (options.ip) headers.set("cf-connecting-ip", options.ip);
  return new Request(`https://watchwave.pro${path}`, {
    method: options.method ?? "GET",
    headers,
  });
}

test("more than 120 combined catalog and artwork reads no longer share one quota", () => {
  for (let index = 0; index < 121; index += 1) {
    expect(
      apiGuard(apiRequest("/api/public/tmdb/discover/movie", { ip: "203.0.113.10" })),
    ).toBeNull();
    expect(apiGuard(apiRequest("/api/public/card-art?ids=1", { ip: "203.0.113.10" }))).toBeNull();
    expect(apiGuard(apiRequest("/api/public/img?u=poster", { ip: "203.0.113.10" }))).toBeNull();
  }
});

test("catalog reads allow 600 requests per visitor and reject request 601", () => {
  for (let index = 0; index < 600; index += 1) {
    expect(
      apiGuard(apiRequest("/api/public/tmdb/discover/movie", { ip: "203.0.113.11" })),
    ).toBeNull();
  }
  const blocked = apiGuard(apiRequest("/api/public/tmdb/search/movie", { ip: "203.0.113.11" }));
  expect(blocked?.status).toBe(429);
  expect(Number(blocked?.headers.get("retry-after"))).toBeGreaterThan(0);
});

test("exhausting movie data does not block artwork for the same visitor", () => {
  for (let index = 0; index < 601; index += 1) {
    apiGuard(apiRequest("/api/public/tmdb/discover/movie", { ip: "203.0.113.12" }));
  }
  expect(apiGuard(apiRequest("/api/public/card-art?ids=1", { ip: "203.0.113.12" }))).toBeNull();
});

test("public reads without a trusted IP never share an unknown-visitor quota", () => {
  for (let index = 0; index < 601; index += 1) {
    expect(apiGuard(apiRequest("/api/public/tmdb/discover/movie"))).toBeNull();
  }
});

test("safe public reads are accepted without Sec-Fetch-Site", () => {
  expect(apiGuard(apiRequest("/api/public/tmdb/discover/movie", { ip: "203.0.113.13" }))).toBeNull();
});

test("cross-site reads and header-less non-read API calls remain blocked", () => {
  expect(
    apiGuard(
      apiRequest("/api/public/tmdb/discover/movie", {
        ip: "203.0.113.14",
        headers: { "sec-fetch-site": "cross-site" },
      }),
    )?.status,
  ).toBe(403);
  expect(
    apiGuard(
      apiRequest("/api/public/tmdb/discover/movie", {
        ip: "203.0.113.14",
        headers: { origin: "https://example.com" },
      }),
    )?.status,
  ).toBe(403);
  expect(
    apiGuard(apiRequest("/api/public/tmdb/discover/movie", { method: "POST" }))?.status,
  ).toBe(403);
});
