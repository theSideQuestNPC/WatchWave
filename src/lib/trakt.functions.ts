import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

export const getTraktIntegration = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { traktStatus } = await import("./trakt.server");
    return traktStatus(supabaseAdmin, context.userId);
  });

export const startTraktAuthorization = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { startAuthorization } = await import("./trakt.server");
    return startAuthorization(supabaseAdmin, context.userId);
  });

export const disconnectTraktAccount = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { disconnect } = await import("./trakt.server");
    return disconnect(supabaseAdmin, context.userId);
  });

export const updateTraktPreferences = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z
      .object({
        scrobblePlays: z.boolean().optional(),
        importWatchHistory: z.boolean().optional(),
        syncWatchlist: z.boolean().optional(),
      })
      .refine((value) => Object.keys(value).length > 0)
      .parse(data),
  )
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { updatePreferences } = await import("./trakt.server");
    return updatePreferences(supabaseAdmin, context.userId, {
      ...(data.scrobblePlays !== undefined && { scrobble_plays: data.scrobblePlays }),
      ...(data.importWatchHistory !== undefined && {
        import_watch_history: data.importWatchHistory,
      }),
      ...(data.syncWatchlist !== undefined && { sync_watchlist: data.syncWatchlist }),
    });
  });

export const syncTraktAccount = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => z.object({ force: z.boolean().optional() }).parse(data))
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { syncTrakt } = await import("./trakt.server");
    return syncTrakt(supabaseAdmin, context.userId, data.force);
  });

export const submitTraktScrobble = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z
      .object({
        userId: z.string().uuid(),
        action: z.enum(["start", "pause", "stop"]),
        mediaType: z.enum(["movie", "tv", "anime"]),
        mediaId: z.number().int().positive(),
        imdbId: z
          .string()
          .regex(/^tt\d+$/)
          .optional(),
        season: z.number().int().min(1).optional(),
        episode: z.number().int().min(1).optional(),
        progress: z.number().min(0).max(100),
      })
      .parse(data),
  )
  .handler(async ({ data, context }) => {
    const { userId, ...scrobble } = data;
    if (userId !== context.userId) {
      throw new Error("Playback account changed before Trakt could scrobble.");
    }
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { scrobbleTrakt, TraktHttpError } = await import("./trakt.server");
    try {
      return await scrobbleTrakt(supabaseAdmin, context.userId, scrobble);
    } catch (error) {
      if (error instanceof TraktHttpError && error.status === 429) {
        return { sent: false, retryAfter: error.retryAfter };
      }
      throw error;
    }
  });
