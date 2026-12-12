import { describe, expect, it } from "vitest";
import {
  PHONE_DOCK_SCALE,
  dockShouldCompact,
  phoneDockInnerWidth,
  phoneDockRowWidth,
} from "../dockScroll";
describe("scrolling dock", () => {
  it("compacts after a short scroll", () => {
    expect(dockShouldCompact(81, false)).toBe(true);
    expect(dockShouldCompact(80, false)).toBe(false);
  });
  it("restores near the top without threshold flicker", () => {
    expect(dockShouldCompact(49, true)).toBe(true);
    expect(dockShouldCompact(48, true)).toBe(false);
  });
});

describe("phone dock proportions", () => {
  it("sizes icons to fill the bar instead of floating small inside it", () => {
    expect(PHONE_DOCK_SCALE.icon).toBeGreaterThanOrEqual(1.5);
    expect(PHONE_DOCK_SCALE.icon / PHONE_DOCK_SCALE.height).toBeGreaterThanOrEqual(0.44);
  });

  it("keeps the whole tab row inside the narrowest phone", () => {
    expect(phoneDockRowWidth(17, 40)).toBeLessThanOrEqual(phoneDockInnerWidth(320, 17));
    expect(phoneDockRowWidth(18.72, 62)).toBeLessThanOrEqual(phoneDockInnerWidth(390, 18.72));
  });
});
