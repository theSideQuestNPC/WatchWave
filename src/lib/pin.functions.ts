import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { clientKey, consumeRateLimit } from "@/lib/rateLimit";

/** Verify a profile PIN. Hash/salt never leave the server. */
export const verifyProfilePin = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z
      .object({ profileId: z.string().min(1).max(64), pin: z.string().regex(/^\d{4,12}$/) })
      .parse(data),
  )
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: ok, error } = await supabaseAdmin.rpc("verify_profile_pin", {
      p_user_id: context.userId,
      p_profile_id: data.profileId,
      p_pin: data.pin,
    });
    if (error) {
      console.error("[profile-pin] Verification RPC failed", error);
      throw Object.assign(new Error("Profile PIN service is unavailable."), {
        code: "pf/pin-service-unavailable",
      });
    }
    return { ok: ok === true };
  });

/** Set or clear a profile PIN. Hashing happens in the database. */
export const setProfilePinFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z
      .object({
        profileId: z.string().min(1).max(64),
        pin: z.string().regex(/^(\d{4,12})?$/),
        currentPin: z
          .string()
          .regex(/^\d{4,12}$/)
          .optional(),
      })
      .parse(data),
  )
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: profile, error: profileError } = await supabaseAdmin
      .from("watch_profiles")
      .select("has_pin")
      .eq("user_id", context.userId)
      .eq("id", data.profileId)
      .maybeSingle();
    if (profileError || !profile) {
      console.error("[profile-pin] Profile lookup failed", profileError);
      throw Object.assign(new Error("Profile PIN service is unavailable."), {
        code: "pf/pin-service-unavailable",
      });
    }
    if (profile.has_pin) {
      if (!data.currentPin)
        throw Object.assign(new Error("Enter the current PIN to continue."), {
          code: "pf/pin-current-required",
        });
      const { data: matches, error: verifyError } = await supabaseAdmin.rpc("verify_profile_pin", {
        p_user_id: context.userId,
        p_profile_id: data.profileId,
        p_pin: data.currentPin,
      });
      if (verifyError) {
        console.error("[profile-pin] Current PIN verification failed", verifyError);
        throw Object.assign(new Error("Profile PIN service is unavailable."), {
          code: "pf/pin-service-unavailable",
        });
      }
      if (matches !== true)
        throw Object.assign(new Error("The current PIN is incorrect."), {
          code: "pf/pin-current-invalid",
        });
    }
    const { error } = await supabaseAdmin.rpc("set_profile_pin", {
      p_user_id: context.userId,
      p_profile_id: data.profileId,
      p_pin: data.pin,
    });
    if (error) {
      console.error("[profile-pin] Save RPC failed", error);
      throw Object.assign(new Error("Profile PIN service is unavailable."), {
        code: "pf/pin-service-unavailable",
      });
    }
    if (data.pin) {
      const { data: saved, error: verifyError } = await supabaseAdmin.rpc("verify_profile_pin", {
        p_user_id: context.userId,
        p_profile_id: data.profileId,
        p_pin: data.pin,
      });
      if (verifyError || saved !== true) {
        console.error("[profile-pin] Saved PIN could not be verified", verifyError);
        throw Object.assign(new Error("Profile PIN could not be confirmed in cloud storage."), {
          code: "pf/pin-service-unavailable",
        });
      }
    }
    return { ok: true };
  });

/** Public: username availability check used by the sign-up form. */
export const checkUsernameAvailability = createServerFn({ method: "POST" })
  .validator((data: unknown) => z.object({ username: z.string().min(1).max(32) }).parse(data))
  .handler(async ({ data }) => {
    const request = getRequest();
    const verdict = consumeRateLimit(
      `username-availability:${request ? clientKey(request) : "unknown"}`,
      20,
      60_000,
    );
    if (!verdict.ok) return { available: false };

    try {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { data: free, error } = await supabaseAdmin.rpc("username_available", {
        candidate: data.username.toLowerCase(),
      });
      if (error) {
        console.error("[username_available]", error.message);
        return { available: false };
      }
      return { available: free === true };
    } catch (e) {
      console.error("[username_available] failed", e);
      return { available: false };
    }
  });
