import { describe, expect, it } from "vitest";

import {
  accumulateSnow,
  advanceSnowSurface,
  brushSnowSurface,
  createSnowSurface,
} from "../christmasSnowPhysics";

describe("Christmas snow physics", () => {
  it("brushes snow away and gradually refills the depression", () => {
    const surface = createSnowSurface(128, 4, 80);
    accumulateSnow(surface, 64, 24);
    const center = Math.round(64 / surface.cellWidth);
    const originalHeight = surface.heights[center];

    brushSnowSurface(surface, 64, 24);
    const clearedHeight = surface.heights[center];
    expect(clearedHeight).toBeLessThan(originalHeight * 0.1);

    for (let frame = 0; frame < 60; frame += 1) {
      advanceSnowSurface(surface, 1 / 30, 0.5);
    }

    expect(surface.heights[center]).toBeGreaterThan(clearedHeight);
    expect(surface.heights[center]).toBeLessThan(originalHeight);

    for (let frame = 0; frame < 1800; frame += 1) {
      advanceSnowSurface(surface, 1 / 30, 0.5);
    }

    expect(surface.heights[center]).toBeGreaterThan(originalHeight * 0.8);
    expect(surface.heights[center]).toBeLessThan(originalHeight);
  });
});
