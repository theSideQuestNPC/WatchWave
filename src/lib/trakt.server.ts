import type { Tables } from "@/integrations/supabase/types";
import { decryptIntegrationToken, encryptIntegrationToken } from "./integrationTokenCrypto.server";

const TRAKT_ORIGIN = "https://api.trakt.tv";
const TRAKT_AUTH_ORIGIN = "https://auth.trakt.tv";
const TRAKT_REDIRECT_URI = "https://watchwave.pro/integrations/trakt/callback";
const REFRESH_SKEW_MS = 2 * 60 * 1000;
const OAUTH_STATE_TTL_MS = 10 * 60 * 1000;
const TRAKT_SCHEMA_ERROR =
  "Trakt database setup is incomplete. Apply supabase/migrations/20261110000000_trakt_integration.sql to your Supabase project, then retry.";

type TraktConnection = Tables<"trakt_connections">;
type TraktPreferences = Pick<
  TraktConnection,
  "scrobble_plays" | "import_watch_history" | "sync_watchlist"
>;

export type TraktSyncPayload = {
  watchedMovies: unknown[];
  watchedShows: unknown[];
  playback: unknown[];
  watchlist: unknown[];
};

export class TraktHttpError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly retryAfter: number | null = null,
  ) {
    super(message);
    this.name = "TraktHttpError";
  }
}

function isMissingTraktTable(error: { code?: string }): boolean {
  return error.code === "PGRST205" || error.code === "42P01";
}

function getClientConfig() {
  const clientId = process.env.TRAKT_CLIENT_ID?.trim();
  if (!clientId) {
    throw new Error("Trakt is not configured on the server.");
  }
  // Trakt's token endpoint expects the app secret alongside PKCE when one is issued.
  const clientSecret = process.env.TRAKT_CLIENT_SECRET?.trim() || undefined;
  return { clientId, clientSecret };
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function base64Url(bytes: Uint8Array): string {
  return bytesToBase64(bytes).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function randomBase64Url(byteLength: number): string {
  return base64Url(crypto.getRandomValues(new Uint8Array(byteLength)));
}

async function hashBase64Url(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return base64Url(new Uint8Array(digest));
}

async function hashState(state: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(state));
  return bytesToBase64(new Uint8Array(digest));
}

async function readJson(response: Response): Promise<unknown> {
  const text = await response.text();
  if (!text) return null;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}

async function requestTrakt(
  path: string,
  options: {
    method?: string;
    body?: unknown;
    accessToken?: string;
    allowError?: boolean;
  } = {},
): Promise<{ response: Response; data: unknown }> {
  const { clientId } = getClientConfig();
  const headers = new Headers({
    "Content-Type": "application/json",
    "trakt-api-version": "2",
    "trakt-api-key": clientId,
  });
  if (options.accessToken) headers.set("Authorization", `Bearer ${options.accessToken}`);

  const response = await fetch(`${TRAKT_ORIGIN}${path}`, {
    method: options.method ?? "GET",
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
  const data = await readJson(response);
  if (!response.ok && !options.allowError) {
    const rawRetryAfter = response.headers.get("Retry-After");
    const retryAfter = rawRetryAfter ? Number(rawRetryAfter) : NaN;
    throw new TraktHttpError(
      `Trakt request failed with status ${response.status}.`,
      response.status,
      Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : null,
    );
  }
  return { response, data };
}

async function getConnection(
  supabaseAdmin: (typeof import("@/integrations/supabase/client.server"))["supabaseAdmin"],
  userId: string,
): Promise<TraktConnection | null> {
  const { data, error } = await supabaseAdmin
    .from("trakt_connections")
    .select("*")
    .eq("user_id", userId)
    .maybeSingle();
  if (error) {
    console.error("[trakt] Connection lookup failed", error);
    throw new Error(
      isMissingTraktTable(error) ? TRAKT_SCHEMA_ERROR : "Couldn't load Trakt connection.",
    );
  }
  return data;
}

async function saveTokens(
  supabaseAdmin: (typeof import("@/integrations/supabase/client.server"))["supabaseAdmin"],
  userId: string,
  tokenData: Record<string, unknown>,
  username: string | null,
): Promise<void> {
  const accessToken = tokenData.access_token;
  const refreshToken = tokenData.refresh_token;
  const expiresIn = tokenData.expires_in;
  if (
    typeof accessToken !== "string" ||
    typeof refreshToken !== "string" ||
    typeof expiresIn !== "number" ||
    !Number.isFinite(expiresIn) ||
    expiresIn <= 0
  ) {
    throw new Error("Trakt returned an invalid token response.");
  }
  const existing = await getConnection(supabaseAdmin, userId);
  const { error } = await supabaseAdmin.from("trakt_connections").upsert(
    {
      user_id: userId,
      access_token_encrypted: await encryptIntegrationToken(
        accessToken,
        "TRAKT_TOKEN_ENCRYPTION_KEY",
      ),
      refresh_token_encrypted: await encryptIntegrationToken(
        refreshToken,
        "TRAKT_TOKEN_ENCRYPTION_KEY",
      ),
      expires_at: new Date(Date.now() + expiresIn * 1000).toISOString(),
      username,
      needs_reconnect: false,
      scrobble_plays: existing?.scrobble_plays ?? true,
      import_watch_history: existing?.import_watch_history ?? false,
      sync_watchlist: existing?.sync_watchlist ?? false,
      last_activities: existing?.last_activities ?? null,
      sync_cache: existing?.sync_cache ?? null,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "user_id" },
  );
  if (error) {
    console.error("[trakt] Token persistence failed", error);
    throw new Error("Couldn't securely save the Trakt connection.");
  }
}

async function markReconnectNeeded(
  supabaseAdmin: (typeof import("@/integrations/supabase/client.server"))["supabaseAdmin"],
  userId: string,
): Promise<void> {
  const { error } = await supabaseAdmin
    .from("trakt_connections")
    .update({ needs_reconnect: true, updated_at: new Date().toISOString() })
    .eq("user_id", userId);
  if (error) console.error("[trakt] Failed to update reconnect status", error);
}

async function refreshAccessToken(
  supabaseAdmin: (typeof import("@/integrations/supabase/client.server"))["supabaseAdmin"],
  userId: string,
  connection: TraktConnection,
): Promise<string> {
  const { clientId, clientSecret } = getClientConfig();
  const refreshToken = await decryptIntegrationToken(
    connection.refresh_token_encrypted,
    "TRAKT_TOKEN_ENCRYPTION_KEY",
  );
  const { response, data } = await requestTrakt("/oauth/token", {
    method: "POST",
    body: {
      refresh_token: refreshToken,
      client_id: clientId,
      ...(clientSecret ? { client_secret: clientSecret } : {}),
      redirect_uri: TRAKT_REDIRECT_URI,
      grant_type: "refresh_token",
    },
    allowError: true,
  });
  if (!response.ok || !data || typeof data !== "object") {
    await markReconnectNeeded(supabaseAdmin, userId);
    throw new Error("Trakt needs to be reconnected.");
  }
  const result = data as Record<string, unknown>;
  try {
    await saveTokens(supabaseAdmin, userId, result, connection.username);
  } catch (error) {
    await markReconnectNeeded(supabaseAdmin, userId);
    throw error;
  }
  if (typeof result.access_token !== "string") {
    throw new Error("Trakt returned an invalid refresh response.");
  }
  return result.access_token;
}

async function validAccessToken(
  supabaseAdmin: (typeof import("@/integrations/supabase/client.server"))["supabaseAdmin"],
  userId: string,
): Promise<{ token: string; connection: TraktConnection }> {
  const connection = await getConnection(supabaseAdmin, userId);
  if (!connection) throw new Error("Connect your Trakt account first.");
  if (connection.needs_reconnect) throw new Error("Trakt needs to be reconnected.");
  if (new Date(connection.expires_at).getTime() <= Date.now() + REFRESH_SKEW_MS) {
    const token = await refreshAccessToken(supabaseAdmin, userId, connection);
    const updated = await getConnection(supabaseAdmin, userId);
    if (!updated) throw new Error("Trakt needs to be reconnected.");
    return { token, connection: updated };
  }
  return {
    token: await decryptIntegrationToken(
      connection.access_token_encrypted,
      "TRAKT_TOKEN_ENCRYPTION_KEY",
    ),
    connection,
  };
}

export async function traktStatus(
  supabaseAdmin: (typeof import("@/integrations/supabase/client.server"))["supabaseAdmin"],
  userId: string,
) {
  const connection = await getConnection(supabaseAdmin, userId);
  if (!connection) return { status: "disconnected" as const };
  if (connection.needs_reconnect) {
    return {
      status: "reconnect" as const,
      username: connection.username,
      preferences: preferencesOf(connection),
    };
  }
  try {
    await validAccessToken(supabaseAdmin, userId);
    const updated = await getConnection(supabaseAdmin, userId);
    return {
      status: "connected" as const,
      username: updated?.username ?? connection.username,
      preferences: preferencesOf(updated ?? connection),
    };
  } catch (error) {
    if (error instanceof Error && error.message.includes("reconnected")) {
      return {
        status: "reconnect" as const,
        username: connection.username,
        preferences: preferencesOf(connection),
      };
    }
    throw error;
  }
}

function preferencesOf(connection: TraktPreferences) {
  return {
    scrobblePlays: connection.scrobble_plays,
    importWatchHistory: connection.import_watch_history,
    syncWatchlist: connection.sync_watchlist,
  };
}

export async function startAuthorization(
  supabaseAdmin: (typeof import("@/integrations/supabase/client.server"))["supabaseAdmin"],
  userId: string,
) {
  const { clientId } = getClientConfig();
  const verifier = randomBase64Url(64);
  const challenge = await hashBase64Url(verifier);
  const state = randomBase64Url(32);
  const { error: expiredCleanupError } = await supabaseAdmin
    .from("trakt_oauth_states")
    .delete()
    .lt("expires_at", new Date().toISOString());
  if (expiredCleanupError) {
    console.error("[trakt] Expired OAuth state cleanup failed", expiredCleanupError);
    throw new Error("Couldn't start Trakt authorization.");
  }
  const { error: cleanupError } = await supabaseAdmin
    .from("trakt_oauth_states")
    .delete()
    .eq("user_id", userId);
  if (cleanupError) {
    console.error("[trakt] Previous OAuth state cleanup failed", cleanupError);
    throw new Error(
      isMissingTraktTable(cleanupError)
        ? TRAKT_SCHEMA_ERROR
        : "Couldn't start Trakt authorization.",
    );
  }
  const { error: saveError } = await supabaseAdmin.from("trakt_oauth_states").insert({
    state_hash: await hashState(state),
    user_id: userId,
    verifier_encrypted: await encryptIntegrationToken(verifier, "TRAKT_TOKEN_ENCRYPTION_KEY"),
    expires_at: new Date(Date.now() + OAUTH_STATE_TTL_MS).toISOString(),
  });
  if (saveError) {
    console.error("[trakt] OAuth state could not be saved", saveError);
    throw new Error(
      isMissingTraktTable(saveError)
        ? TRAKT_SCHEMA_ERROR
        : "Couldn't securely start Trakt authorization.",
    );
  }

  const authorizationUrl = new URL("/oauth/authorize", TRAKT_AUTH_ORIGIN);
  authorizationUrl.search = new URLSearchParams({
    response_type: "code",
    client_id: clientId,
    redirect_uri: TRAKT_REDIRECT_URI,
    state,
    code_challenge: challenge,
    code_challenge_method: "S256",
  }).toString();
  return { authorizationUrl: authorizationUrl.toString() };
}

export async function completeAuthorization(
  supabaseAdmin: (typeof import("@/integrations/supabase/client.server"))["supabaseAdmin"],
  input: { code?: string; state?: string; oauthError?: string },
) {
  if (!input.state || input.state.length > 256) {
    throw new Error("Trakt authorization could not be verified. Please reconnect.");
  }
  const { data: oauthState, error } = await supabaseAdmin
    .from("trakt_oauth_states")
    .delete()
    .eq("state_hash", await hashState(input.state))
    .select("user_id, verifier_encrypted, expires_at")
    .maybeSingle();
  if (error) {
    console.error("[trakt] OAuth state could not be consumed", error);
    throw new Error("Trakt authorization could not be verified. Please reconnect.");
  }
  if (!oauthState || new Date(oauthState.expires_at).getTime() <= Date.now()) {
    throw new Error("Trakt authorization expired. Please reconnect.");
  }
  if (input.oauthError) {
    throw new Error("Trakt authorization was cancelled.");
  }
  if (!input.code || input.code.length > 4096) {
    throw new Error("Trakt did not return a valid authorization code.");
  }

  const { clientId, clientSecret } = getClientConfig();
  const verifier = await decryptIntegrationToken(
    oauthState.verifier_encrypted,
    "TRAKT_TOKEN_ENCRYPTION_KEY",
  );
  const { response, data } = await requestTrakt("/oauth/token", {
    method: "POST",
    body: {
      code: input.code,
      client_id: clientId,
      ...(clientSecret ? { client_secret: clientSecret } : {}),
      redirect_uri: TRAKT_REDIRECT_URI,
      grant_type: "authorization_code",
      code_verifier: verifier,
    },
    allowError: true,
  });
  if (!response.ok || !data || typeof data !== "object") {
    console.error(`[trakt] Authorization code exchange failed with status ${response.status}`);
    throw new Error("Trakt couldn't complete authorization. Please reconnect.");
  }

  const tokenData = data as Record<string, unknown>;
  const accessToken = tokenData.access_token;
  if (typeof accessToken !== "string") {
    throw new Error("Trakt returned an invalid authorization response.");
  }

  let username: string | null = null;
  try {
    const { data: settings } = await requestTrakt("/users/settings", {
      accessToken,
    });
    if (settings && typeof settings === "object" && "user" in settings) {
      const user = settings.user;
      if (user && typeof user === "object" && "username" in user) {
        username = typeof user.username === "string" ? user.username : null;
      }
    }
  } catch (requestError) {
    console.error("[trakt] Could not load the connected username", requestError);
  }

  await saveTokens(supabaseAdmin, oauthState.user_id, tokenData, username);
  return { userId: oauthState.user_id, username };
}

export async function disconnect(
  supabaseAdmin: (typeof import("@/integrations/supabase/client.server"))["supabaseAdmin"],
  userId: string,
) {
  const connection = await getConnection(supabaseAdmin, userId);
  let revoked = false;
  if (connection) {
    try {
      const { clientId } = getClientConfig();
      const accessToken = await decryptIntegrationToken(
        connection.access_token_encrypted,
        "TRAKT_TOKEN_ENCRYPTION_KEY",
      );
      const { response } = await requestTrakt("/oauth/revoke", {
        method: "POST",
        body: { token: accessToken, client_id: clientId },
        allowError: true,
      });
      revoked = response.ok;
      if (!revoked) console.error(`[trakt] Token revoke failed with status ${response.status}`);
    } catch (error) {
      console.error("[trakt] Token revoke request failed", error);
    }
  }
  const { error } = await supabaseAdmin.from("trakt_connections").delete().eq("user_id", userId);
  if (error) {
    console.error("[trakt] Connection deletion failed", error);
    throw new Error("Couldn't remove the saved Trakt connection.");
  }
  return { revoked };
}

export async function updatePreferences(
  supabaseAdmin: (typeof import("@/integrations/supabase/client.server"))["supabaseAdmin"],
  userId: string,
  preferences: {
    scrobble_plays?: boolean;
    import_watch_history?: boolean;
    sync_watchlist?: boolean;
  },
) {
  const connection = await getConnection(supabaseAdmin, userId);
  if (!connection) throw new Error("Connect your Trakt account first.");
  const { error } = await supabaseAdmin
    .from("trakt_connections")
    .update({ ...preferences, updated_at: new Date().toISOString() })
    .eq("user_id", userId);
  if (error) {
    console.error("[trakt] Preference update failed", error);
    throw new Error("Couldn't save Trakt settings.");
  }
  return { ok: true };
}

async function authenticatedRequest(
  supabaseAdmin: (typeof import("@/integrations/supabase/client.server"))["supabaseAdmin"],
  userId: string,
  path: string,
  options: { method?: string; body?: unknown } = {},
): Promise<unknown> {
  let { token } = await validAccessToken(supabaseAdmin, userId);
  let result = await requestTrakt(path, { ...options, accessToken: token, allowError: true });
  if (result.response.status === 401) {
    const connection = await getConnection(supabaseAdmin, userId);
    if (!connection) throw new Error("Trakt needs to be reconnected.");
    token = await refreshAccessToken(supabaseAdmin, userId, connection);
    result = await requestTrakt(path, { ...options, accessToken: token, allowError: true });
  }
  if (result.response.status === 429) {
    const seconds = Number(result.response.headers.get("Retry-After"));
    if (Number.isFinite(seconds) && seconds > 0 && seconds <= 30) {
      await new Promise((resolve) => setTimeout(resolve, seconds * 1000));
      result = await requestTrakt(path, { ...options, accessToken: token, allowError: true });
    }
  }
  if (!result.response.ok) {
    if (result.response.status === 401) {
      await markReconnectNeeded(supabaseAdmin, userId);
      throw new Error("Trakt needs to be reconnected.");
    }
    throw new TraktHttpError(
      `Trakt sync request failed with status ${result.response.status}.`,
      result.response.status,
      Number(result.response.headers.get("Retry-After")) || null,
    );
  }
  return result.data;
}

export async function syncTrakt(
  supabaseAdmin: (typeof import("@/integrations/supabase/client.server"))["supabaseAdmin"],
  userId: string,
  force = false,
) {
  const { connection } = await validAccessToken(supabaseAdmin, userId);
  const activities = await authenticatedRequest(supabaseAdmin, userId, "/sync/last_activities");
  if (
    !force &&
    connection.last_activities &&
    JSON.stringify(connection.last_activities) === JSON.stringify(activities) &&
    connection.sync_cache
  ) {
    return { changed: false, data: connection.sync_cache as unknown as TraktSyncPayload };
  }

  const [watchedMovies, watchedShows, playback, watchlist] = await Promise.all([
    connection.import_watch_history
      ? authenticatedRequest(supabaseAdmin, userId, "/sync/watched/movies")
      : Promise.resolve([]),
    connection.import_watch_history
      ? authenticatedRequest(supabaseAdmin, userId, "/sync/watched/shows")
      : Promise.resolve([]),
    authenticatedRequest(supabaseAdmin, userId, "/sync/playback"),
    connection.sync_watchlist
      ? authenticatedRequest(supabaseAdmin, userId, "/sync/watchlist")
      : Promise.resolve([]),
  ]);
  const payload = {
    watchedMovies: Array.isArray(watchedMovies) ? watchedMovies : [],
    watchedShows: Array.isArray(watchedShows) ? watchedShows : [],
    playback: Array.isArray(playback) ? playback : [],
    watchlist: Array.isArray(watchlist) ? watchlist : [],
  };
  const { error } = await supabaseAdmin
    .from("trakt_connections")
    .update({
      last_activities: activities as TraktConnection["last_activities"],
      sync_cache: payload as TraktConnection["sync_cache"],
      updated_at: new Date().toISOString(),
    })
    .eq("user_id", userId);
  if (error) {
    console.error("[trakt] Sync cache save failed", error);
    throw new Error("Trakt synced, but couldn't save the sync cache.");
  }
  return { changed: true, data: payload };
}

export async function scrobbleTrakt(
  supabaseAdmin: (typeof import("@/integrations/supabase/client.server"))["supabaseAdmin"],
  userId: string,
  input: {
    action: "start" | "pause" | "stop";
    mediaType: "movie" | "tv" | "anime";
    mediaId: number;
    imdbId?: string;
    season?: number;
    episode?: number;
    progress: number;
  },
): Promise<{ sent: boolean }> {
  const savedConnection = await getConnection(supabaseAdmin, userId);
  if (!savedConnection || savedConnection.needs_reconnect || !savedConnection.scrobble_plays) {
    return { sent: false };
  }
  const { connection } = await validAccessToken(supabaseAdmin, userId);
  if (!connection.scrobble_plays) return { sent: false };
  const ids = {
    tmdb: input.mediaId,
    ...(input.imdbId ? { imdb: input.imdbId } : {}),
  };
  const item =
    input.mediaType === "movie"
      ? { movie: { ids } }
      : {
          show: { ids },
          episode: { season: input.season ?? 1, number: input.episode ?? 1 },
        };
  await authenticatedRequest(supabaseAdmin, userId, `/scrobble/${input.action}`, {
    method: "POST",
    body: { ...item, progress: input.progress },
  });
  return { sent: true };
}
