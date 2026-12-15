import { describe, expect, it } from "vitest";
import type { MediaItem } from "../api";
import {
  matchesEpisodeRange,
  scoreSurprisePick,
  type SurprisePreferences,
} from "../surpriseMeRecommendations";

const preferences: SurprisePreferences = {
  type: "movie",
  genres: ["Action"],
  moods: [],
  audience: null,
  episodes: null,
  rating: null,
  release: null,
  avoids: [],
};

function item(id: number, genreIds: number[]): MediaItem {
  return {
    id,
    type: "movie",
    title: `Title ${id}`,
    overview: "",
    poster: "",
    backdrop: "",
    genre_ids: genreIds,
    rating: 7,
  };
}

describe("Surprise Me recommendation matching", () => {
  it("uses inclusive episode-count boundaries for each range", () => {
    expect(matchesEpisodeRange(1, "1-6")).toBe(true);
    expect(matchesEpisodeRange(6, "1-6")).toBe(true);
    expect(matchesEpisodeRange(7, "1-6")).toBe(false);
    expect(matchesEpisodeRange(51, "51-100")).toBe(true);
    expect(matchesEpisodeRange(100, "51-100")).toBe(true);
    expect(matchesEpisodeRange(100, "100+")).toBe(true);
    expect(matchesEpisodeRange(101, "100+")).toBe(true);
  });

  it("ranks a selected-genre match above an otherwise equal title", () => {
    const matching = item(1, [28]);
    const other = item(2, [35]);

    expect(scoreSurprisePick(matching, preferences, 80)).toBeGreaterThan(
      scoreSurprisePick(other, preferences, 80),
    );
  });

  it("recognizes the Kids genre on family movies", () => {
    const kidsPreferences = { ...preferences, genres: ["Kids"] };

    expect(scoreSurprisePick(item(3, [10751]), kidsPreferences, 80)).toBeGreaterThan(
      scoreSurprisePick(item(4, [28]), kidsPreferences, 80),
    );
  });

  it("ranks close matches by rating and release preferences", () => {
    const filteredPreferences = {
      ...preferences,
      rating: "8+" as const,
      release: "2020s" as const,
    };
    const closeMatch = { ...item(5, [28]), rating: 8.5, year: "2022" };
    const weakerMatch = { ...item(6, [28]), rating: 6.5, year: "2004" };

    expect(scoreSurprisePick(closeMatch, filteredPreferences, 80)).toBeGreaterThan(
      scoreSurprisePick(weakerMatch, filteredPreferences, 80),
    );
  });

  it("prefers picks that honor avoid preferences when falling back to close matches", () => {
    const avoidHorror = { ...preferences, avoids: ["Horror"] };

    expect(scoreSurprisePick(item(7, [28]), avoidHorror, 80)).toBeGreaterThan(
      scoreSurprisePick(item(8, [27]), avoidHorror, 80),
    );
  });
});
