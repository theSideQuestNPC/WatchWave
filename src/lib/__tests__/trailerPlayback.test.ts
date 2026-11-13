import { expect, test } from "bun:test";
import { DEFAULT_PLAYER_PREFERENCES } from "../playerPreferences";
import { canPlayTrailer } from "../trailerPlayback";
test("player and trailers start unmuted by default", () => {
  expect(DEFAULT_PLAYER_PREFERENCES.muted).toBe(false);
  expect(DEFAULT_PLAYER_PREFERENCES.trailersStartMuted).toBe(false);
});
test("autoplay and next-up info are enabled by default", () => {
  expect(DEFAULT_PLAYER_PREFERENCES.autoplay).toBe(true);
  expect(DEFAULT_PLAYER_PREFERENCES.showNextUpInfo).toBe(true);
});
test("main player or another overlay blocks trailers", () => {
  expect(canPlayTrailer(true, false, true)).toBe(false);
  expect(canPlayTrailer(true, false, false)).toBe(true);
});
test("hidden tabs stop trailers", () => {
  expect(canPlayTrailer(true, true, false)).toBe(false);
});
test("scrolling away stops trailers", () => {
  expect(canPlayTrailer(false, false, false)).toBe(false);
});
