import { expect, test } from "bun:test";
import { saveSignupPin } from "../signupPin";

test("first signup save sets the PIN without a current PIN", async () => {
  const calls: unknown[][] = [];
  expect(await saveSignupPin("new-profile", true, "1234", null, async (...args) => {
    calls.push(args);
  })).toBe("1234");
  expect(calls).toEqual([["new-profile", "1234", undefined]]);
});

test("Back and Continue with the same PIN does not set it again", async () => {
  let calls = 0;
  expect(await saveSignupPin("new-profile", true, "1234", "1234", async () => {
    calls++;
  })).toBe("1234");
  expect(calls).toBe(0);
});

test("changing the signup PIN supplies the previously saved current PIN", async () => {
  const calls: unknown[][] = [];
  expect(await saveSignupPin("new-profile", true, "5678", "1234", async (...args) => {
    calls.push(args);
  })).toBe("5678");
  expect(calls).toEqual([["new-profile", "5678", "1234"]]);
});

test("turning off the signup PIN clears it with the current PIN", async () => {
  const calls: unknown[][] = [];
  expect(await saveSignupPin("new-profile", false, "1234", "1234", async (...args) => {
    calls.push(args);
  })).toBeNull();
  expect(calls).toEqual([["new-profile", null, "1234"]]);
});

test("failed PIN changes do not report a new saved PIN", async () => {
  await expect(saveSignupPin("new-profile", true, "5678", "1234", async () => {
    throw new Error("PIN save failed");
  })).rejects.toThrow("PIN save failed");
});