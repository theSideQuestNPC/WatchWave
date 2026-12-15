import { expect, test } from "bun:test";
import { areAllowedTmdbParams, isAllowedTmdbPath } from "@/lib/tmdbProxyPolicy";

test("allows TMDB paths used by the app", () => {
  expect(isAllowedTmdbPath("/discover/tv")).toBe(true);
  expect(isAllowedTmdbPath("/movie/12345")).toBe(true);
  expect(isAllowedTmdbPath("/tv/12345/season/2")).toBe(true);
  expect(isAllowedTmdbPath("/search/keyword")).toBe(true);
  expect(isAllowedTmdbPath("/collection/12345")).toBe(true);
});

test("rejects unneeded or path-escaping TMDB endpoints", () => {
  expect(isAllowedTmdbPath("/configuration")).toBe(false);
  expect(isAllowedTmdbPath("/account/12345")).toBe(false);
  expect(isAllowedTmdbPath("/movie/../account")).toBe(false);
});

test("allows known query parameters and appended resources", () => {
  expect(
    areAllowedTmdbParams(
      new URLSearchParams({
        language: "en-US",
        page: "2",
        append_to_response: "videos,credits,images",
        include_image_language: "en,null",
      }),
    ),
  ).toBe(true);
  expect(
    areAllowedTmdbParams(
      new URLSearchParams({
        "vote_average.gte": "7",
        "vote_average.lte": "8",
        "with_runtime.lte": "150",
        without_keywords: "123|456",
      }),
    ),
  ).toBe(true);
});

test("rejects unknown parameters, client API keys, and unapproved append fields", () => {
  expect(areAllowedTmdbParams(new URLSearchParams({ api_key: "client-value" }))).toBe(false);
  expect(areAllowedTmdbParams(new URLSearchParams({ path: "/account" }))).toBe(false);
  expect(areAllowedTmdbParams(new URLSearchParams({ append_to_response: "videos,account" }))).toBe(
    false,
  );
  expect(areAllowedTmdbParams(new URLSearchParams({ page: "0" }))).toBe(false);
});
