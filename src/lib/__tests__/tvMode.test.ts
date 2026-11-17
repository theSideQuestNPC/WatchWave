import { describe, expect, it } from "bun:test";
import { shouldForceTv } from "../tvMode";

const base = { search: "", stored: null, session: null, userAgent: "Mozilla/5.0 (Windows NT 10.0)" };

describe("shouldForceTv", () => {
  it("turns on with ?tv=1", () => expect(shouldForceTv({ ...base, search: "?tv=1" })).toBe(true));
  it("turns on when localStorage tvMode is 1", () =>
    expect(shouldForceTv({ ...base, stored: "1" })).toBe(true));
  it.each(["Linux; Android 11; Android TV", "AFTT Build", "SMART-TV Linux", "Tizen 6.0"])(
    "turns on for TV user agent %s",
    (ua: string) => expect(shouldForceTv({ ...base, userAgent: ua })).toBe(true),
  );
  it("stays off on a normal desktop browser", () => expect(shouldForceTv(base)).toBe(false));
  it("stays off on a phone", () =>
    expect(shouldForceTv({ ...base, userAgent: "Mozilla/5.0 (Linux; Android 14; Pixel 8)" })).toBe(
      false,
    ));
});
