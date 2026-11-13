import { expect, test } from "bun:test";
import {
  FALLBACK_COMPLETION_WINDOW_SECONDS,
  getOutroCompletionTime,
  hasReachedFallbackCompletion,
} from "../playbackCompletion";

test("marks an IntroDB outro five seconds before its reported start", () => {
  expect(getOutroCompletionTime(3225)).toBe(3220);
});

test("uses a three-minute completion window when there is no IntroDB marker", () => {
  expect(hasReachedFallbackCompletion(3420, 3600)).toBe(true);
  expect(hasReachedFallbackCompletion(3419, 3600)).toBe(false);
  expect(FALLBACK_COMPLETION_WINDOW_SECONDS).toBe(180);
});

test("rejects invalid IntroDB times and implausible playback clocks", () => {
  expect(getOutroCompletionTime(0)).toBeNull();
  expect(hasReachedFallbackCompletion(4000, 3600)).toBe(false);
});
