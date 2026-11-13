import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

export const getSimklIntegration = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { simklStatus } = await import("./simkl.server");
    return simklStatus(supabaseAdmin, context.userId);
  });

export const startSimklPin = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { startSimklPin: startPin } = await import("./simkl.server");
    return startPin(supabaseAdmin, context.userId);
  });

export const pollSimklPin = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => z.object({ userCode: z.string().min(1).max(64) }).parse(data))
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { pollSimklPin: pollPin } = await import("./simkl.server");
    return pollPin(supabaseAdmin, context.userId, data.userCode);
  });

export const cancelSimklAuthorization = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { cancelSimklPin: cancelPin } = await import("./simkl.server");
    await cancelPin(supabaseAdmin, context.userId);
    return { ok: true };
  });

export const disconnectSimklAccount = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { disconnectSimkl } = await import("./simkl.server");
    await disconnectSimkl(supabaseAdmin, context.userId);
    return { ok: true };
  });

export const updateSimklPreferences = createServerFn({ method: "POST" })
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
    const { updateSimklPreferences: updatePreferences } = await import("./simkl.server");
    return updatePreferences(supabaseAdmin, context.userId, {
      ...(data.scrobblePlays !== undefined && { scrobble_plays: data.scrobblePlays }),
      ...(data.importWatchHistory !== undefined && {
        import_watch_history: data.importWatchHistory,
      }),
      ...(data.syncWatchlist !== undefined && { sync_watchlist: data.syncWatchlist }),
    });
  });

export const syncSimklAccount = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { syncSimkl } = await import("./simkl.server");
    return syncSimkl(supabaseAdmin, context.userId);
  });

export const submitSimklScrobble = createServerFn({ method: "POST" })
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
        tmdbId: z.number().int().positive().optional(),
        malId: z.number().int().positive().optional(),
        title: z.string().min(1).max(500),
        year: z.number().int().min(1870).max(2200).optional(),
        season: z.number().int().min(1).optional(),
        episode: z.number().int().min(1).optional(),
        progress: z.number().min(0).max(100),
      })
      .parse(data),
  )
  .handler(async ({ data, context }) => {
    const { userId, ...scrobble } = data;
    if (userId !== context.userId) {
      throw new Error("Playback account changed before Simkl could scrobble.");
    }
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { scrobbleSimkl, SimklHttpError } = await import("./simkl.server");
    try {
      return await scrobbleSimkl(supabaseAdmin, context.userId, scrobble);
    } catch (error) {
      if (error instanceof SimklHttpError && (error.status === 429 || error.retryAfter !== null)) {
        return {
          sent: false,
          retryAfter: error.retryAfter ?? 20,
        };
      }
      throw error;
    }
  });
