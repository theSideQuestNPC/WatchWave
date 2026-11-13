import { describe, expect, it } from "vitest";
import { isTabletViewport } from "../deviceCategory";

describe("tablet device classification", () => {
  const tabletSizes = [
    [768, 1024],
    [744, 1133],
    [810, 1080],
    [820, 1180],
    [834, 1112],
    [834, 1194],
    [834, 1210],
    [1024, 1366],
    [1032, 1376],
    [600, 960],
    [800, 1280],
    [876, 1400],
    [924, 1480],
  ];

  it("recognizes the supplied tablet sizes in portrait and landscape", () => {
    for (const [width, height] of tabletSizes) {
      expect(isTabletViewport(width, height, 5), `${width}x${height}`).toBe(true);
      expect(isTabletViewport(height, width, 5), `${height}x${width}`).toBe(true);
    }
  });

  it("requires touch and keeps phones and larger displays out", () => {
    expect(isTabletViewport(1280, 800, 0)).toBe(false);
    expect(isTabletViewport(390, 844, 5)).toBe(false);
    expect(isTabletViewport(1600, 1000, 5)).toBe(false);
  });
});
