import { describe, expect, it } from "vitest";
import { needsAndroidTopFallback, resolveAndroidTopInset } from "./safeAreaFallback";

const base = {
  userAgent:
    "Mozilla/5.0 (Linux; Android 14; CPH2581 Build/UP1A) AppleWebKit/537.36 Chrome/131 Mobile Safari/537.36",
  standalone: false,
  androidAppClass: false,
  measuredTopInset: 0,
  inlineSafeTop: "",
};

describe("needsAndroidTopFallback", () => {
  it("adds the space for the installed Android app", () => {
    expect(needsAndroidTopFallback({ ...base, androidAppClass: true })).toBe(true);
  });

  it("keeps the mobile website flush with the top", () => {
    expect(needsAndroidTopFallback(base)).toBe(false);
  });

  it("keeps a chat app's in-browser page flush even though it is a WebView", () => {
    expect(
      needsAndroidTopFallback({
        ...base,
        userAgent:
          "Mozilla/5.0 (Linux; Android 14; K; wv) AppleWebKit/537.36 Chrome/131 Mobile Safari/537.36",
      }),
    ).toBe(false);
  });

  it("skips when the app shell already set its own value", () => {
    expect(needsAndroidTopFallback({ ...base, androidAppClass: true, inlineSafeTop: "36px" })).toBe(
      false,
    );
  });

  it("uses the fallback when the app shell reports a zero inset", () => {
    expect(needsAndroidTopFallback({ ...base, androidAppClass: true, inlineSafeTop: "0px" })).toBe(
      true,
    );
  });
});

describe("resolveAndroidTopInset", () => {
  it("uses the full measured inset so the header clears the system status bar", () => {
    expect(resolveAndroidTopInset(26)).toBe(26);
  });

  it("uses a 28px fallback when no inset is reported", () => {
    expect(resolveAndroidTopInset(0)).toBe(28);
  });
});
