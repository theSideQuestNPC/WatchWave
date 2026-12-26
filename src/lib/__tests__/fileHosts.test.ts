import { expect, test } from "bun:test";
import { isPublicHttps } from "../fileHosts";

test("playlist URLs cannot point at internal or non-https targets", () => {
  expect(isPublicHttps(new URL("https://vercetti.org/seg.ts"))).toBe(true);
  for (const bad of [
    "http://vercetti.org/a",
    "https://127.0.0.1/a",
    "https://2130706433/a",
    "https://[::1]/a",
    "https://localhost/a",
    "https://db.internal/a",
  ])
    expect(isPublicHttps(new URL(bad))).toBe(false);
});
