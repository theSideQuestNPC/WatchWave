import { describe, expect, it } from "vitest";
import { dockShouldCompact } from "../dockScroll";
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
