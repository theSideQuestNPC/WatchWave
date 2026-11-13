// Per-title provider health cache. Remembers which embed sources succeed/fail
// for each (type,id) so the player can auto-skip known-bad providers.
import { useEffect, useState } from "react";
import { setItemSafe } from "./safeStorage";

export type Health = "ok" | "bad";
type Entry = { status: Health; at: number };
type Store = Record<string, Record<string, Entry>>;
const KEY = "pf_provider_health_v1";
const TTL_OK = 1000 * 60 * 60 * 24 * 14; // 14d
const TTL_BAD = 1000 * 60 * 60 * 24 * 3; // 3d  — retry sooner

const read = (): Store => {
  if (typeof window === "undefined") return {};
  try {
    return JSON.parse(localStorage.getItem(KEY) || "{}");
  } catch {
    return {};
  }
};
const write = (s: Store) => {
  if (typeof window === "undefined") return;
  setItemSafe(KEY, JSON.stringify(s));
  window.dispatchEvent(new CustomEvent("pf-health"));
};
const titleKey = (type: string, id: number | string) => `${type}:${id}`;
const fresh = (e: Entry) => Date.now() - e.at < (e.status === "ok" ? TTL_OK : TTL_BAD);

export const health = {
  get: (type: string, id: number | string, providerId: string): Health | null => {
    const e = read()[titleKey(type, id)]?.[providerId];
    if (!e || !fresh(e)) return null;
    return e.status;
  },
  mark: (type: string, id: number | string, providerId: string, status: Health) => {
    const s = read();
    const k = titleKey(type, id);
    s[k] = s[k] || {};
    const prev = s[k][providerId];
    // Don't downgrade an OK that's still fresh from a single failure.
    if (
      status === "bad" &&
      prev?.status === "ok" &&
      fresh(prev) &&
      Date.now() - prev.at < 1000 * 60 * 30
    )
      return;
    s[k][providerId] = { status, at: Date.now() };
    write(s);
  },
  forTitle: (type: string, id: number | string) => {
    const map = read()[titleKey(type, id)] || {};
    const out: Record<string, Health> = {};
    for (const [k, v] of Object.entries(map)) if (fresh(v)) out[k] = v.status;
    return out;
  },
  clearTitle: (type: string, id: number | string) => {
    const s = read();
    delete s[titleKey(type, id)];
    write(s);
  },
  // Given an ordered provider list, pick the first not-known-bad. Returns first index if all bad.
  pick: <T extends { id: string }>(
    type: string,
    id: number | string,
    providers: T[],
    current?: string,
  ): T => {
    const map = read()[titleKey(type, id)] || {};
    if (current) {
      const e = map[current];
      if (!e || !fresh(e) || e.status === "ok")
        return providers.find((p) => p.id === current) || providers[0];
    }
    const good = providers.find((p) => {
      const e = map[p.id];
      return !e || !fresh(e) || e.status === "ok";
    });
    return good || providers[0];
  },
};

export function useHealth(type: string, id: number | string): Record<string, Health> {
  const [v, setV] = useState(() => health.forTitle(type, id));
  useEffect(() => {
    const h = () => setV(health.forTitle(type, id));
    h();
    window.addEventListener("pf-health", h);
    return () => window.removeEventListener("pf-health", h);
  }, [type, id]);
  return v;
}
