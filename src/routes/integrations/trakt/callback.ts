import { createFileRoute } from "@tanstack/react-router";

const PROFILE_URL = "https://watchwave.pro/profile";

function redirectToProfile(status: "connected" | "error"): Response {
  const destination = new URL(PROFILE_URL);
  destination.searchParams.set("trakt", status);
  return Response.redirect(destination, 303);
}

export const Route = createFileRoute("/integrations/trakt/callback")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const params = new URL(request.url).searchParams;
        try {
          const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
          const { completeAuthorization } = await import("@/lib/trakt.server");
          await completeAuthorization(supabaseAdmin, {
            code: params.get("code") ?? undefined,
            state: params.get("state") ?? undefined,
            oauthError: params.get("error") ?? undefined,
          });
          return redirectToProfile("connected");
        } catch (error) {
          console.error(
            "[trakt] OAuth callback failed",
            error instanceof Error ? error.message : "Unknown callback error",
          );
          return redirectToProfile("error");
        }
      },
    },
  },
});
