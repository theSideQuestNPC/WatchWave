// Tiny global store holding today's Top 10 ranks so any MediaCard can show a
// "TOP 10 #n" corner badge, no matter which row it renders in.
import { useSyncExternalStore } from "react";
import type { MediaItem } from "@/lib/api";

let ranks = new Map<string, number>();
const listeners = new Set<() => void>();

const keyOf = (type: string, id: string | number) => `${type}:${id}`;

export function setTop10(items: MediaItem[]) {
  const next = new Map<string, number>();
  items.slice(0, 10).forEach((it, i) => {
    if (it?.id != null && it?.type) next.set(keyOf(String(it.type), it.id), i + 1);
  });
  // Skip pointless re-renders when nothing changed.
  if (next.size === ranks.size && [...next].every(([k, v]) => ranks.get(k) === v)) return;
  ranks = next;
  listeners.forEach((l) => l());
}

function subscribe(cb: () => void) {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

export function useTop10Rank(type?: string, id?: string | number): number | undefined {
  const snapshot = useSyncExternalStore(
    subscribe,
    () => (type && id != null ? ranks.get(keyOf(String(type), id)) : undefined),
    () => undefined,
  );
  return snapshot;
}
