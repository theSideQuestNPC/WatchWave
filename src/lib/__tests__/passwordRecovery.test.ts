import { expect, test } from "bun:test";
import type { SupabaseClient } from "@supabase/supabase-js";
import { requestRecoveryCode, verifyRecoveryCode } from "../passwordRecovery";

const asAuth = (auth: object) => auth as SupabaseClient["auth"];

test("reset emails use watchwave.pro regardless of the current site", async () => {
  const calls: unknown[] = [];
  await requestRecoveryCode(asAuth({ resetPasswordForEmail: async (...args: unknown[]) => {
    calls.push(args); return { error: null };
  } }), "  Reader@Example.com ");
  expect(calls).toEqual([["reader@example.com", { redirectTo: "https://watchwave.pro/reset-password" }]]);
});

test("code verification must use recovery OTP and validate the recovered user", async () => {
  const calls: unknown[] = [];
  const userId = await verifyRecoveryCode(asAuth({
    verifyOtp: async (input: unknown) => { calls.push(input); return { data: { session: {}, user: { id: "recovered" } }, error: null }; },
    getUser: async () => ({ data: { user: { id: "recovered" } }, error: null }),
  }), "Reader@Example.com", "123456");
  expect(calls).toEqual([{ email: "reader@example.com", token: "123456", type: "recovery" }]);
  expect(userId).toBe("recovered");
});

test("an expired code never authorizes a password update", async () => {
  const expired = new Error("Token has expired");
  await expect(verifyRecoveryCode(asAuth({ verifyOtp: async () => ({ data: { session: null, user: null }, error: expired }) }), "reader@example.com", "123456")).rejects.toThrow("Token has expired");
});

test("a response without a recovery session is rejected", async () => {
  await expect(verifyRecoveryCode(asAuth({ verifyOtp: async () => ({ data: { session: null, user: { id: "recovered" } }, error: null }) }), "reader@example.com", "123456")).rejects.toThrow("Code verification did not complete");
});

test("an unrelated session cannot authorize the new password form", async () => {
  await expect(verifyRecoveryCode(asAuth({
    verifyOtp: async () => ({ data: { session: {}, user: { id: "recovered" } }, error: null }),
    getUser: async () => ({ data: { user: { id: "other-user" } }, error: null }),
  }), "reader@example.com", "123456")).rejects.toThrow("Code verification did not complete");
});