import { describe, expect, it } from "vitest";
import { PROVIDERS, ANIME_PROVIDERS } from "../api";

describe("Vidrift-only playback", () => {
  it("offers only Vidrift for movies and TV", () => {
    expect(PROVIDERS.map((provider) => provider.id)).toEqual(["vidrift"]);
  });
  it("offers only Vidrift for anime", () => {
    expect(ANIME_PROVIDERS.map((provider) => provider.id)).toEqual(["vidrift"]);
  });
  it("leaves native movie, TV and anime controls unmodified", () => {
    expect(PROVIDERS[0]?.movie(550)).toBe("https://embed.vidrift.net/embed/movie/550");
    expect(PROVIDERS[0]?.tv(1399, 1, 2)).toBe("https://embed.vidrift.net/embed/tv/1399/1/2");
    expect(ANIME_PROVIDERS[0]?.url(21, 2, true)).toBe("https://embed.vidrift.net/embed/anilist/21/2?dub=1");
  });
});