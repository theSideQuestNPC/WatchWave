// ── Cross-device sync coordinator ─────────────────────────────────────────
// One Realtime websocket per signed-in user (not one per store), with all
// change events coalesced into a single throttled refresh pass.
//
// Why this shape:
//  • Postgres/Realtime cost scales with channels × subscribers, so every store
//    (profiles, lists, title states) shares ONE channel filtered to the user's
//    own rows instead of opening its own.
//  • Bursty change streams (a playback session writes progress every few
//    seconds) are debounced and rate-limited, so N cloud writes never cause N
//    full refetches.
//  • Refreshes are deferred while the tab is hidden and replayed on focus /
//    reconnect, which is what makes "pick up on another device" feel instant
//    without polling.
//  • A BroadcastChannel fans a local write out to the other tabs of the same
//    browser immediately, without a server round-trip.
import type { RealtimeChannel } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";

type Refresher = () => void | Promise<void>;

const refreshers = new Set<Refresher>();
const DEBOUNCE_MS = 500; // collapse a burst of change events
const MIN_INTERVAL_MS = 2500; // hard floor between refresh passes

let uid: string | null = null;
let channel: RealtimeChannel | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;
let lastRun = 0;
let running = false;
let queued = false;
let deferred = false; // a refresh was requested while the tab was hidden
let bc: BroadcastChannel | null = null;
const pendingMutations = new Map<string, number>();

const mutationKey = (profileId: string, list: string) => `${profileId}:${list}`;

/** Keep successful cloud refreshes from replacing optimistic local writes
 * before their request has finished. The following realtime event performs
 * the authoritative refresh once the mutation reaches the database. */
export function beginCloudMutation(profileId: string, list: string): () => void {
  const key = mutationKey(profileId, list);
  pendingMutations.set(key, (pendingMutations.get(key) ?? 0) + 1);
  return () => {
    const remaining = (pendingMutations.get(key) ?? 1) - 1;
    if (remaining > 0) pendingMutations.set(key, remaining);
    else pendingMutations.delete(key);
  };
}

export function hasPendingCloudMutation(profileId: string, list: string): boolean {
  return (pendingMutations.get(mutationKey(profileId, list)) ?? 0) > 0;
}

/**
 * Register a store refresher. Called on every remote change (throttled) and on
 * focus/reconnect. Returns an unsubscribe function.
 */
export function registerCloudRefresher(fn: Refresher): () => void {
  refreshers.add(fn);
  return () => refreshers.delete(fn);
}

async function run() {
  if (running) {
    queued = true;
    return;
  }
  running = true;
  lastRun = Date.now();
  try {
    await Promise.all(
      Array.from(refreshers).map(async (fn) => {
        try {
          await fn();
        } catch (e) {
          console.warn("[sync] refresher failed", e);
        }
      }),
    );
  } finally {
    running = false;
    if (queued) {
      queued = false;
      scheduleCloudRefresh("queued");
    }
  }
}

/** Ask for a refresh pass; safe to call as often as you like. */
export function scheduleCloudRefresh(_reason = "change") {
  if (!uid) return;
  if (typeof document !== "undefined" && document.visibilityState === "hidden") {
    deferred = true; // replay when the user comes back to this tab
    return;
  }
  if (timer) clearTimeout(timer);
  const wait = Math.max(DEBOUNCE_MS, MIN_INTERVAL_MS - (Date.now() - lastRun));
  timer = setTimeout(() => {
    timer = null;
    void run();
  }, wait);
}

/** Tell the other tabs in this browser that local data changed. */
export function broadcastLocalChange() {
  try {
    bc?.postMessage({ t: "changed" });
  } catch {
    /* ignore */
  }
}

function detach() {
  if (timer) {
    clearTimeout(timer);
    timer = null;
  }
  if (channel) {
    void supabase.removeChannel(channel);
    channel = null;
  }
}

/** Called by AuthProvider/profileDb when the signed-in user changes. */
export function setCloudSyncUser(nextUid: string | null) {
  if (nextUid === uid) return;
  uid = nextUid;
  detach();
  if (!uid) return;

  const filter = `user_id=eq.${uid}`;
  channel = supabase.channel(`sync:${uid}`, { config: { broadcast: { self: false } } });
  for (const table of ["watch_profiles", "list_items", "title_states"] as const) {
    channel.on("postgres_changes", { event: "*", schema: "public", table, filter }, () =>
      scheduleCloudRefresh(table),
    );
  }
  channel.subscribe((status) => {
    // After a dropped socket we may have missed events — resync once we're back.
    if (status === "SUBSCRIBED") scheduleCloudRefresh("subscribed");
  });
}

if (typeof window !== "undefined") {
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState !== "visible") return;
    if (deferred) {
      deferred = false;
      scheduleCloudRefresh("visible");
    }
  });
  window.addEventListener("online", () => scheduleCloudRefresh("online"));
  window.addEventListener("focus", () => {
    // Cheap safety net: if we've been idle a while, pull once on focus.
    if (Date.now() - lastRun > 30_000) scheduleCloudRefresh("focus");
  });
  try {
    bc = new BroadcastChannel("ww-sync");
    bc.onmessage = () => scheduleCloudRefresh("broadcast");
  } catch {
    bc = null;
  }
}
