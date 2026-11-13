import { expect, test } from "bun:test";
import { getResponsiveTmdbSrcSet } from "@/lib/heroImage";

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
