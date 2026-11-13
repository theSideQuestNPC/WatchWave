import { expect, test } from "bun:test";
import { getNextUnwatchedEpisode } from "../progressIndex";

test("continues after the latest completed episode", () => {
  expect(getNextUnwatchedEpisode([10, 11], 1)).toEqual({ season: 1, episode: 12 });
});

test("does not suggest a next episode when none are completed", () => {
  expect(getNextUnwatchedEpisode([], 1)).toBeNull();
});
