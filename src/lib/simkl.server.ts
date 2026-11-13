import type { Json, Tables } from "@/integrations/supabase/types";
import { decryptIntegrationToken, encryptIntegrationToken } from "./integrationTokenCrypto.server";

const SIMKL_ORIGIN = "https://api.simkl.com";
const SIMKL_APP_NAME = "watchwave";
const SIMKL_APP_VERSION = "1.0";
const SIMKL_USER_AGENT = "watchwave/1.0";
const SIMKL_SCHEMA_ERROR =
  "Simkl database setup is incomplete. Apply supabase/migrations/20261110010000_simkl_integration.sql to your Supabase project, then retry.";
const SIMKL_ENCRYPTION_KEY = "SIMKL_TOKEN_ENCRYPTION_KEY";

type SimklConnection = Tables<"simkl_connections">;
type SimklActivities = Record<string, unknown> & { all?: string };
type SimklSyncPayload = {
  movies: Json[];
  shows: Json[];
  anime: Json[];
  playback: Json[];
};

export class SimklHttpError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly retryAfter: number | null = null,
  ) {
    super(message);
    this.name = "SimklHttpError";
  }
}

function isMissingSimklTable(error: { code?: string }): boolean {
  return error.code === "PGRST205" || error.code === "42P01";
}

function schemaError(error: { code?: string }, fallback: string): Error {
  return new Error(isMissingSimklTable(error) ? SIMKL_SCHEMA_ERROR : fallback);
}

function clientId(): string {
  const value = process.env.SIMKL_CLIENT_ID?.trim();
  if (!value) throw new Error("Simkl is not configured on the server.");
  return value;
}

function retryAfterSeconds(value: string | null): number | null {
  if (!value) return null;
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) return Math.ceil(seconds);
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp)
    ? Math.max(1, Math.ceil((timestamp - Date.now()) / 1000))
    : null;
}

function hashCode(code: string): Promise<ArrayBuffer> {
  const encoded = new TextEncoder().encode(code);
  const buffer = new ArrayBuffer(encoded.byteLength);
  new Uint8Array(buffer).set(encoded);
  return crypto.subtle.digest("SHA-256", buffer);
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function hashCodeHex(code: string): Promise<string> {
  return bytesToHex(new Uint8Array(await hashCode(code)));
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

async function requestSimkl(
  path: string,
  options: {
    method?: string;
    body?: unknown;
    accessToken?: string;
    allowError?: boolean;
  } = {},
): Promise<{ response: Response; data: unknown }> {
  const url = new URL(path, SIMKL_ORIGIN);
  url.searchParams.set("client_id", clientId());
  url.searchParams.set("app-name", SIMKL_APP_NAME);
  url.searchParams.set("app-version", SIMKL_APP_VERSION);
  const headers = new Headers({
    "Content-Type": "application/json",
    "User-Agent": SIMKL_USER_AGENT,
  });
  if (options.accessToken) headers.set("Authorization", `Bearer ${options.accessToken}`);

  const response = await fetch(url, {
    method: options.method ?? "GET",
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
  const data = await readJson(response);
  if (!response.ok && !options.allowError) {
    const retryAfter = retryAfterSeconds(response.headers.get("Retry-After"));
    const responseMessage =
      data && typeof data === "object" && "message" in data && typeof data.message === "string"
        ? data.message
        : "";
    const rateLimited = response.status === 400 && /rate.?limit/i.test(responseMessage);
    throw new SimklHttpError(
      `Simkl request failed with status ${response.status}.`,
      response.status,
      retryAfter ?? (rateLimited ? 20 : null),
    );
  }
  return { response, data };
}

async function getConnection(
  supabaseAdmin: (typeof import("@/integrations/supabase/client.server"))["supabaseAdmin"],
  userId: string,
): Promise<SimklConnection | null> {
  const { data, error } = await supabaseAdmin
    .from("simkl_connections")
    .select("*")
    .eq("user_id", userId)
    .maybeSingle();
  if (error) {
    console.error("[simkl] Connection lookup failed", error);
    throw schemaError(error, "Couldn't load the Simkl connection.");
  }
  return data;
}

type SimklTokens = {
  accessToken: string;
  refreshToken: string | null;
  expiresIn: number | null;
};

const SIMKL_SCOPE = "media:read media:write";
const SIMKL_DEVICE_GRANT = "urn:ietf:params:oauth:grant-type:device_code";
/** Refresh a little before Simkl's 7-day access-token expiry. */
const SIMKL_REFRESH_MARGIN_MS = 10 * 60 * 1000;

function oauthError(data: unknown): string {
  return data && typeof data === "object" && "error" in data && typeof data.error === "string"
    ? data.error
    : "";
}

function readTokens(data: unknown): SimklTokens | null {
  if (!data || typeof data !== "object") return null;
  const record = data as Record<string, unknown>;
  if (typeof record.access_token !== "string" || !record.access_token) return null;
  return {
    accessToken: record.access_token,
    refreshToken: typeof record.refresh_token === "string" ? record.refresh_token : null,
    expiresIn: typeof record.expires_in === "number" ? record.expires_in : null,
  };
}

function requestSimklToken(body: Record<string, string>) {
  return requestSimkl("/oauth2/token", {
    method: "POST",
    body: { client_id: clientId(), ...body },
    allowError: true,
  });
}

async function saveToken(
  supabaseAdmin: (typeof import("@/integrations/supabase/client.server"))["supabaseAdmin"],
  userId: string,
  tokens: SimklTokens,
): Promise<void> {
  const existing = await getConnection(supabaseAdmin, userId);
  const refreshToken =
    tokens.refreshToken ??
    (existing?.refresh_token_encrypted
      ? await decryptIntegrationToken(existing.refresh_token_encrypted, SIMKL_ENCRYPTION_KEY)
      : null);
  const { error } = await supabaseAdmin.from("simkl_connections").upsert(
    {
      user_id: userId,
      access_token_encrypted: await encryptIntegrationToken(
        tokens.accessToken,
        SIMKL_ENCRYPTION_KEY,
      ),
      refresh_token_encrypted: refreshToken
        ? await encryptIntegrationToken(refreshToken, SIMKL_ENCRYPTION_KEY)
        : null,
      access_token_expires_at: tokens.expiresIn
        ? new Date(Date.now() + tokens.expiresIn * 1000).toISOString()
        : null,
      needs_reconnect: false,
      scrobble_plays: existing?.scrobble_plays ?? false,
      import_watch_history: existing?.import_watch_history ?? false,
      sync_watchlist: existing?.sync_watchlist ?? false,
      last_activities: existing?.last_activities ?? null,
      sync_cache: existing?.sync_cache ?? null,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "user_id" },
  );
  if (error) {
    console.error("[simkl] Token persistence failed", error);
    throw schemaError(error, "Couldn't securely save the Simkl connection.");
  }
}

async function markReconnectNeeded(
  supabaseAdmin: (typeof import("@/integrations/supabase/client.server"))["supabaseAdmin"],
  userId: string,
): Promise<void> {
  const { error } = await supabaseAdmin
    .from("simkl_connections")
    .update({ needs_reconnect: true, updated_at: new Date().toISOString() })
    .eq("user_id", userId);
  if (error) console.error("[simkl] Failed to update reconnect status", error);
}

export async function simklStatus(
  supabaseAdmin: (typeof import("@/integrations/supabase/client.server"))["supabaseAdmin"],
  userId: string,
) {
  const connection = await getConnection(supabaseAdmin, userId);
  if (!connection) return { status: "disconnected" as const };
  return {
    status: connection.needs_reconnect ? ("reconnect" as const) : ("connected" as const),
    preferences: {
      scrobblePlays: connection.scrobble_plays,
      importWatchHistory: connection.import_watch_history,
      syncWatchlist: connection.sync_watchlist,
    },
  };
}

export async function startSimklPin(
  supabaseAdmin: (typeof import("@/integrations/supabase/client.server"))["supabaseAdmin"],
  userId: string,
) {
  const { error: oldCodeError } = await supabaseAdmin
    .from("simkl_pin_codes")
    .delete()
    .eq("user_id", userId);
  if (oldCodeError) {
    console.error("[simkl] Previous PIN cleanup failed", oldCodeError);
    throw schemaError(oldCodeError, "Couldn't start Simkl authorization.");
  }

  const { response, data } = await requestSimkl("/oauth2/device", {
    method: "POST",
    body: { client_id: clientId(), scope: SIMKL_SCOPE },
    allowError: true,
  });
  if (!response.ok || !data || typeof data !== "object") {
    console.error(`[simkl] Device authorization failed (${response.status} ${oauthError(data)})`);
    throw new Error("Simkl couldn't create a code. Please try again.");
  }
  const result = data as Record<string, unknown>;
  if (
    typeof result.device_code !== "string" ||
    typeof result.user_code !== "string" ||
    typeof result.expires_in !== "number" ||
    typeof result.interval !== "number"
  ) {
    throw new Error("Simkl returned an invalid PIN response.");
  }

  const codeHash = await hashCodeHex(result.user_code);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + result.expires_in * 1000).toISOString();
  const { error: saveError } = await supabaseAdmin.from("simkl_pin_codes").insert({
    user_id: userId,
    user_code_hash: codeHash,
    device_code_encrypted: await encryptIntegrationToken(result.device_code, SIMKL_ENCRYPTION_KEY),
    interval_seconds: Math.max(1, Math.ceil(result.interval)),
    expires_at: expiresAt,
    last_polled_at: now.toISOString(),
    updated_at: now.toISOString(),
  });
  if (saveError) {
    console.error("[simkl] PIN state could not be saved", saveError);
    throw schemaError(saveError, "Couldn't securely start Simkl authorization.");
  }

  return {
    userCode: result.user_code,
    verificationUrl:
      typeof result.verification_uri_complete === "string" &&
      result.verification_uri_complete.startsWith("https://simkl.com/")
        ? result.verification_uri_complete
        : "https://simkl.com/pin",
    expiresAt,
    interval: Math.max(1, Math.ceil(result.interval)),
  };
}

export async function cancelSimklPin(
  supabaseAdmin: (typeof import("@/integrations/supabase/client.server"))["supabaseAdmin"],
  userId: string,
): Promise<void> {
  const { error } = await supabaseAdmin.from("simkl_pin_codes").delete().eq("user_id", userId);
  if (error) {
    console.error("[simkl] PIN cancellation failed", error);
    throw schemaError(error, "Couldn't close Simkl authorization.");
  }
}

export async function pollSimklPin(
  supabaseAdmin: (typeof import("@/integrations/supabase/client.server"))["supabaseAdmin"],
  userId: string,
  userCode: string,
) {
  const codeHash = await hashCodeHex(userCode);
  const { data: pin, error } = await supabaseAdmin
    .from("simkl_pin_codes")
    .select("*")
    .eq("user_id", userId)
    .eq("user_code_hash", codeHash)
    .maybeSingle();
  if (error) {
    console.error("[simkl] PIN lookup failed", error);
    throw schemaError(error, "Couldn't check Simkl authorization.");
  }
  if (!pin) return { status: "invalid" as const };
  const expiresAt = new Date(pin.expires_at).getTime();
  if (expiresAt <= Date.now()) {
    await cancelSimklPin(supabaseAdmin, userId);
    return { status: "expired" as const };
  }

  const interval = Math.max(1, pin.interval_seconds);
  const previousPoll = pin.last_polled_at
    ? new Date(pin.last_polled_at).getTime()
    : new Date(pin.updated_at).getTime();
  const remainingMs = interval * 1000 - (Date.now() - previousPoll);
  if (remainingMs > 0) {
    return { status: "pending" as const, interval: Math.max(1, Math.ceil(remainingMs / 1000)) };
  }

  const polledAt = new Date().toISOString();
  const { error: updateError } = await supabaseAdmin
    .from("simkl_pin_codes")
    .update({ last_polled_at: polledAt, updated_at: polledAt })
    .eq("user_id", userId)
    .eq("user_code_hash", codeHash);
  if (updateError) {
    console.error("[simkl] PIN poll interval could not be saved", updateError);
    throw schemaError(updateError, "Couldn't check Simkl authorization.");
  }

  if (!pin.device_code_encrypted) {
    await cancelSimklPin(supabaseAdmin, userId);
    return { status: "expired" as const };
  }
  const deviceCode = await decryptIntegrationToken(pin.device_code_encrypted, SIMKL_ENCRYPTION_KEY);

  let result: { response: Response; data: unknown };
  try {
    result = await requestSimklToken({ grant_type: SIMKL_DEVICE_GRANT, device_code: deviceCode });
  } catch (requestError) {
    console.error("[simkl] Device polling request failed", requestError);
    return { status: "pending" as const, interval };
  }
  const code = oauthError(result.data);
  if (code === "authorization_pending") {
    return { status: "pending" as const, interval };
  }
  if (code === "slow_down" || result.response.status === 429) {
    const slower = interval + 5;
    await supabaseAdmin
      .from("simkl_pin_codes")
      .update({ interval_seconds: slower })
      .eq("user_id", userId)
      .eq("user_code_hash", codeHash);
    return { status: "slow_down" as const, interval: slower };
  }
  if (code === "expired_token") {
    await cancelSimklPin(supabaseAdmin, userId);
    return { status: "expired" as const };
  }
  if (code === "access_denied") {
    await cancelSimklPin(supabaseAdmin, userId);
    return { status: "error" as const, message: "Simkl authorization was denied." };
  }
  const tokens = result.response.ok ? readTokens(result.data) : null;
  if (!tokens) {
    console.error(`[simkl] Device poll returned status ${result.response.status} ${code}`);
    await cancelSimklPin(supabaseAdmin, userId);
    return { status: "error" as const, message: "Simkl authorization failed. Get a new code." };
  }
  await saveToken(supabaseAdmin, userId, tokens);
  try {
    await cancelSimklPin(supabaseAdmin, userId);
  } catch (error) {
    console.error("[simkl] Connected account saved, but PIN cleanup failed", error);
  }
  return { status: "connected" as const };
}

export async function disconnectSimkl(
  supabaseAdmin: (typeof import("@/integrations/supabase/client.server"))["supabaseAdmin"],
  userId: string,
): Promise<void> {
  const { error } = await supabaseAdmin.from("simkl_connections").delete().eq("user_id", userId);
  if (error) {
    console.error("[simkl] Connection deletion failed", error);
    throw schemaError(error, "Couldn't disconnect Simkl.");
  }
  try {
    await cancelSimklPin(supabaseAdmin, userId);
  } catch (error) {
    console.error("[simkl] Account disconnected, but PIN cleanup failed", error);
  }
}

export async function updateSimklPreferences(
  supabaseAdmin: (typeof import("@/integrations/supabase/client.server"))["supabaseAdmin"],
  userId: string,
  preferences: {
    scrobble_plays?: boolean;
    import_watch_history?: boolean;
    sync_watchlist?: boolean;
  },
) {
  const connection = await getConnection(supabaseAdmin, userId);
  if (!connection) throw new Error("Connect your Simkl account first.");
  const enablingLibrarySync =
    (preferences.import_watch_history === true && !connection.import_watch_history) ||
    (preferences.sync_watchlist === true && !connection.sync_watchlist);
  const { error } = await supabaseAdmin
    .from("simkl_connections")
    .update({
      ...preferences,
      ...(enablingLibrarySync ? { last_activities: null, sync_cache: null } : {}),
      updated_at: new Date().toISOString(),
    })
    .eq("user_id", userId);
  if (error) {
    console.error("[simkl] Preference update failed", error);
    throw schemaError(error, "Couldn't save Simkl settings.");
  }
  return { ok: true };
}

/** Exchanges the stored refresh token; returns null when the user must reconnect. */
async function refreshSimklToken(
  supabaseAdmin: (typeof import("@/integrations/supabase/client.server"))["supabaseAdmin"],
  userId: string,
  connection: SimklConnection,
): Promise<string | null> {
  if (!connection.refresh_token_encrypted) return null;
  const refreshToken = await decryptIntegrationToken(
    connection.refresh_token_encrypted,
    SIMKL_ENCRYPTION_KEY,
  );
  const result = await requestSimklToken({
    grant_type: "refresh_token",
    refresh_token: refreshToken,
  });
  const tokens = result.response.ok ? readTokens(result.data) : null;
  if (!tokens) {
    console.error(
      `[simkl] Token refresh failed (${result.response.status} ${oauthError(result.data)})`,
    );
    return null;
  }
  await saveToken(supabaseAdmin, userId, { ...tokens, refreshToken: tokens.refreshToken ?? refreshToken });
  return tokens.accessToken;
}

async function authenticatedRequest(
  supabaseAdmin: (typeof import("@/integrations/supabase/client.server"))["supabaseAdmin"],
  userId: string,
  path: string,
  options: { method?: string; body?: unknown } = {},
): Promise<unknown> {
  const connection = await getConnection(supabaseAdmin, userId);
  if (!connection) throw new Error("Connect your Simkl account first.");
  if (connection.needs_reconnect) throw new Error("Simkl needs to be reconnected.");
  const expiresAt = connection.access_token_expires_at
    ? new Date(connection.access_token_expires_at).getTime()
    : null;
  let token =
    expiresAt !== null && expiresAt - SIMKL_REFRESH_MARGIN_MS <= Date.now()
      ? await refreshSimklToken(supabaseAdmin, userId, connection)
      : await decryptIntegrationToken(connection.access_token_encrypted, SIMKL_ENCRYPTION_KEY);
  let result = await requestSimkl(path, {
    ...options,
    accessToken: token ?? undefined,
    allowError: true,
  });
  if (result.response.status === 401 && token && connection.refresh_token_encrypted) {
    token = await refreshSimklToken(supabaseAdmin, userId, connection);
    if (token) {
      result = await requestSimkl(path, { ...options, accessToken: token, allowError: true });
    }
  }
  if (!token || result.response.status === 401) {
    await markReconnectNeeded(supabaseAdmin, userId);
    throw new Error("Simkl needs to be reconnected. Connect again using a new PIN.");
  }
  if (!result.response.ok) {
    const retryAfter = retryAfterSeconds(result.response.headers.get("Retry-After"));
    const responseMessage =
      result.data &&
      typeof result.data === "object" &&
      "message" in result.data &&
      typeof result.data.message === "string"
        ? result.data.message
        : "";
    const rateLimited = result.response.status === 400 && /rate.?limit/i.test(responseMessage);
    throw new SimklHttpError(
      `Simkl request failed with status ${result.response.status}.`,
      result.response.status,
      retryAfter ?? (rateLimited ? 20 : null),
    );
  }
  return result.data;
}

function activitiesChanged(oldValue: unknown, newValue: unknown, key: string): boolean {
  const oldRecord =
    oldValue && typeof oldValue === "object" ? (oldValue as Record<string, unknown>) : {};
  const newRecord =
    newValue && typeof newValue === "object" ? (newValue as Record<string, unknown>) : {};
  return JSON.stringify(oldRecord[key]) !== JSON.stringify(newRecord[key]);
}

function activityTimestamp(value: unknown): string {
  if (!value || typeof value !== "object" || Array.isArray(value)) return "";
  const timestamp = (value as Record<string, unknown>).all;
  return typeof timestamp === "string" ? timestamp : "";
}

function hasPlaybackChanges(previous: unknown, current: unknown): boolean {
  return ["movies", "tv_shows", "anime"].some((key) => {
    const previousGroup =
      previous && typeof previous === "object"
        ? (previous as Record<string, unknown>)[key]
        : undefined;
    const currentGroup =
      current && typeof current === "object"
        ? (current as Record<string, unknown>)[key]
        : undefined;
    return activitiesChanged(previousGroup, currentGroup, "playback");
  });
}

function isJson(value: unknown): value is Json {
  if (
    value === null ||
    typeof value === "string" ||
    typeof value === "number" ||
    typeof value === "boolean"
  ) {
    return true;
  }
  if (Array.isArray(value)) return value.every(isJson);
  if (!value || typeof value !== "object") return false;
  return Object.values(value).every((entry) => entry === undefined || isJson(entry));
}

function asArray(value: unknown): Json[] {
  return Array.isArray(value) ? value.filter(isJson) : [];
}

function typeEntries(value: unknown, type: "movies" | "shows" | "anime"): Json[] {
  if (Array.isArray(value)) return asArray(value);
  if (!value || typeof value !== "object") return [];
  const record = value as Record<string, unknown>;
  return asArray(record[type] ?? (type === "shows" ? record.tv_shows : undefined));
}

function playbackEntries(value: unknown): Json[] {
  if (Array.isArray(value)) return asArray(value);
  if (!value || typeof value !== "object") return [];
  const record = value as Record<string, unknown>;
  return [
    ...asArray(record.movies),
    ...asArray(record.shows ?? record.tv_shows),
    ...asArray(record.anime),
  ];
}

function mergeItems(oldItems: Json[], newItems: Json[]): Json[] {
  const merged = new Map<string, Json>();
  const itemKey = (entry: unknown, index: number) => {
    if (!entry || typeof entry !== "object") return `index:${index}`;
    const record = entry as Record<string, unknown>;
    const media = record.movie ?? record.show ?? record.anime ?? entry;
    if (!media || typeof media !== "object") return `index:${index}`;
    const ids = (media as Record<string, unknown>).ids;
    const simklId =
      ids && typeof ids === "object" ? (ids as Record<string, unknown>).simkl : undefined;
    return simklId === undefined ? `index:${index}` : String(simklId);
  };
  oldItems.forEach((item, index) => merged.set(itemKey(item, index), item));
  newItems.forEach((item, index) => merged.set(itemKey(item, index), item));
  return Array.from(merged.values());
}

function emptySyncPayload(): SimklSyncPayload {
  return { movies: [], shows: [], anime: [], playback: [] };
}

function savedPayload(connection: SimklConnection): SimklSyncPayload {
  const cache = connection.sync_cache;
  if (!cache || typeof cache !== "object" || Array.isArray(cache)) return emptySyncPayload();
  const record = cache as Record<string, unknown>;
  return {
    movies: asArray(record.movies),
    shows: asArray(record.shows),
    anime: asArray(record.anime),
    playback: asArray(record.playback),
  };
}

export async function syncSimkl(
  supabaseAdmin: (typeof import("@/integrations/supabase/client.server"))["supabaseAdmin"],
  userId: string,
) {
  const connection = await getConnection(supabaseAdmin, userId);
  if (!connection) throw new Error("Connect your Simkl account first.");
  if (connection.needs_reconnect) throw new Error("Simkl needs to be reconnected.");

  const activities = (await authenticatedRequest(
    supabaseAdmin,
    userId,
    "/sync/activities",
  )) as SimklActivities;
  const previousActivities = connection.last_activities;
  const previous = savedPayload(connection);
  if (previousActivities && JSON.stringify(previousActivities) === JSON.stringify(activities)) {
    return { changed: false, data: previous };
  }

  const initialSync = !previousActivities;
  const libraryChanged =
    initialSync ||
    ["movies", "tv_shows", "anime"].some(
      (key) =>
        activitiesChanged(previousActivities, activities, key) ||
        activitiesChanged(
          previousActivities && typeof previousActivities === "object"
            ? (previousActivities as Record<string, unknown>)[key]
            : undefined,
          activities[key],
          "all",
        ),
    );
  const playbackChanged = initialSync || hasPlaybackChanges(previousActivities, activities);

  let next = { ...previous };
  if (libraryChanged && (connection.import_watch_history || connection.sync_watchlist)) {
    if (initialSync) {
      const options = "?extended=full&include_all_episodes=original&episode_watched_at=yes";
      const shows = await authenticatedRequest(
        supabaseAdmin,
        userId,
        `/sync/all-items/shows${options}`,
      );
      const movies = await authenticatedRequest(
        supabaseAdmin,
        userId,
        `/sync/all-items/movies${options}`,
      );
      const anime = await authenticatedRequest(
        supabaseAdmin,
        userId,
        `/sync/all-items/anime${options}`,
      );
      next = {
        ...next,
        shows: typeEntries(shows, "shows"),
        movies: typeEntries(movies, "movies"),
        anime: typeEntries(anime, "anime"),
      };
    } else {
      const previousAllActivity = activityTimestamp(previousActivities);
      const delta = await authenticatedRequest(
        supabaseAdmin,
        userId,
        `/sync/all-items?date_from=${encodeURIComponent(previousAllActivity)}&extended=full&include_all_episodes=original&episode_watched_at=yes`,
      );
      next = {
        ...next,
        movies: mergeItems(next.movies, typeEntries(delta, "movies")),
        shows: mergeItems(next.shows, typeEntries(delta, "shows")),
        anime: mergeItems(next.anime, typeEntries(delta, "anime")),
      };
    }
  }

  if (playbackChanged) {
    const previousAllActivity = activityTimestamp(previousActivities);
    const playback = await authenticatedRequest(
      supabaseAdmin,
      userId,
      initialSync
        ? "/sync/playback"
        : `/sync/playback?date_from=${encodeURIComponent(previousAllActivity)}`,
    );
    next = { ...next, playback: playbackEntries(playback) };
  }

  const { error: saveError } = await supabaseAdmin
    .from("simkl_connections")
    .update({
      last_activities: activities as Json,
      sync_cache: next,
      updated_at: new Date().toISOString(),
    })
    .eq("user_id", userId);
  if (saveError) {
    console.error("[simkl] Sync cache save failed", saveError);
    throw schemaError(saveError, "Simkl synced, but couldn't save the sync cache.");
  }
  return { changed: true, data: next };
}

export async function scrobbleSimkl(
  supabaseAdmin: (typeof import("@/integrations/supabase/client.server"))["supabaseAdmin"],
  userId: string,
  input: {
    action: "start" | "pause" | "stop";
    mediaType: "movie" | "tv" | "anime";
    mediaId: number;
    imdbId?: string;
    tmdbId?: number;
    malId?: number;
    title: string;
    year?: number;
    season?: number;
    episode?: number;
    progress: number;
  },
): Promise<{ sent: boolean }> {
  const connection = await getConnection(supabaseAdmin, userId);
  if (!connection || connection.needs_reconnect || !connection.scrobble_plays) {
    return { sent: false };
  }

  const ids = {
    ...(input.imdbId ? { imdb: input.imdbId } : {}),
    ...(input.tmdbId ? { tmdb: input.tmdbId } : {}),
    ...(input.malId ? { mal: input.malId } : {}),
  };
  const media = {
    title: input.title,
    ...(input.year ? { year: input.year } : {}),
    ids,
  };
  const item =
    input.mediaType === "movie"
      ? { movie: media }
      : input.mediaType === "anime"
        ? {
            anime: media,
            episode: { season: input.season ?? 1, number: input.episode ?? 1 },
          }
        : {
            show: media,
            episode: { season: input.season ?? 1, number: input.episode ?? 1 },
          };
  try {
    await authenticatedRequest(supabaseAdmin, userId, `/scrobble/${input.action}`, {
      method: "POST",
      body: { ...item, progress: Number(input.progress.toFixed(2)) },
    });
  } catch (error) {
    if (error instanceof SimklHttpError && error.status === 401) {
      await markReconnectNeeded(supabaseAdmin, userId);
      throw new Error("Simkl needs to be reconnected. Connect again using a new PIN.");
    }
    throw error;
  }
  return { sent: true };
}
