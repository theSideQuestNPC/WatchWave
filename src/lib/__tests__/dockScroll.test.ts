import { describe, expect, it } from "vitest";
import { dockShouldCompact } from "../dockScroll";
describe("scrolling dock", () => {
  it("compacts away from the top", () => { expect(dockShouldCompact(121, false)).toBe(true); expect(dockShouldCompact(120, false)).toBe(false); });
  it("restores near the top without threshold flicker", () => { expect(dockShouldCompact(90, true)).toBe(true); expect(dockShouldCompact(64, true)).toBe(false); });
});
