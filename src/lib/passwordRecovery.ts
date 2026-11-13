import type { SupabaseClient } from "@supabase/supabase-js";

export const PASSWORD_RECOVERY_URL = "https://watchwave.pro/reset-password";
export const RECOVERY_EMAIL_KEY = "watchwave_recovery_email";

export async function requestRecoveryCode(auth: SupabaseClient["auth"], rawEmail: string) {
  const email = rawEmail.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error("Enter a valid email address.");
  }
  const { error } = await auth.resetPasswordForEmail(email, { redirectTo: PASSWORD_RECOVERY_URL });
  if (error) throw error;
  return email;
}

export async function verifyRecoveryCode(auth: SupabaseClient["auth"], rawEmail: string, rawCode: string) {
  const email = rawEmail.trim().toLowerCase();
  const token = rawCode.trim();
  if (!/^\d{6,8}$/.test(token)) throw new Error("Enter the complete code from your email.");
  const { data, error } = await auth.verifyOtp({ email, token, type: "recovery" });
  if (error) throw error;
  if (!data.session || !data.user) throw new Error("Code verification did not complete. Request a new code.");
  const { data: verified, error: userError } = await auth.getUser();
  if (userError) throw userError;
  if (verified.user?.id !== data.user.id) throw new Error("Code verification did not complete. Request a new code.");
  return data.user.id;
}