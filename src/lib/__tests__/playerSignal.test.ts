import { expect, test } from "bun:test";
import { readPlayerSignal } from "../playerSignal";

test("loaded and ready messages do not prove playback", () => {
  expect(readPlayerSignal({ type: "ready" })).toBeNull();
});
test("Bingr status exposes a playback clock", () => {
  expect(readPlayerSignal({ type: "PLAYER_EVENT", data: { event: "playerstatus", currentTime: 12, duration: 100 } })).toEqual({ time: 12, duration: 100, failed: false });
});
test("Vidrift progress exposes a playback clock", () => {
  expect(readPlayerSignal({ type: "vidrift:progress", currentTime: 8, duration: 100 })).toEqual({ time: 8, duration: 100, failed: false });
});
test("explicit source errors trigger recovery", () => {
  expect(readPlayerSignal({ type: "PLAYER_EVENT", data: { event: "error" } })?.failed).toBe(true);
  expect(readPlayerSignal({ type: "vidrift:error" })?.failed).toBe(true);
});