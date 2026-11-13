// Profile "database". Per-user namespaced localStorage cache + Lovable Cloud
// (Postgres) mirror for signed-in users. Guests are local-only.
//
// Sync API preserved for existing consumers — reads return from the local cache
// (hydrated from the cloud on sign-in), and writes mirror to Postgres in the
// background. PIN hashes never reach the browser: they live in columns the
// client cannot select, and are set/verified through security-definer functions.
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { hasPendingCloudMutation, registerCloudRefresher, setCloudSyncUser } from "./cloudSync";
import { setProfilePinFn, verifyProfilePin } from "./pin.functions";
import { friendlyError, isPermissionDenied } from "./errors";
import { isQuotaError, setItemSafe } from "./safeStorage";
import { thumbsAvatarUrl } from "@/lib/profileAvatarOptions";

export interface Profile {
  id: string;
  name: string;
  avatar: string;
  /** True when this profile is PIN-locked. The hash+salt live in columns the
   *  browser can never read. */
  hasPin?: boolean;
  kids?: boolean;
  createdAt: number;
  updatedAt: number;
}

interface DB {
  schemaVersion: 2;
  profiles: Profile[];
}

// ── Auth-scoped namespacing ────────────────────────────────────────────────
type AuthMode = { kind: "none" } | { kind: "guest" } | { kind: "user"; uid: string };

let currentAuth: AuthMode = { kind: "none" };
let hydrating = false;
let profilePickedInRuntime = false;

export function isHydrating() {
  return hydrating;
}
/**
 * Whether the user already has a profile to watch with. True once a profile
 * has been picked in this runtime, OR when one is still persisted as the
 * active id from an earlier visit. The persisted case is what keeps a refresh
 * (or a shared link opened in a new tab) from bouncing a signed-in user back
 * to "Choose a Profile" every single time.
 */
export function hasPickedProfileInRuntime() {
  return profilePickedInRuntime || getActiveId() !== null;
}
export function markProfilePickedInRuntime() {
  profilePickedInRuntime = true;
}

const nsPrefix = (): string | null => {
  if (currentAuth.kind === "user") return `pf_u_${currentAuth.uid}`;
  if (currentAuth.kind === "guest") return "pf_guest";
  return null;
};
const dbKey = () => {
  const p = nsPrefix();
  return p ? `${p}_db` : null;
};
const activeKey = () => {
  const p = nsPrefix();
  return p ? `${p}_active` : null;
};

// Called by AuthProvider whenever auth state changes.
export function setStorageAuth(mode: AuthMode) {
  if (
    currentAuth.kind !== mode.kind ||
    (currentAuth.kind === "user" && mode.kind === "user" && currentAuth.uid !== mode.uid)
  ) {
    profilePickedInRuntime = false;
  }
  currentAuth = mode;
  // One shared realtime socket for this user; stores register refreshers.
  setCloudSyncUser(mode.kind === "user" ? mode.uid : null);
  // Defer event dispatches so React components have time to mount before
  // hooks like useProfiles/useActiveProfile try to setState in response.
  if (typeof window !== "undefined") {
    queueMicrotask(() => {
      window.dispatchEvent(new CustomEvent("pf-db"));
      window.dispatchEvent(new CustomEvent("pf-active-profile"));
      window.dispatchEvent(new CustomEvent("pf-storage"));
    });
  }
  // For signed-in users, pull fresh state from the cloud.
  if (mode.kind === "user") {
    hydrating = true;
    if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent("pf-hydrate-start"));
    void hydrateFromCloud(mode.uid).finally(() => {
      hydrating = false;
      if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent("pf-hydrate-done"));
    });
  } else {
    hydrating = false;
  }
}

// Fully clear cached data for the current namespace (used on sign-out).
export function clearStorageForCurrent() {
  if (typeof window === "undefined") return;
  const p = nsPrefix();
  if (!p) return;
  const remove: string[] = [];
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k && k.startsWith(p)) remove.push(k);
  }
  remove.forEach((k) => localStorage.removeItem(k));
  window.dispatchEvent(new CustomEvent("pf-db"));
  window.dispatchEvent(new CustomEvent("pf-storage"));
  window.dispatchEvent(new CustomEvent("pf-active-profile"));
}

// ── Local read/write helpers ───────────────────────────────────────────────
const empty = (): DB => ({ schemaVersion: 2, profiles: [] });

const readDb = (): DB => {
  const k = dbKey();
  if (!k || typeof window === "undefined") return empty();
  try {
    const raw = localStorage.getItem(k);
    if (!raw) return empty();
    const j = JSON.parse(raw);
    if (!j.profiles) return empty();
    return j as DB;
  } catch {
    return empty();
  }
};
const writeDb = (db: DB) => {
  const k = dbKey();
  if (!k || typeof window === "undefined") return;
  setItemSafe(k, JSON.stringify(db));
  window.dispatchEvent(new CustomEvent("pf-db"));
};

export const MAX_PROFILES = 5;

const uid = () => Math.random().toString(36).slice(2, 10);

/** Verify a PIN. Verification happens entirely in the database so the stored
 *  hash and salt never leave the server. */
export async function verifyPin(pin: string, profile: Profile): Promise<boolean> {
  if (!profile.hasPin) return true;
  const trimmed = String(pin || "").trim();
  if (!/^\d{4,12}$/.test(trimmed)) return false;
  if (!isUser()) return true;
  const res = await verifyProfilePin({ data: { profileId: profile.id, pin: trimmed } });
  return res?.ok === true;
}

export const profileHasPin = (p: Profile) => !!p.hasPin;

// ── Guest restrictions ─────────────────────────────────────────────────────
export const isGuestMode = () => currentAuth.kind === "guest";
export class GuestRestrictedError extends Error {
  constructor(msg = "Guest mode: sign in to unlock this feature.") {
    super(msg);
    this.name = "GuestRestrictedError";
  }
}

// Ensure guest has exactly one auto-created "Guest" profile and it's active.
export function ensureGuestProfile() {
  if (currentAuth.kind !== "guest" || typeof window === "undefined") return;
  const db = readDb();
  if (db.profiles.length === 0) {
    const now = Date.now();
    // New guests get a thumbs avatar (icon/emoji avatars are legacy-only);
    // guests that already exist keep whatever they had.
    const row: Profile = {
      id: "guest",
      name: "Guest",
      avatar: `img:${thumbsAvatarUrl("Nova")}`,
      createdAt: now,
      updatedAt: now,
    };
    db.profiles = [row];
    writeDb(db);
  }
  if (!getActiveId()) setActiveId(readDb().profiles[0]?.id || "guest");
}

// ── Cloud mirror (signed-in users only) ────────────────────────────────────
const isUser = (): string | null => (currentAuth.kind === "user" ? currentAuth.uid : null);

export const getCurrentUserId = (): string | null => isUser();

type ProfileRow = {
  id: string;
  name: string;
  avatar: string | null;
  kids: boolean | null;
  has_pin: boolean | null;
  created_at_ms: number | null;
  updated_at_ms: number | null;
};

const rowToProfile = (r: ProfileRow): Profile => ({
  id: r.id,
  name: r.name,
  avatar: r.avatar ?? "",
  kids: r.kids ?? false,
  hasPin: r.has_pin ?? false,
  createdAt: Number(r.created_at_ms ?? 0),
  updatedAt: Number(r.updated_at_ms ?? 0),
});

const profileToRow = (userId: string, p: Profile) => ({
  user_id: userId,
  id: p.id,
  name: p.name,
  avatar: p.avatar ?? "",
  kids: !!p.kids,
  has_pin: !!p.hasPin,
  created_at_ms: p.createdAt,
  updated_at_ms: p.updatedAt,
});

async function hydrateFromCloud(u: string, attempt = 0): Promise<void> {
  try {
    const { data: rows, error } = await supabase
      .from("watch_profiles")
      .select("id, name, avatar, kids, has_pin, created_at_ms, updated_at_ms")
      .eq("user_id", u);
    if (error) throw error;

    const profiles = (rows ?? []).map((r) => rowToProfile(r as ProfileRow));
    const k = dbKey();
    if (!k) return;
    // Never let an empty/partial cloud read wipe local profiles — an offline
    // read returning 0 rows would otherwise bounce the user back to onboarding.
    const localProfiles = readDb().profiles;
    if (!profiles.length && localProfiles.length) return;
    setItemSafe(k, JSON.stringify({ schemaVersion: 2, profiles } as DB));
    const active = getActiveId();
    if (profiles.length && (!active || !profiles.some((p) => p.id === active))) {
      setActiveId(profiles[0].id);
    }
    if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent("pf-db"));

    // Hydrate per-profile title states.
    const { data: titleRows } = await supabase
      .from("title_states")
      .select("profile_id, doc_id, data")
      .eq("user_id", u);
    const titlesByProfile = new Map<string, Record<string, unknown>>();
    (titleRows ?? []).forEach((r) => {
      const m = titlesByProfile.get(r.profile_id) ?? {};
      m[r.doc_id] = r.data;
      titlesByProfile.set(r.profile_id, m);
    });

    // Hydrate per-profile lists (My List / Continue / History / Liked / progress).
    const { data: listRows } = await supabase
      .from("list_items")
      .select("profile_id, list, doc_id, data")
      .eq("user_id", u);
    const listsByProfile = new Map<string, Record<string, unknown[]>>();
    const progressByProfile = new Map<
      string,
      { rows: Record<string, unknown>; done: Record<string, boolean> }
    >();
    (listRows ?? []).forEach((r) => {
      const row = (r.data ?? {}) as Record<string, unknown>;
      if (r.list === "progress") {
        const bucket = progressByProfile.get(r.profile_id) ?? { rows: {}, done: {} };
        const type = row.type as string | undefined;
        const id = Number(row.id);
        if (type && id) {
          const key = `${type}:${id}:${Number(row.season || 0)}:${Number(row.episode || 0)}`;
          bucket.rows[key] = {
            position: Number(row.position || 0),
            duration: Number(row.duration || 0),
            updatedAt: Number(row.updatedAt || 0),
          };
          if (row.completed) bucket.done[key] = true;
        }
        progressByProfile.set(r.profile_id, bucket);
        return;
      }
      const m = listsByProfile.get(r.profile_id) ?? {};
      (m[r.list] ??= []).push(row);
      listsByProfile.set(r.profile_id, m);
    });

    profiles.forEach((p) => {
      const lists = listsByProfile.get(p.id) ?? {};
      for (const name of ["list", "continue", "history", "liked"] as const) {
        if (hasPendingCloudMutation(p.id, name)) continue;
        const items = lists[name] ?? [];
        setItemSafe(`pf_u_${u}_p_${p.id}_${name}`, JSON.stringify(items));
      }
      setItemSafe(`pf_u_${u}_p_${p.id}_titles`, JSON.stringify(titlesByProfile.get(p.id) ?? {}));
      // A successful cloud snapshot is authoritative, including missing rows
      // (deleted progress) and explicit completed:false values. Only defer it
      // while this browser still has an in-flight optimistic progress write.
      const prog = progressByProfile.get(p.id) ?? { rows: {}, done: {} };
      const progKey = `pf_u_${u}_p_${p.id}_progress`;
      const doneKey = `pf_u_${u}_p_${p.id}_progress_done`;
      if (!hasPendingCloudMutation(p.id, "progress")) {
        // A full quota used to throw straight out of this loop and abort
        // hydration for every remaining profile, leaving the account half
        // synced. The safe writer sheds disposable caches instead.
        setItemSafe(progKey, JSON.stringify(prog.rows));
        setItemSafe(doneKey, JSON.stringify(prog.done));
      }
    });

    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("pf-storage"));
      window.dispatchEvent(new CustomEvent("pf-hydrate", { detail: { ok: true } }));
    }
  } catch (e) {
    // Don't retry or notify on auth errors (401/403/JWT expired) — the user
    // likely signed out or their session expired. Silently return so the
    // console isn't spammed and no misleading toast is shown.
    if (isPermissionDenied(e)) {
      console.warn("[profileDb] hydrate skipped (auth error)");
      return;
    }
    // Storage exhaustion isn't transient — re-running the whole cloud read
    // three times only spams the console and the network for the same result.
    if (isQuotaError(e)) {
      console.warn("[profileDb] hydrate incomplete (storage full)");
      if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("pf-hydrate", { detail: { ok: false, error: e } }));
      }
      return;
    }
    // Retry with backoff — reads can lag right after signup writes.
    if (attempt < 2) {
      const delay = [400, 900][attempt];
      await new Promise((r) => setTimeout(r, delay));
      if (currentAuth.kind !== "user" || currentAuth.uid !== u) return;
      return hydrateFromCloud(u, attempt + 1);
    }
    console.warn("[profileDb] hydrate failed", e);
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("pf-hydrate", { detail: { ok: false, error: e } }));
    }
  }
}

/** Persist a profile row.
 *  The `authenticated` role only holds UPDATE privileges on
 *  (name, avatar, kids, updated_at_ms) — PIN columns are deliberately
 *  server-only. A PostgREST `upsert` compiles to INSERT ... ON CONFLICT DO
 *  UPDATE over *every* supplied column, so it fails with 42501 for existing
 *  rows. Update the writable columns first and only INSERT when no row matched.
 */
async function saveProfileRow(u: string, p: Profile) {
  const { data, error } = await supabase
    .from("watch_profiles")
    .update({
      name: p.name,
      avatar: p.avatar ?? "",
      kids: !!p.kids,
      updated_at_ms: p.updatedAt,
    })
    .eq("user_id", u)
    .eq("id", p.id)
    .select("id");
  if (error) return error;
  if (data && data.length) return null;
  const { error: insertError } = await supabase.from("watch_profiles").insert(profileToRow(u, p));
  if (insertError?.code === "23505") {
    const { data: racedRow, error: updateError } = await supabase
      .from("watch_profiles")
      .update({
        name: p.name,
        avatar: p.avatar ?? "",
        kids: !!p.kids,
        updated_at_ms: p.updatedAt,
      })
      .eq("user_id", u)
      .eq("id", p.id)
      .select("id");
    if (updateError) return updateError;
    if (racedRow?.length) return null;
  }
  return insertError ?? null;
}

function pushProfile(p: Profile) {
  const u = isUser();
  if (!u) return;
  void saveProfileRow(u, p).then((error) => {
    if (!error) return;
    if (isPermissionDenied(error)) {
      console.warn("[profileDb] Profile cloud sync skipped", error);
      return;
    }
    toast.error(friendlyError(error, "Couldn't save profile to the cloud."));
  });
}

async function deleteProfileCloud(id: string) {
  const u = isUser();
  if (!u) return;
  try {
    await supabase.from("list_items").delete().eq("user_id", u).eq("profile_id", id);
    await supabase.from("title_states").delete().eq("user_id", u).eq("profile_id", id);
    const { error } = await supabase.from("watch_profiles").delete().eq("user_id", u).eq("id", id);
    if (error) throw error;
  } catch (e) {
    if (isPermissionDenied(e)) {
      console.warn("[profileDb] Profile cloud delete skipped", e);
      return;
    }
    toast.error(friendlyError(e, "Couldn't delete profile in the cloud."));
  }
}

// ── Public SQL-ish API ─────────────────────────────────────────────────────
export const profileDb = {
  all: (): Profile[] =>
    readDb()
      .profiles.slice()
      .sort((a, b) => a.createdAt - b.createdAt),
  find: (id: string): Profile | undefined => readDb().profiles.find((p) => p.id === id),

  insert: (p: Omit<Profile, "id" | "createdAt" | "updatedAt">): Profile => {
    if (isGuestMode()) throw new GuestRestrictedError("Sign in to create more profiles.");
    const db = readDb();
    if (db.profiles.length >= MAX_PROFILES) {
      throw new Error(`You can have up to ${MAX_PROFILES} profiles per account.`);
    }
    const now = Date.now();
    const row: Profile = { id: uid(), createdAt: now, updatedAt: now, ...p };
    db.profiles.push(row);
    writeDb(db);
    pushProfile(row);
    return row;
  },

  update: (id: string, patch: Partial<Profile>): Profile | null => {
    if (isGuestMode()) throw new GuestRestrictedError("Sign in to edit profiles.");
    const db = readDb();
    const i = db.profiles.findIndex((p) => p.id === id);
    if (i < 0) return null;
    db.profiles[i] = { ...db.profiles[i], ...patch, id, updatedAt: Date.now() };
    writeDb(db);
    pushProfile(db.profiles[i]);
    return db.profiles[i];
  },

  remove: (id: string) => {
    if (isGuestMode()) throw new GuestRestrictedError("Sign in to remove profiles.");
    const db = readDb();
    db.profiles = db.profiles.filter((p) => p.id !== id);
    writeDb(db);
    const p = nsPrefix();
    if (p && typeof window !== "undefined") {
      for (const name of ["list", "continue", "history", "liked", "progress", "titles"]) {
        localStorage.removeItem(`${p}_p_${id}_${name}`);
      }
    }
    if (getActiveId() === id) setActiveId(db.profiles[0]?.id || null);
    void deleteProfileCloud(id);
  },

  // Manually retry cloud hydration (used by the "Retry" button after an error).
  retryHydrate: async (): Promise<void> => {
    if (currentAuth.kind !== "user") return;
    await hydrateFromCloud(currentAuth.uid);
  },

  dump: (): DB => readDb(),

  /** Idempotent local upsert — writes the given profile to the cache without
   *  triggering a cloud mirror. Callers that need a specific write path (e.g.
   *  onboarding, which awaits its own upsert) use this. */
  upsertLocal: (p: Profile): Profile => {
    const db = readDb();
    const i = db.profiles.findIndex((x) => x.id === p.id);
    if (i < 0) db.profiles.push(p);
    else db.profiles[i] = { ...db.profiles[i], ...p };
    writeDb(db);
    return p;
  },

  /** Upsert a profile row into the cloud and await the result. */
  pushCloud: async (p: Profile): Promise<void> => {
    const u = isUser();
    if (!u) return;
    const error = await saveProfileRow(u, p);
    if (error) throw error;
  },
};

/** Set (or clear) a profile PIN. Hashing and storage happen in the database,
 *  so the browser never handles the hash or salt. */
export async function setProfilePin(
  profileId: string,
  newPin: string | null,
  currentPin?: string,
): Promise<void> {
  if (isGuestMode()) throw new GuestRestrictedError("Sign in to change a profile PIN.");
  const u = isUser();
  if (!u) throw new Error("You must be signed in.");
  if (newPin && !/^\d{4,12}$/.test(newPin)) throw new Error("PIN must be 4–12 digits.");
  // The database updates an existing row, so make sure this profile exists in
  // the cloud first — locally-created profiles would otherwise fail here.
  const local = readDb().profiles.find((p) => p.id === profileId);
  if (local) {
    const saveError = await saveProfileRow(u, local);
    if (saveError && !isPermissionDenied(saveError)) throw saveError;
  }
  await setProfilePinFn({ data: { profileId, pin: newPin ?? "", currentPin } });
  profileDb.update(profileId, { hasPin: !!newPin });
}

export const getActiveId = (): string | null => {
  const k = activeKey();
  if (!k || typeof window === "undefined") return null;
  return localStorage.getItem(k);
};
export const setActiveId = (id: string | null) => {
  const k = activeKey();
  if (!k || typeof window === "undefined") return;
  if (id) setItemSafe(k, id);
  else localStorage.removeItem(k);
  window.dispatchEvent(new CustomEvent("pf-active-profile"));
  window.dispatchEvent(new CustomEvent("pf-storage"));
};

export const activeProfile = (): Profile | null => {
  const id = getActiveId();
  return id ? profileDb.find(id) || null : null;
};

export function useProfiles() {
  const [list, setList] = useState<Profile[]>(profileDb.all());
  useEffect(() => {
    const h = () => setList(profileDb.all());
    window.addEventListener("pf-db", h);
    return () => window.removeEventListener("pf-db", h);
  }, []);
  return list;
}

export function useActiveProfile() {
  const [p, setP] = useState<Profile | null>(activeProfile());
  useEffect(() => {
    const h = () => setP(activeProfile());
    window.addEventListener("pf-active-profile", h);
    window.addEventListener("pf-db", h);
    return () => {
      window.removeEventListener("pf-active-profile", h);
      window.removeEventListener("pf-db", h);
    };
  }, []);
  return p;
}

// Keep the local mirror fresh when another device changes cloud data.
// We set the hydrating flag and fire the events so that ProfileGate knows
// not to redirect while fresh data is being pulled from the cloud.
registerCloudRefresher(async () => {
  if (currentAuth.kind !== "user") return;
  hydrating = true;
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent("pf-hydrate-start"));
  await hydrateFromCloud(currentAuth.uid);
  hydrating = false;
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent("pf-hydrate-done"));
});
