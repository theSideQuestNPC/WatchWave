import { describe, expect, it } from "vitest";
import type { MediaItem } from "@/lib/api";
import { isRecentHeroItem, selectPersonalizedHeroItems } from "./heroSelection";

const NOW = Date.UTC(2026, 11, 10);

function item(id: number, year: string, releaseDate?: string): MediaItem {
  return {
    id,
    type: "movie",
    title: `Title ${id}`,
    overview: "",
    poster: "",
    backdrop: "",
    year,
    releaseDate,
  };
}

describe("personalized hero selection", () => {
  it("excludes old classics even when their match scores are high", () => {
    const classic = item(1, "1926");
    const recent = item(2, "2025", "2025-04-12");

    expect(isRecentHeroItem(classic, NOW)).toBe(false);
    expect(
      selectPersonalizedHeroItems(
        [classic, recent],
        (candidate) => (candidate.id === classic.id ? 99 : 75),
        NOW,
      ),
    ).toEqual([recent]);
  });

  it("keeps recent candidates ordered by match score with stable ties", () => {
    const first = item(1, "2025");
    const second = item(2, "2026");
    const third = item(3, "2025", "2025-01-01");
    const scores = new Map([
      [first.id, 80],
      [second.id, 95],
      [third.id, 80],
    ]);

    expect(
      selectPersonalizedHeroItems(
        [first, second, third],
        (candidate) => scores.get(candidate.id) ?? 0,
        NOW,
      ),
    ).toEqual([second, first, third]);
  });

  it("rejects undated titles and titles released too far in the future", () => {
    expect(isRecentHeroItem(item(1, ""), NOW)).toBe(false);
    expect(isRecentHeroItem(item(2, "2028", "2028-01-01"), NOW)).toBe(false);
  });
});
