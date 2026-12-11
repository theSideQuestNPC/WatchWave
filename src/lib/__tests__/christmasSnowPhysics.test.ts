import { describe, expect, it } from "vitest";

import {
  accumulateSnow,
  advanceSnowSurface,
  brushSnowSurface,
  createSnowSurface,
  snowHeightLimit,
} from "../christmasSnowPhysics";

describe("Christmas snow physics", () => {
  it("keeps the pile low with a 40px maximum on large screens", () => {
    expect(snowHeightLimit(1800)).toBe(40);
    expect(snowHeightLimit(962)).toBe(40);
    expect(snowHeightLimit(600)).toBe(27);
    expect(snowHeightLimit(320)).toBe(20);
    const surface = createSnowSurface(400, 8, snowHeightLimit(962));
    for (let step = 0; step < 1000; step += 1) {
      accumulateSnow(surface, (step * 17) % 400, 100);
      advanceSnowSurface(surface, 0.05, 1);
    }
    expect(Math.max(...surface.heights)).toBeLessThanOrEqual(40);
    expect(Math.max(...surface.heights)).toBeGreaterThan(30);
  });
  it("never exceeds the firm height cap after sustained accumulation", () => {
    const surface = createSnowSurface(400, 8, 52);
    for (let step = 0; step < 1000; step += 1) {
      accumulateSnow(surface, (step * 17) % 400, 100);
      advanceSnowSurface(surface, 0.05, 1);
    }
    expect(Math.max(...surface.heights)).toBeGreaterThan(40);
    expect(Math.max(...surface.heights)).toBeLessThanOrEqual(52);
  });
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

  it("keeps snow tapered at the left and right screen edges", () => {
    const surface = createSnowSurface(320, 4, 80);

    for (let frame = 0; frame < 1800; frame += 1) {
      for (let edgeDistance = 0; edgeDistance <= 48; edgeDistance += 8) {
        accumulateSnow(surface, edgeDistance, 3);
        accumulateSnow(surface, 320 - edgeDistance, 3);
      }
      advanceSnowSurface(surface, 1 / 30, 0.5);
    }

    const center = Math.floor(surface.heights.length / 2);
    const edgeCells = Math.ceil(48 / surface.cellWidth);
    const leftEdgeHeight = Math.max(...surface.heights.slice(0, edgeCells + 1));
    const rightEdgeHeight = Math.max(...surface.heights.slice(-edgeCells - 1));
    expect(surface.heights[0]).toBe(0);
    expect(surface.heights[surface.heights.length - 1]).toBe(0);
    expect(leftEdgeHeight).toBeLessThan(10);
    expect(rightEdgeHeight).toBeLessThan(10);
    expect(surface.heights[center]).toBeGreaterThan(leftEdgeHeight);
    expect(surface.heights[center]).toBeGreaterThan(rightEdgeHeight);
  });
});
