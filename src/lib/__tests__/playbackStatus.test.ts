import { expect, test } from "bun:test";
import { shouldInitializeWatching } from "../playbackStatus";

test("first playback initializes an unset watch status", () => {
  expect(shouldInitializeWatching(undefined)).toBe(true);
});
test("progress and exit flushes never resave an existing watching status", () => {
  expect(shouldInitializeWatching("watching")).toBe(false);
});
test("playback preserves viewer-selected paused, dropped and watched statuses", () => {
  for (const status of ["paused", "dropped", "watched"] as const) {
    expect(shouldInitializeWatching(status)).toBe(false);
  }
});