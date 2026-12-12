import { expect, test } from "bun:test";
import { shareCardTextColor } from "../shareCardContrast";

test("light artwork behind details uses dark text", () => {
  const pixels = new Uint8Array(1200 * 630 * 4).fill(245);
  expect(shareCardTextColor(pixels, 1200)).toBe("#111111");
});

test("dark artwork behind details uses white text", () => {
  const pixels = new Uint8Array(1200 * 630 * 4).fill(25);
  expect(shareCardTextColor(pixels, 1200)).toBe("#ffffff");
});

test("details contrast follows their local background, not the rest of the card", () => {
  const pixels = new Uint8Array(1200 * 630 * 4).fill(20);
  for (let y = 548; y < 580; y++) {
    for (let x = 60; x < 990; x++) {
      pixels.fill(240, (y * 1200 + x) * 4, (y * 1200 + x) * 4 + 4);
    }
  }
  expect(shareCardTextColor(pixels, 1200)).toBe("#111111");
});