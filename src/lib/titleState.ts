// Per-title state for the active profile: watchStatus + liked.
// Signed-in users: mirrored to Lovable Cloud (Postgres) in
//   public.title_states (user_id, profile_id, doc_id)
// Guests: local-only under pf_guest_p_{pid}_titles.
//
// Real-time: a Supabase Realtime subscription keeps the local cache in sync
// while the app is open. Writes are optimistic — local cache updates first,
// the cloud write happens in the background; rollback + friendly notify on
// failure.
import { useCallback, useEffect, useRef, useState } from "react";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import type { MediaItem, MediaType } from "./api";
import { getActiveId } from "./profileDb";
import { notify } from "./notify";
import { registerCloudRefresher, broadcastLocalChange } from "./cloudSync";
import { friendlyError, isPermissionDenied } from "./errors";
import { setItemSafe } from "./safeStorage";

// Per-doc client-side throttle, to avoid hammering the backend on rapid taps.
const THROTTLE_MS = 2000;
const lastWriteAt = new Map<string, number>();
function isThrottled(key: string): boolean {
  const t = lastWriteAt.get(key);
  return typeof t === "number" && Date.now() - t < THROTTLE_MS;
}
function markWrite(key: string): void {
  lastWriteAt.set(key, Date.now());
}

export type WatchStatus = "watching" | "paused" | "dropped" | "watched";
export const WATCH_STATUSES: WatchStatus[] = ["watching", "paused", "dropped", "watched"];
/** Progress statuses — not the same as "My List" (watchlist). */
export const PROGRESS_STATUSES: WatchStatus[] = ["watching", "paused", "dropped", "watched"];

export type LikeKind = "thumb" | "fire";
export type DislikeKind = "normal" | "disgust";

export interface TitleState {
  type: MediaType;
  id: number;
  title: string;
  poster?: string;
  backdrop?: string;
  year?: string;
  rating?: number;
  overview?: string;
  watchStatus?: WatchStatus;
  inWatchlist?: boolean;
  liked?: boolean;
  likeKind?: LikeKind;
  disliked?: boolean;
  dislikeKind?: DislikeKind;
  updatedAt: number;
}

/** True only when the user explicitly added the title to My List. */
export function isOnMyList(state?: TitleState | null): boolean {
  return !!state?.inWatchlist;
}

type AuthMode = { kind: "none" } | { kind: "guest" } | { kind: "user"; uid: string };

let auth: AuthMode = { kind: "none" };
let channel: RealtimeChannel | null = null;
let unregister: (() => void) | null = null;
const listeners = new Set<() => void>();

// Memoized fallback namespace lookup — scanning every localStorage key with a
// regex is expensive and the answer never changes within a session until auth
// is announced.
let _nsFallback: string | null | undefined;

function ns(): string | null {
  if (auth.kind === "user") return `pf_u_${auth.uid}`;
  if (auth.kind === "guest") return "pf_guest";
  if (typeof window !== "undefined") {
    if (_nsFallback !== undefined) return _nsFallback;
    // Auth hasn't been announced yet — recover the namespace from the cache
    // written by the last signed-in session.
    const prefixes = Object.keys(window.localStorage)
      .map((k) => /^(pf_u_[^_]+)_(?:db|active)$/.exec(k)?.[1] ?? null)
      .filter((p): p is string => !!p);
    const unique = Array.from(new Set(prefixes));
    const activePrefix = unique.find((p) => {
      const pid = window.localStorage.getItem(`${p}_active`);
      return !!pid && !!window.localStorage.getItem(`${p}_p_${pid}_titles`);
    });
    _nsFallback = activePrefix ?? unique[0] ?? null;
    return _nsFallback;
  }
  return null;
}
function cacheKey(): string | null {
  const p = ns();
  const pid = getActiveId();
  return p && pid ? `${p}_p_${pid}_titles` : null;
}

// ── Parsed-cache memo ────────────────────────────────────────────────────
// readCache() runs on every render of every card. Parsing the whole title map
// from localStorage each time makes long grids stutter, so keep the parsed
// object in memory and drop it whenever anything writes.
let _memoKey: string | null = null;
let _memo: Record<string, TitleState> | null = null;

export function invalidateTitleStateCache(): void {
  _memo = null;
  _nsFallback = undefined;
}

function readCache(): Record<string, TitleState> {
  if (typeof window === "undefined") return {};
  const k = cacheKey();
  if (_memo && _memoKey === k) return _memo;
  let parsed: Record<string, TitleState> = {};
  try {
    parsed = k ? JSON.parse(window.localStorage.getItem(k) || "{}") : {};
  } catch {
    parsed = {};
  }
  _memoKey = k;
  _memo = parsed;
  return parsed;
}

if (typeof window !== "undefined") {
  const drop = () => invalidateTitleStateCache();
  window.addEventListener("storage", drop);
  window.addEventListener("pf-storage", drop);
  window.addEventListener("pf-active-profile", drop);
  window.addEventListener("pf-db", drop);
  window.addEventListener("pf-hydrate", drop);
}
function writeCache(m: Record<string, TitleState>) {
  const k = cacheKey();
  if (!k || typeof window === "undefined") return;
  setItemSafe(k, JSON.stringify(m));
  _memoKey = k;
  _memo = m;
  emit();
}
function emit() {
  listeners.forEach((fn) => fn());
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("pf-title-state"));
  }
}
const docId = (t: MediaType, id: number) => `${t}_${id}`;

function detach() {
  unregister?.();
  unregister = null;
  if (channel) {
    void supabase.removeChannel(channel);
    channel = null;
  }
}

/** Pull the full title-state map for the active profile into the local cache. */
async function refreshFromCloud() {
  if (auth.kind !== "user") return;
  const uid = auth.uid;
  const pid = getActiveId();
  if (!pid) return;
  const { data, error } = await supabase
    .from("title_states")
    .select("doc_id, data")
    .eq("user_id", uid)
    .eq("profile_id", pid);
  if (error) {
    console.warn("[ww] titles fetch", error);
    return;
  }
  const m: Record<string, TitleState> = {};
  (data ?? []).forEach((r) => {
    m[r.doc_id] = r.data as unknown as TitleState;
  });
  // Guard against a profile switch mid-flight: never write profile A's rows
  // into profile B's cache.
  if (auth.kind !== "user" || auth.uid !== uid || getActiveId() !== pid) return;
  const p = ns();
  const k = p ? `${p}_p_${pid}_titles` : null;
  if (k && typeof window !== "undefined") {
    setItemSafe(k, JSON.stringify(m));
    // Same-tab writes fire no "storage" event, so drop the parsed memo by hand.
    _memoKey = k;
    _memo = m;
  }
  emit();
}

function attach() {
  detach();
  if (auth.kind !== "user") return;
  void refreshFromCloud();
  // Remote changes arrive through the shared cross-device sync channel.
  unregister?.();
  unregister = registerCloudRefresher(() => refreshFromCloud());
}

export function setTitleStateAuth(m: AuthMode) {
  auth = m;
  attach();
  emit();
}

if (typeof window !== "undefined") {
  window.addEventListener("pf-active-profile", () => {
    attach();
    emit();
  });
  window.addEventListener("pf-storage", () => emit());
  window.addEventListener("pf-db", () => emit());
  window.addEventListener("pf-hydrate", () => emit());
  // Run migration on load
  migrateOldWatchlistData();
}

// ── Public read/write ─────────────────────────────────────────────────────
export function getTitleState(t: MediaType, id: number): TitleState | undefined {
  return readCache()[docId(t, id)];
}

export function getAllTitleStates(): TitleState[] {
  return Object.values(readCache());
}

async function writeTitle(
  item: MediaItem | TitleState,
  patch: Partial<TitleState>,
  bypassThrottle = false,
) {
  if (
    auth.kind === "guest" &&
    ("liked" in patch || "disliked" in patch || "inWatchlist" in patch)
  ) {
    blockGuestReaction();
    return;
  }
  const key = docId(item.type, item.id);
  const cur = readCache();
  const prev = cur[key];
  // Cleanup/progress callbacks can repeat an already-applied status. A no-op
  // must not count as a rapid user action or roll back unrelated title data.
  if (
    prev &&
    Object.entries(patch).every(([field, value]) => prev[field as keyof TitleState] === value)
  )
    return;
  const base = {
    type: item.type,
    id: item.id,
    title: item.title,
    poster: item.poster,
    backdrop: item.backdrop,
    year: item.year,
    rating: item.rating,
    overview: item.overview,
  };
  const next: TitleState = {
    ...base,
    ...(prev ?? {}),
    ...patch,
    updatedAt: Date.now(),
  };
  // If status, like, dislike, and watchlist are all cleared, drop the doc entirely.
  const shouldDrop =
    next.watchStatus === undefined && !next.liked && !next.disliked && !next.inWatchlist;
  if (shouldDrop) delete cur[key];
  else cur[key] = next;
  writeCache(cur);

  if (auth.kind !== "user") return;
  const uid = auth.uid;
  const pid = getActiveId();
  if (!pid) return;
  // Throttle real changes per account/profile/title, not other profiles' writes.
  const writeKey = `${uid}:${pid}:${key}`;
  if (!bypassThrottle && isThrottled(writeKey)) {
    notify.error("You're doing that too fast. Slow down a bit.");
    // Rollback the optimistic cache update.
    const rollback = readCache();
    if (prev) rollback[key] = prev;
    else delete rollback[key];
    writeCache(rollback);
    return;
  }
  markWrite(writeKey);

  try {
    if (shouldDrop) {
      const { error } = await supabase
        .from("title_states")
        .delete()
        .eq("user_id", uid)
        .eq("profile_id", pid)
        .eq("doc_id", key);
      if (error) throw error;
    } else {
      // Strip undefined keys so the stored JSON stays clean.
      const clean = Object.fromEntries(Object.entries(next).filter(([, v]) => v !== undefined));
      const { error } = await supabase
        .from("title_states")
        .upsert(
          { user_id: uid, profile_id: pid, doc_id: key, data: clean as never },
          { onConflict: "user_id,profile_id,doc_id" },
        );
      if (error) throw error;
    }
    broadcastLocalChange(); // other tabs in this browser update instantly
  } catch (e) {
    // Rollback local cache if the cloud write failed — but only if we're still
    // on the same profile, so we never touch another profile's list.
    if (getActiveId() === pid) {
      const rollback = readCache();
      if (prev) rollback[key] = prev;
      else delete rollback[key];
      writeCache(rollback);
    }

    // Don't show a toast for auth errors — the session is expired/invalid.
    if (!isPermissionDenied(e)) {
      console.warn("[ww] titleState sync failed", e);
      notify.error(friendlyError(e, "Couldn't sync that change."));
    }
  }
}

export function setWatchStatus(item: MediaItem, status: WatchStatus | null) {
  const result = writeTitle(item, { watchStatus: status ?? undefined });
  if (status === null) {
    void import("./storage").then(({ storage }) => storage.clearPlaybackFor(item.type, item.id));
  } else if (status === "watched") {
    // Marking a title "watched" takes it out of Continue Watching entirely.
    void import("./storage").then(({ storage }) => {
      storage.removeContinue(item.id, item.type);
      storage.clearProgressFor(item.type, item.id);
    });
  }
  return result;
}

export function setInWatchlist(item: MediaItem, inList: boolean) {
  return writeTitle(item, { inWatchlist: inList });
}

export function clearAllWatchStatuses() {
  void import("./storage").then(({ storage }) => storage.clearContinue());
  for (const state of getAllTitleStates()) {
    if (!state.watchStatus) continue;
    void writeTitle(state, { watchStatus: undefined }, true);
  }
}

export function clearAllWatchlistFlags() {
  for (const state of getAllTitleStates()) {
    if (!state.inWatchlist) continue;
    void writeTitle(state, { inWatchlist: undefined }, true);
  }
}

// Set a like + My List in ONE cloud write. Used by onboarding to seed picks as
// +15 fire-likes without tripping the per-doc 500ms throttle with a burst of
// two writes to the same doc.
export function setLikeAndList(item: MediaItem, likeKind: LikeKind, inWatchlist: boolean) {
  return writeTitle(item, { liked: true, likeKind, inWatchlist });
}

// When setting status to "watched" for TV/anime, mark all episodes as complete
export async function setWatchStatusWithEpisodes(
  item: MediaItem,
  status: WatchStatus | null,
  totalEpisodes?: number,
  type?: MediaType,
  seasons?: any[],
) {
  const result = setWatchStatus(item, status);

  // If setting to "watched" and it's a TV show or anime, mark all episodes as complete
  if (status === "watched" && (type === "tv" || type === "anime")) {
    const { storage, batchWrite } = await import("./storage");

    // Batch all the writes so we only fire ONE pf-storage event
    batchWrite(() => {
      if (type === "tv" && seasons && seasons.length > 0) {
        // For TV: mark all episodes across all seasons
        seasons.forEach((s: any) => {
          if (s.season_number > 0 && s.episode_count) {
            for (let ep = 1; ep <= s.episode_count; ep++) {
              if (!storage.isCompleted(type || item.type, item.id, s.season_number, ep)) {
                storage.toggleCompleted(type || item.type, item.id, s.season_number, ep);
              }
            }
          }
        });
      } else if (totalEpisodes) {
        // Anime progress is keyed without a season; keep bulk completion on
        // the same key used by playback progress.
        const completionSeason = type === "anime" || item.type === "anime" ? 0 : 1;
        for (let ep = 1; ep <= totalEpisodes; ep++) {
          if (!storage.isCompleted(type || item.type, item.id, completionSeason, ep)) {
            storage.toggleCompleted(type || item.type, item.id, completionSeason, ep);
          }
        }
      }
    });
  }

  return result;
}

function blockGuestReaction(): boolean {
  if (auth.kind !== "guest") return false;
  if (typeof window !== "undefined")
    window.dispatchEvent(new CustomEvent("pf-guest-blocked", { detail: { feature: "like" } }));
  return true;
}

export function toggleLike(item: MediaItem, kind: LikeKind = "thumb"): boolean {
  if (blockGuestReaction()) return false;
  const cur = getTitleState(item.type, item.id);
  // Clicking the same kind again clears the like; clicking a different kind switches.
  const sameKind = cur?.liked && cur?.likeKind === kind;
  const next = !sameKind;
  void writeTitle(item, {
    liked: next,
    likeKind: next ? kind : undefined,
    // Clear dislike when liking
    disliked: next ? false : undefined,
    dislikeKind: next ? undefined : undefined,
  });
  return next;
}

export function toggleDislike(item: MediaItem, kind: DislikeKind = "normal"): boolean {
  if (blockGuestReaction()) return false;
  const cur = getTitleState(item.type, item.id);
  // Clicking the same kind again clears it; clicking the other kind switches
  // (normal ↔ disgust), so the two reactions stay mutually exclusive.
  const activeKind = cur?.disliked ? (cur?.dislikeKind ?? "normal") : null;
  const active = activeKind !== null && activeKind === kind;
  const next = !active;
  void writeTitle(item, {
    disliked: next ? true : undefined,
    dislikeKind: next ? kind : undefined,
    // Clear like when disliking
    liked: next ? false : undefined,
    likeKind: next ? undefined : undefined,
  });
  return next;
}

// ── Hooks ────────────────────────────────────────────────────────────────
export function useTitleState(t: MediaType, id: number) {
  const [v, setV] = useState<TitleState | undefined>(() => getTitleState(t, id));
  useEffect(() => {
    const h = () => setV(getTitleState(t, id));
    listeners.add(h);
    window.addEventListener("pf-active-profile", h);
    window.addEventListener("pf-storage", h);
    window.addEventListener("pf-db", h);
    window.addEventListener("pf-hydrate", h);
    h();
    const timers = [window.setTimeout(h, 500), window.setTimeout(h, 1500)];
    return () => {
      timers.forEach((timer) => window.clearTimeout(timer));
      window.removeEventListener("pf-active-profile", h);
      window.removeEventListener("pf-storage", h);
      window.removeEventListener("pf-db", h);
      window.removeEventListener("pf-hydrate", h);
      listeners.delete(h);
    };
  }, [t, id]);
  return v;
}

// Migration: Convert old watchStatus === "watchlist" to new inWatchlist field
export function migrateOldWatchlistData() {
  if (typeof window === "undefined") return;
  const cache = readCache();
  let needsMigration = false;

  Object.entries(cache).forEach(([key, state]) => {
    if ((state?.watchStatus as string | undefined) === "watchlist") {
      cache[key] = { ...state, watchStatus: undefined, inWatchlist: true };
      needsMigration = true;
    }
  });

  if (needsMigration) {
    writeCache(cache);
  }
}

// ── Reaction state (seamless like/dislike) ─────────────────────────────
// The like/dislike buttons must feel instant and must NOT flicker back and
// forth. TitleState re-syncs from cloud refreshes (which can briefly serve a
// stale row and revert an optimistic click), so we keep the reaction in local
// state: it updates synchronously on tap, and only adopts an external change
// when that change is strictly newer than the user's last interaction.
type ReactionSnapshot = {
  liked: boolean;
  likeKind?: LikeKind;
  disliked: boolean;
  dislikeKind?: DislikeKind;
};

function reactionSnapshot(t: MediaType, id: number): ReactionSnapshot {
  const s = getTitleState(t, id);
  return {
    liked: !!s?.liked,
    likeKind: s?.likeKind,
    disliked: !!s?.disliked,
    dislikeKind: s?.dislikeKind,
  };
}

/** Local, flicker-free reaction state for the like / dislike buttons. */
export function useReactionState(t: MediaType, id: number) {
  const [react, setReact] = useState<ReactionSnapshot>(() => reactionSnapshot(t, id));
  const lastClick = useRef(0);
  const titleState = useTitleState(t, id);

  useEffect(() => {
    setReact((prev) => {
      const s = getTitleState(t, id);
      // Adopt external (cross-device / refresh) changes only when they're newer
      // than our last tap, so a stale cloud row can't revert a click we just made.
      if ((s?.updatedAt ?? 0) > lastClick.current) return reactionSnapshot(t, id);
      return prev;
    });
  }, [titleState, t, id]);

  const like = useCallback((item: MediaItem, kind: LikeKind) => {
    if (blockGuestReaction()) return;
    lastClick.current = Date.now();
    setReact((prev) => {
      const same = prev.liked && prev.likeKind === kind;
      const next = !same;
      return {
        liked: next,
        likeKind: next ? kind : undefined,
        disliked: next ? false : prev.disliked,
        dislikeKind: next ? undefined : prev.dislikeKind,
      };
    });
    toggleLike(item, kind);
  }, []);

  const dislike = useCallback((item: MediaItem, kind: DislikeKind) => {
    if (blockGuestReaction()) return;
    lastClick.current = Date.now();
    setReact((prev) => {
      const active = prev.disliked && prev.dislikeKind === kind;
      const next = !active;
      return {
        disliked: next,
        dislikeKind: next ? kind : undefined,
        liked: next ? false : prev.liked,
        likeKind: next ? undefined : prev.likeKind,
      };
    });
    toggleDislike(item, kind);
  }, []);

  return { ...react, like, dislike };
}

export function useAllTitles(): TitleState[] {
  const [v, setV] = useState<TitleState[]>(() => getAllTitleStates());
  useEffect(() => {
    const h = () => setV(getAllTitleStates());
    listeners.add(h);
    window.addEventListener("pf-active-profile", h);
    window.addEventListener("pf-storage", h);
    window.addEventListener("pf-db", h);
    window.addEventListener("pf-hydrate", h);
    h();
    const timers = [window.setTimeout(h, 500), window.setTimeout(h, 1500)];
    return () => {
      timers.forEach((timer) => window.clearTimeout(timer));
      window.removeEventListener("pf-active-profile", h);
      window.removeEventListener("pf-storage", h);
      window.removeEventListener("pf-db", h);
      window.removeEventListener("pf-hydrate", h);
      listeners.delete(h);
    };
  }, []);
  return v;
}
