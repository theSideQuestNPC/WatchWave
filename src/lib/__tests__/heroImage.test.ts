import { expect, test } from "bun:test";
import { getHeroImageSource, getResponsiveTmdbSrcSet } from "@/lib/heroImage";

test("prefers the complete portrait poster for mobile hero art", () => {
  expect(getHeroImageSource("/backdrop.jpg", "/poster.jpg", true)).toBe("/poster.jpg");
  expect(getHeroImageSource("/backdrop.jpg", undefined, true)).toBe("/backdrop.jpg");
});

test("keeps the landscape backdrop for desktop hero art", () => {
  expect(getHeroImageSource("/backdrop.jpg", "/poster.jpg", false)).toBe("/backdrop.jpg");
});

test("creates a mobile-first TMDB srcset for hero backdrops", () => {
  expect(getResponsiveTmdbSrcSet("https://image.tmdb.org/t/p/w780/backdrop.jpg")).toBe(
    "https://image.tmdb.org/t/p/w300/backdrop.jpg 300w, https://image.tmdb.org/t/p/w780/backdrop.jpg 780w, https://image.tmdb.org/t/p/w1280/backdrop.jpg 1280w",
  );
});

test("keeps a single source when the asset is already non-responsive", () => {
  expect(getResponsiveTmdbSrcSet("https://image.tmdb.org/t/p/original/backdrop.jpg")).toBe(
    "https://image.tmdb.org/t/p/original/backdrop.jpg",
  );
});
