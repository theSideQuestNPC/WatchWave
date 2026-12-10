import { describe, expect, it } from "bun:test";
import { parseExperimentalFeatures } from "../experimentalFeatures";

describe("parseExperimentalFeatures", () => {
  it("defaults Christmas mode on for existing saved settings", () => {
    expect(parseExperimentalFeatures({ enabled: true }).christmasMode).toBe(true);
  });

  it("preserves an explicitly disabled Christmas mode", () => {
    expect(parseExperimentalFeatures({ christmasMode: false }).christmasMode).toBe(false);
  });
});
