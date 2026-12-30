import { describe, expect, it } from "vitest";
import { hasSignedInAccount } from "../signupAccount";

describe("hasSignedInAccount", () => {
  it("makes a guest create an account during sign-up", () => {
    expect(hasSignedInAccount({ isGuest: true })).toBe(false);
  });
  it("makes a signed-out visitor create an account", () => {
    expect(hasSignedInAccount(null)).toBe(false);
  });
  it("lets a signed-in account skip account creation", () => {
    expect(hasSignedInAccount({ isGuest: false })).toBe(true);
  });
});
