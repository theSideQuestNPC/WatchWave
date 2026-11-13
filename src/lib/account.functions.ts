// Privileged account operations (account deletion) — runs server-side.
import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

export const deleteMyAccount = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { userId, supabase } = context;

    // Owner-scoped cleanup first (RLS applies as the signed-in user).
    await supabase.from("list_items").delete().eq("user_id", userId);
    await supabase.from("title_states").delete().eq("user_id", userId);
    await supabase.from("watch_profiles").delete().eq("user_id", userId);
    await supabase.from("accounts").delete().eq("user_id", userId);

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await supabaseAdmin.auth.admin.deleteUser(userId);
    if (error) throw new Error(error.message);
    return { ok: true };
  });
