// Per-profile local storage (watchlist, continue watching, history, liked,
// progress) with a Lovable Cloud (Postgres) mirror for signed-in users. Guests
// never touch the cloud. Keys are namespaced by auth (`pf_u_<uid>` or
// `pf_guest`) and then by active profile id, so accounts never share data.
import type { MediaItem, MediaType } from "./api";
import { getActiveId } from "./profileDb";
import { useState, useEffect } from "react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { friendlyError, isPermissionDenied } from "./errors";
import { setItemSafe } from "./safeStorage";
import {
  beginCloudMutation,
  broadcastLocalChange,
  hasPendingCloudMutation,
  registerCloudRefresher,
} from "./cloudSync";

// ── Auth namespace (mirrored from profileDb) ────────────────────────────────
type AuthMode = { kind: "none" } | { kind: "guest" } | { kind: "user"; uid: string };

let currentAuth: AuthMode = { kind: "none" };
export function setStorageAuthState(m: AuthMode) {
  currentAuth = m;
}

const uidOrNull = () => (currentAuth.kind === "user" ? currentAuth.uid : null);
const nsPrefix = () => {
  if (currentAuth.kind === "user") return `pf_u_${currentAuth.uid}`;
  if (currentAuth.kind === "guest") return "pf_guest";
  return null;
};

// STRICT per-profile scoping: every bucket lives under the active profile id.
// There is deliberately no account-level fallback bucket — one profile is one
// profile, and a brand-new profile starts empty. Without an active profile we
// return null so reads yield defaults and writes are dropped instead of
// landing in a shared bucket every profile would then read.
const key = (name: "list" | "continue" | "history" | "progress" | "liked") => {
  const p = nsPrefix();
  const pid = getActiveId();
  if (!p || !pid) return null;
  return `${p}_p_${pid}_${name}`;
};

const read = <T>(k: string | null, fb: T): T => {
  if (!k || typeof window === "undefined") return fb;
  try {
    const v = localStorage.getItem(k);
    return v ? (JSON.parse(v) as T) : fb;
  } catch {
    return fb;
  }
};
let _batchWrite = false;
const write = (k: string | null, v: unknown) => {
  if (!k || typeof window === "undefined") return;
  // Quota-safe: this runs every few seconds during playback (progress), and a
  // QuotaExceededError escaping here aborted the player's message handling.
  setItemSafe(k, JSON.stringify(v));
  if (!_batchWrite) window.dispatchEvent(new CustomEvent("pf-storage", { detail: k }));
};
const notifyProgressTitle = (type: MediaType, id: number) => {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("pf-progress-title", { detail: `${type}:${id}` }));
  }
};
/** Run a batch of storage writes without firing pf-storage on each one.
 *  A single event is dispatched at the end. */
export function batchWrite(fn: () => void) {
  _batchWrite = true;
  try {
    fn();
  } finally {
    _batchWrite = false;
    window.dispatchEvent(new CustomEvent("pf-storage", { detail: "batch" }));
  }
}

// ── Cloud mirror helpers ─────────────────────────────────────────────────
const showDocId = (t: MediaType, id: number) => `${t}_${id}`;
const progressDocId = (t: MediaType, id: number, s: number, e: number) => `${t}_${id}_${s}_${e}`;

// The cached auth state can lag behind reality (token refreshed in another tab,
// session expired). Cloud writes therefore confirm a live session first, so a
// save is never dropped by the database with nobody noticing.
let lastSessionToastAt = 0;
function warnSessionExpired() {
  const now = Date.now();
  if (now - lastSessionToastAt < 30_000) return;
  lastSessionToastAt = now;
  toast.error("Your session expired — sign in again to keep saving.");
}

async function liveUid(): Promise<string | null> {
  const cached = uidOrNull();
  if (!cached) return null;
  try {
    const { data } = await supabase.auth.getSession();
    let session = data.session;
    if (!session) {
      const refreshed = await supabase.auth.refreshSession();
      session = refreshed.data.session ?? null;
    }
    if (!session?.user?.id) {
      warnSessionExpired();
      return null;
    }
    return session.user.id;
  } catch {
    return cached;
  }
}

async function fsSet(
  list: "list" | "continue" | "history" | "liked" | "progress",
  docId: string,
  data: unknown,
) {
  const pid = getActiveId();
  if (!pid || !uidOrNull()) return;
  const finishMutation = beginCloudMutation(pid, list);
  try {
    const u = await liveUid();
    if (!u) return;
    const clean =
      data && typeof data === "object"
        ? Object.fromEntries(
            Object.entries(data as Record<string, unknown>).filter(([, v]) => v !== undefined),
          )
        : data;
    const { error } = await supabase
      .from("list_items")
      .upsert(
        { user_id: u, profile_id: pid, list, doc_id: docId, data: clean as never },
        { onConflict: "user_id,profile_id,list,doc_id" },
      );
    if (error) throw error;
    broadcastLocalChange(); // nudge this browser's other tabs immediately
  } catch (e) {
    if (isPermissionDenied(e)) {
      console.warn("[storage] Cloud sync rejected", e);
      warnSessionExpired();
      return;
    }
    toast.error(friendlyError(e, "Couldn't save to the cloud."));
  } finally {
    finishMutation();
  }
}
async function fsDelete(
  list: "list" | "continue" | "history" | "liked" | "progress",
  docId: string,
) {
  const pid = getActiveId();
  if (!pid || !uidOrNull()) return;
  const finishMutation = beginCloudMutation(pid, list);
  try {
    const u = await liveUid();
    if (!u) return;
    const { error } = await supabase
      .from("list_items")
      .delete()
      .eq("user_id", u)
      .eq("profile_id", pid)
      .eq("list", list)
      .eq("doc_id", docId);
    if (error) throw error;
    broadcastLocalChange();
  } catch (e) {
    if (isPermissionDenied(e)) {
      console.warn("[storage] Cloud delete rejected", e);
      warnSessionExpired();
      return;
    }
    toast.error(friendlyError(e, "Couldn't sync to the cloud."));
  } finally {
    finishMutation();
  }
}

async function fsClear(list: "list" | "continue" | "progress") {
  const pid = getActiveId();
  if (!pid || !uidOrNull()) return;
  const finishMutation = beginCloudMutation(pid, list);
  try {
    const u = await liveUid();
    if (!u) return;
    const { error } = await supabase
      .from("list_items")
      .delete()
      .eq("user_id", u)
      .eq("profile_id", pid)
      .eq("list", list);
    if (error) throw error;
    broadcastLocalChange();
  } catch (e) {
    if (isPermissionDenied(e)) {
      console.warn("[storage] Cloud clear rejected", e);
      warnSessionExpired();
      return;
    }
    toast.error(friendlyError(e, "Couldn't clear the cloud data."));
  } finally {
    finishMutation();
  }
}

// ── Types ────────────────────────────────────────────────────────────────
export interface ContinueItem extends MediaItem {
  season?: number;
  episode?: number;
  progress?: number;
  position?: number;
  duration?: number;
  updatedAt: number;
}

export interface ProgressRow {
  position: number;
  duration: number;
  updatedAt: number;
  provider?: string;
  completed?: boolean;
}
const progKey = (type: MediaType, id: number, season = 0, episode = 0) =>
  `${type}:${id}:${season}:${episode}`;

// Legacy top-level profile prefs (kept local per-namespace).
const legacyProfileKey = () => {
  const p = nsPrefix();
  return p ? `${p}_profile` : null;
};

const isGuest = () => currentAuth.kind === "guest";
const promptSignIn = (feature: "list" | "like") => {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent("pf-guest-blocked", { detail: { feature } }));
};

export const storage = {
  getList: (): MediaItem[] => read(key("list"), []),
  checkList: (id: number, type: MediaType) =>
    storage.getList().some((i) => i.id === id && i.type === type),
  toggleList: (item: MediaItem) => {
    if (isGuest()) {
      promptSignIn("list");
      return storage.checkList(item.id, item.type);
    }
    const list = storage.getList();
    const idx = list.findIndex((i) => i.id === item.id && i.type === item.type);
    const added = idx < 0;
    if (idx >= 0) list.splice(idx, 1);
    else list.unshift(item);
    write(key("list"), list);
    if (added) void fsSet("list", showDocId(item.type, item.id), { ...item, addedAt: Date.now() });
    else void fsDelete("list", showDocId(item.type, item.id));
    return added;
  },
  clearList: () => {
    write(key("list"), []);
    void fsClear("list");
  },

  getLiked: (): MediaItem[] => read(key("liked"), []),
  toggleLike: (item: MediaItem) => {
    if (isGuest()) {
      promptSignIn("like");
      return false;
    }
    const list = storage.getLiked();
    const idx = list.findIndex((i) => i.id === item.id && i.type === item.type);
    const added = idx < 0;
    if (idx >= 0) list.splice(idx, 1);
    else list.unshift(item);
    write(key("liked"), list);
    if (added) void fsSet("liked", showDocId(item.type, item.id), { ...item, likedAt: Date.now() });
    else void fsDelete("liked", showDocId(item.type, item.id));
    return added;
  },

  getContinue: (): ContinueItem[] => read(key("continue"), []),
  pushContinue: (item: Omit<ContinueItem, "updatedAt"> & { updatedAt?: number }) => {
    const list = storage.getContinue().filter((i) => !(i.id === item.id && i.type === item.type));
    const row: ContinueItem = { ...item, updatedAt: Date.now() };
    list.unshift(row);
    write(key("continue"), list.slice(0, 20));
    void fsSet("continue", showDocId(item.type, item.id), row);
  },
  removeContinue: (id: number, type: MediaType) => {
    write(
      key("continue"),
      storage.getContinue().filter((i) => !(i.id === id && i.type === type)),
    );
    void fsDelete("continue", showDocId(type, id));
  },
  clearPlaybackFor: (type: MediaType, id: number) => {
    storage.removeContinue(id, type);
    const progressKey = key("progress");
    const completedKey = progressKey ? `${progressKey}_done` : null;
    const progress = read<Record<string, ProgressRow>>(progressKey, {});
    const completed = read<Record<string, boolean>>(completedKey, {});
    const prefix = `${type}:${id}:`;
    const titleKeys = new Set([
      ...Object.keys(progress).filter((progressId) => progressId.startsWith(prefix)),
      ...Object.keys(completed).filter((progressId) => progressId.startsWith(prefix)),
    ]);

    for (const progressId of titleKeys) {
      delete progress[progressId];
      delete completed[progressId];
      void fsDelete("progress", progressId.replace(/:/g, "_"));
    }

    if (titleKeys.size > 0) {
      write(progressKey, progress);
      write(completedKey, completed);
      notifyProgressTitle(type, id);
    }
  },
  clearContinue: () => {
    const progress = storage.getAllProgress();
    const done = storage.getCompletedMap();
    const progressKeys = new Set([...Object.keys(progress), ...Object.keys(done)]);
    batchWrite(() => {
      write(key("continue"), []);
      write(key("progress"), {});
      const base = key("progress");
      write(base ? `${base}_done` : null, {});
    });
    void fsClear("continue");
    void fsClear("progress");
    for (const progressKey of progressKeys) {
      const [type, id] = progressKey.split(":");
      if ((type === "movie" || type === "tv" || type === "anime") && Number.isFinite(Number(id))) {
        notifyProgressTitle(type, Number(id));
      }
    }
  },

  getHistory: (): MediaItem[] => read(key("history"), []),
  pushHistory: (item: MediaItem) => {
    const list = storage.getHistory().filter((i) => !(i.id === item.id && i.type === item.type));
    list.unshift(item);
    write(key("history"), list.slice(0, 50));
    void fsSet("history", showDocId(item.type, item.id), { ...item, viewedAt: Date.now() });
  },

  getProgress: (type: MediaType, id: number, season = 0, episode = 0): ProgressRow | null => {
    const tbl = read<Record<string, ProgressRow>>(key("progress"), {});
    return tbl[progKey(type, id, season, episode)] || null;
  },
  getAllProgress: (): Record<string, ProgressRow> =>
    read<Record<string, ProgressRow>>(key("progress"), {}),
  setProgress: (
    type: MediaType,
    id: number,
    season: number,
    episode: number,
    position: number,
    duration: number,
    provider?: string,
  ) => {
    const tbl = read<Record<string, ProgressRow>>(key("progress"), {});
    const prev = tbl[progKey(type, id, season, episode)];
    const row: ProgressRow = {
      position,
      duration,
      updatedAt: Date.now(),
      ...(provider ? { provider } : prev?.provider ? { provider: prev.provider } : {}),
      ...(prev?.completed ? { completed: true } : {}),
    };
    tbl[progKey(type, id, season, episode)] = row;
    write(key("progress"), tbl);
    notifyProgressTitle(type, id);
    void fsSet("progress", progressDocId(type, id, season, episode), {
      type,
      id,
      season,
      episode,
      ...row,
    });
  },
  // Wipe every progress row for a title (all seasons/episodes). Used when
  // the user removes a title from Continue Watching so it doesn't self-heal
  // straight back into the row on the next render.
  clearProgressFor: (type: MediaType, id: number) => {
    const k = key("progress");
    const tbl = read<Record<string, ProgressRow>>(k, {});
    let changed = false;
    for (const pk of Object.keys(tbl)) {
      const [pType, idStr] = pk.split(":");
      if (pType === type && Number(idStr) === id) {
        delete tbl[pk];
        changed = true;
        void fsDelete("progress", pk.replace(/:/g, "_"));
      }
    }
    if (changed) {
      write(k, tbl);
      notifyProgressTitle(type, id);
    }
  },

  isCompleted: (type: MediaType, id: number, season = 0, episode = 0): boolean => {
    const k = key("progress");
    const tbl = read<Record<string, boolean>>(k ? `${k}_done` : null, {});
    return !!tbl[progKey(type, id, season, episode)];
  },
  /** Episode numbers marked watched for a title (optionally one season).
   *  One read instead of N `isCompleted()` lookups — used by cards to label
   *  "Continue to E4" without hammering localStorage per episode. */
  getCompletedEpisodes: (type: MediaType, id: number, season?: number): number[] => {
    const base = key("progress");
    const tbl = read<Record<string, boolean>>(base ? `${base}_done` : null, {});
    const out: number[] = [];
    for (const pk of Object.keys(tbl)) {
      const [pType, idStr, sStr, eStr] = pk.split(":");
      if (pType !== type || Number(idStr) !== id) continue;
      const s = Number(sStr) || 0;
      if (season !== undefined && s !== season) continue;
      const e = Number(eStr) || 0;
      if (e > 0) out.push(e);
    }
    return out;
  },
  /** The whole completion table in one read ("type:id:season:episode" -> true).
   *  Card shelves use this to build a per-title index once instead of calling
   *  isCompleted() for every card on every render. */
  getCompletedMap: (): Record<string, boolean> => {
    const base = key("progress");
    return read<Record<string, boolean>>(base ? `${base}_done` : null, {});
  },
  toggleCompleted: (type: MediaType, id: number, season = 0, episode = 0): boolean => {
    const base = key("progress");
    const k = base ? `${base}_done` : null;
    const tbl = read<Record<string, boolean>>(k, {});
    const pk = progKey(type, id, season, episode);
    const next = !tbl[pk];
    if (next) tbl[pk] = true;
    else delete tbl[pk];
    write(k, tbl);

    const progressKey = key("progress");
    const progress = read<Record<string, ProgressRow>>(progressKey, {});
    const previous = progress[pk];
    if (next || previous?.completed) {
      const updatedAt = Date.now();
      const progressRow: ProgressRow = {
        position: previous?.position ?? 0,
        duration: previous?.duration ?? 0,
        ...(previous?.provider ? { provider: previous.provider } : {}),
        updatedAt,
        completed: next,
      };
      progress[pk] = progressRow;
      write(progressKey, progress);
      if (currentAuth.kind === "user") {
        void fsSet("progress", progressDocId(type, id, season, episode), {
          type,
          id,
          season,
          episode,
          ...progressRow,
        });
      }
    }

    notifyProgressTitle(type, id);
    return next;
  },
  setCompletedAt: (
    type: MediaType,
    id: number,
    season: number,
    episode: number,
    watchedAt: number,
  ) => {
    const updatedAt = Number.isFinite(watchedAt) && watchedAt > 0 ? watchedAt : Date.now();
    const base = key("progress");
    const completedKey = base ? `${base}_done` : null;
    const completed = read<Record<string, boolean>>(completedKey, {});
    const progressKey = key("progress");
    const progress = read<Record<string, ProgressRow>>(progressKey, {});
    const pk = progKey(type, id, season, episode);
    if (completed[pk] && (progress[pk]?.updatedAt ?? 0) >= updatedAt) return;
    completed[pk] = true;
    write(completedKey, completed);
    const previous = progress[pk];
    const progressRow: ProgressRow = {
      position: previous?.position ?? 0,
      duration: previous?.duration ?? 0,
      ...(previous?.provider ? { provider: previous.provider } : {}),
      updatedAt,
      completed: true,
    };
    progress[pk] = progressRow;
    write(progressKey, progress);
    if (currentAuth.kind === "user") {
      void fsSet("progress", progressDocId(type, id, season, episode), {
        type,
        id,
        season,
        episode,
        ...progressRow,
      });
    }
    notifyProgressTitle(type, id);
  },
  resetCompleted: (type: MediaType, id: number, season = 0, episode = 0) => {
    const base = key("progress");
    const k = base ? `${base}_done` : null;
    const tbl = read<Record<string, boolean>>(k, {});
    const pk = progKey(type, id, season, episode);
    if (!tbl[pk]) return;
    delete tbl[pk];
    write(k, tbl);
    notifyProgressTitle(type, id);

    if (currentAuth.kind === "user") {
      void fsSet("progress", progressDocId(type, id, season, episode), {
        type,
        id,
        season,
        episode,
        completed: false,
        updatedAt: Date.now(),
      });
    }
  },

  getProfile: () => read(legacyProfileKey(), { name: "You", avatar: "🍿" }),
  setProfile: (p: { name: string; avatar: string }) => write(legacyProfileKey(), p),
};

export const formatTimestamp = (sec: number) => {
  if (!sec || sec < 0) return "0:00";
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = Math.floor(sec % 60);
  return h > 0
    ? `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`
    : `${m}:${String(s).padStart(2, "0")}`;
};

export function useLocalSync<T>(getter: () => T): T {
  const [v, setV] = useState<T>(getter());
  useEffect(() => {
    // Re-read on mount — SSR/first render couldn't touch localStorage, and
    // the active profile may have been resolved after this hook first ran.
    setV(getter());
    const h = () => setV(getter());
    window.addEventListener("pf-storage", h);
    window.addEventListener("storage", h);
    window.addEventListener("pf-active-profile", h);
    window.addEventListener("pf-db", h);
    window.addEventListener("pf-title-state", h);
    return () => {
      window.removeEventListener("pf-storage", h);
      window.removeEventListener("storage", h);
      window.removeEventListener("pf-active-profile", h);
      window.removeEventListener("pf-db", h);
      window.removeEventListener("pf-title-state", h);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return v;
}

// ── Cloud → local hydration (cross-device sync) ───────────────────────────
// Writes already mirror to `list_items`; this is the missing read side. It
// pulls every row for the active user+profile and merges it into localStorage
// so a title added on one device shows up on the others.
type ListName = "list" | "continue" | "history" | "liked" | "progress";
const tsOf = (v: unknown, ...fields: string[]) => {
  const o = (v ?? {}) as Record<string, unknown>;
  for (const f of fields) if (typeof o[f] === "number") return o[f] as number;
  return 0;
};

function mergeItems<T extends MediaItem>(local: T[], cloud: T[], tsFields: string[]): T[] {
  const byKey = new Map<string, T>();
  for (const it of [...local, ...cloud]) {
    if (!it || typeof it.id !== "number") continue;
    const k = `${it.type}_${it.id}`;
    const prev = byKey.get(k);
    if (!prev || tsOf(it, ...tsFields) >= tsOf(prev, ...tsFields)) byKey.set(k, it);
  }
  return Array.from(byKey.values()).sort((a, b) => tsOf(b, ...tsFields) - tsOf(a, ...tsFields));
}

let hydrating = false;
export async function hydrateStorageFromCloud(): Promise<void> {
  const u = uidOrNull();
  const pid = getActiveId();
  if (!u || !pid || hydrating) return;
  hydrating = true;
  try {
    const { data, error } = await supabase
      .from("list_items")
      .select("list, doc_id, data")
      .eq("user_id", u)
      .eq("profile_id", pid);
    if (error) throw error;

    const buckets: Record<ListName, unknown[]> = {
      list: [],
      continue: [],
      history: [],
      liked: [],
      progress: [],
    };
    for (const row of data ?? []) {
      const name = row.list as ListName;
      if (buckets[name]) buckets[name].push(row.data);
    }

    if (!hasPendingCloudMutation(pid, "list")) {
      write(
        key("list"),
        mergeItems(storage.getList() as MediaItem[], buckets.list as MediaItem[], ["addedAt"]),
      );
    }
    write(
      key("liked"),
      mergeItems(storage.getLiked() as MediaItem[], buckets.liked as MediaItem[], ["likedAt"]),
    );
    write(
      key("history"),
      mergeItems(storage.getHistory() as MediaItem[], buckets.history as MediaItem[], [
        "viewedAt",
      ]).slice(0, 50),
    );
    if (!hasPendingCloudMutation(pid, "continue")) {
      // A successful snapshot is authoritative so cloud deletions propagate.
      write(
        key("continue"),
        (buckets.continue as ContinueItem[]).sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 20),
      );
    }

    // Progress snapshots are authoritative so deleted rows and newer
    // completed:false values clear stale local state on other devices.
    const pk = key("progress");
    const doneKey = pk ? `${pk}_done` : null;
    if (!hasPendingCloudMutation(pid, "progress")) {
      const tbl: Record<string, ProgressRow> = {};
      const done: Record<string, boolean> = {};
      for (const raw of buckets.progress) {
        const r = raw as Partial<ProgressRow> & {
          type?: MediaType;
          id?: number;
          season?: number;
          episode?: number;
          completed?: boolean;
        };
        if (!r || typeof r.id !== "number" || !r.type) continue;
        const k = progKey(r.type, r.id, r.season ?? 0, r.episode ?? 0);
        if (typeof r.position === "number") {
          tbl[k] = {
            position: r.position,
            duration: r.duration ?? 0,
            updatedAt: r.updatedAt ?? 0,
            ...(r.provider ? { provider: r.provider } : {}),
            ...(r.completed ? { completed: true } : {}),
          };
        }
        if (r.completed) done[k] = true;
      }
      write(pk, tbl);
      write(doneKey, done);
    }
  } catch (e) {
    if (!isPermissionDenied(e)) console.warn("[storage] cloud hydrate failed", e);
  } finally {
    hydrating = false;
  }
}

registerCloudRefresher(() => hydrateStorageFromCloud());

if (typeof window !== "undefined") {
  window.addEventListener("pf-active-profile", () => {
    void hydrateStorageFromCloud();
  });
}

// ── Guest → account carry-over ──────────────────────────────────────────
// When someone who browsed as a guest signs in and opens a profile, their
// device-only watch progress, Continue Watching and history are merged into
// that profile and synced. Guest data is kept on the device (never deleted);
// a per-account marker avoids re-uploading the same rows on every visit.
const GUEST_PREFIX = "pf_guest_p_guest_";
type GuestBuckets = {
  continue: ContinueItem[];
  history: MediaItem[];
  progress: Record<string, ProgressRow>;
  done: Record<string, boolean>;
};
const readGuest = (): GuestBuckets => ({
  continue: read(`${GUEST_PREFIX}continue`, [] as ContinueItem[]),
  history: read(`${GUEST_PREFIX}history`, [] as MediaItem[]),
  progress: read(`${GUEST_PREFIX}progress`, {} as Record<string, ProgressRow>),
  done: read(`${GUEST_PREFIX}progress_done`, {} as Record<string, boolean>),
});
const guestStamp = (g: GuestBuckets) => {
  let max = 0;
  for (const c of g.continue) max = Math.max(max, c.updatedAt || 0);
  for (const r of Object.values(g.progress)) max = Math.max(max, r.updatedAt || 0);
  return max + g.history.length + Object.keys(g.done).length;
};

/** Merge guest playback data into the active signed-in profile. Returns the number of merged titles/rows. */
export function mergeGuestDataIntoActiveProfile(): number {
  if (typeof window === "undefined" || currentAuth.kind !== "user") return 0;
  const g = readGuest();
  const stamp = guestStamp(g);
  if (!stamp) return 0;
  const pid = getActiveId();
  if (!pid) return 0;
  const marker = `pf_guest_merged_${currentAuth.uid}_${pid}`;
  if (Number(localStorage.getItem(marker) || 0) >= stamp) return 0;
  let merged = 0;
  batchWrite(() => {
    const progress = storage.getAllProgress();
    const pk = key("progress");
    const doneKey = pk ? `${pk}_done` : null;
    const done = read<Record<string, boolean>>(doneKey, {});
    for (const [k, row] of Object.entries(g.progress)) {
      const cur = progress[k];
      if (cur && (cur.updatedAt || 0) >= (row.updatedAt || 0)) continue;
      const completed = row.completed || g.done[k] || cur?.completed;
      const next: ProgressRow = { ...row, ...(completed ? { completed: true } : {}) };
      progress[k] = next;
      const [type, id, season, episode] = k.split(":");
      void fsSet("progress", k.replace(/:/g, "_"), {
        type,
        id: Number(id),
        season: Number(season) || 0,
        episode: Number(episode) || 0,
        ...next,
      });
      merged++;
    }
    for (const k of Object.keys(g.done)) if (g.done[k]) done[k] = true;
    write(pk, progress);
    write(doneKey, done);

    const cont = storage.getContinue();
    for (const c of g.continue) {
      const i = cont.findIndex((x) => x.id === c.id && x.type === c.type);
      if (i >= 0 && (cont[i].updatedAt || 0) >= (c.updatedAt || 0)) continue;
      if (i >= 0) cont.splice(i, 1);
      cont.push(c);
      void fsSet("continue", showDocId(c.type, c.id), c);
      merged++;
    }
    cont.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    write(key("continue"), cont.slice(0, 20));

    const hist = storage.getHistory();
    for (const h of [...g.history].reverse()) {
      if (hist.some((x) => x.id === h.id && x.type === h.type)) continue;
      hist.unshift(h);
      void fsSet("history", showDocId(h.type, h.id), { ...h, viewedAt: Date.now() });
      merged++;
    }
    write(key("history"), hist.slice(0, 50));
  });
  setItemSafe(marker, String(stamp));
  return merged;
}
