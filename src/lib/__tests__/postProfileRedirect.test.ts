import { beforeEach, expect, test } from "bun:test";
import {
  consumePostProfilePath,
  rememberPostProfilePath,
  takePostProfilePath,
} from "@/lib/postProfileRedirect";

beforeEach(() => {
  window.sessionStorage.clear();
});

test("returns a remembered deep link after the picker interposes", () => {
  rememberPostProfilePath("/title/movie/550");
  expect(consumePostProfilePath()).toBe("/title/movie/550");
});

test("consumes the destination once so it can't redirect twice", () => {
  rememberPostProfilePath("/title/tv/1399?season=1&episode=2");
  expect(takePostProfilePath()).toBe("/title/tv/1399?season=1&episode=2");
  expect(takePostProfilePath()).toBe("/");
});

test("returns to the originally requested browse page after profile selection", () => {
  for (const path of ["/tv", "/movies", "/anime", "/search?q=x", "/my-list"]) {
    rememberPostProfilePath(path);
    expect(consumePostProfilePath()).toBe(path);
  }
});

test("falls back to the home page when nothing was remembered", () => {
  expect(takePostProfilePath()).toBe("/");
});

test("never stores picker/auth chrome that would loop", () => {
  for (const path of ["/profiles", "/onboarding", "/auth", "/signup/2", "/reset-password"]) {
    rememberPostProfilePath(path);
    expect(consumePostProfilePath()).toBeNull();
  }
});
