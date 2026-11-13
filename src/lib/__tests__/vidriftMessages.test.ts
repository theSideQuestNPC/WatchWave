import { expect, test } from "bun:test";
import { isVidriftNextupPlay, parseVidriftProgressMessage } from "../vidriftMessages";

test("parses Vidrift episode progress and the provider's actual ended event", () => {
  expect(
    parseVidriftProgressMessage({ type: "vidrift:progress", currentTime: 80, duration: 100 }),
  ).toEqual({
    currentTime: 80,
    duration: 100,
    event: "time",
  });
  expect(
    parseVidriftProgressMessage({
      type: "vidrift:progress-ended",
      currentTime: 3600,
      duration: 3600,
    }),
  ).toEqual({ currentTime: 3600, duration: 3600, event: "complete" });
});

test("ignores Vidrift completion messages without a real playback clock", () => {
  expect(parseVidriftProgressMessage({ type: "vidrift:progress-ended" })).toBeNull();
  expect(
    parseVidriftProgressMessage({
      type: "vidrift:progress-ended",
      currentTime: 20,
      duration: 0,
    }),
  ).toBeNull();
});

test("recognizes Vidrift's explicit ended message without a playback clock", () => {
  expect(parseVidriftProgressMessage({ type: "vidrift:ended" })).toEqual({
    currentTime: 0,
    duration: 0,
    event: "complete",
  });
});

test("recognizes a Vidrift next-up request for the active episode", () => {
  expect(isVidriftNextupPlay({ type: "vidrift:nextup-play", season: 2, episode: 7 }, 2, 7)).toBe(
    true,
  );
});

test("ignores unrelated or stale Vidrift messages", () => {
  expect(isVidriftNextupPlay({ type: "vidrift:progress", season: 2, episode: 7 }, 2, 7)).toBe(
    false,
  );
  expect(isVidriftNextupPlay({ type: "vidrift:nextup-play", season: 2, episode: 6 }, 2, 7)).toBe(
    false,
  );
  expect(isVidriftNextupPlay(null, 2, 7)).toBe(false);
});
