import { expect, test } from "bun:test";
import { hasTrailerEnded } from "../trailerEnded";
test("advances when the native YouTube iframe reports ended in info", () => {
  expect(hasTrailerEnded({ event: "onStateChange", info: 0 })).toBe(true);
});
test("advances when YouTube emits its ended event", () => {
  expect(hasTrailerEnded({ event: "onStateChange", data: 0 })).toBe(true);
});
test("advances when completion arrives through playback info", () => {
  expect(hasTrailerEnded({ event: "infoDelivery", info: { playerState: 0 } })).toBe(true);
});
test("does not advance on playing, paused or incomplete messages", () => {
  for (const state of [1, 2, 3, -1]) {
    expect(hasTrailerEnded({ event: "onStateChange", info: state })).toBe(false);
    expect(hasTrailerEnded({ event: "infoDelivery", info: { playerState: state } })).toBe(false);
  }
  expect(hasTrailerEnded({ event: "infoDelivery", info: {} })).toBe(false);
});