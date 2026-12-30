// A filter chosen next to the navbar's search bar, before you've even run a
// search, needs somewhere to live until /search mounts and picks it up.
import { useEffect, useState } from "react";
import { DEFAULT_FILTERS, type Filters } from "@/lib/searchFilters";

const KEY = "ww_pending_filters_v1";
const listeners = new Set<() => void>();
let pending: Filters = { ...DEFAULT_FILTERS };

function read(): Filters {
  if (typeof window === "undefined") return { ...DEFAULT_FILTERS };
  // Discard drafts saved by older versions; they were never meant to persist.
  try {
    window.localStorage.removeItem(KEY);
  } catch { /* Storage can be unavailable; the draft is still memory-only. */ }
  return pending;
}

export function takePendingFilters(): Filters {
  const next = read();
  setPendingFilters({ ...DEFAULT_FILTERS });
  return next;
}

export function setPendingFilters(next: Filters) {
  if (typeof window === "undefined") return;
  pending = next;
  listeners.forEach((listener) => listener());
  window.dispatchEvent(new Event("ww-pending-filters"));
}

export function usePendingFilters() {
  const [filters, setFilters] = useState<Filters>(() => ({ ...DEFAULT_FILTERS }));
  useEffect(() => {
    const update = () => setFilters(read());
    update();
    listeners.add(update);
    window.addEventListener("storage", update);
    window.addEventListener("ww-pending-filters", update);
    return () => {
      listeners.delete(update);
      window.removeEventListener("storage", update);
      window.removeEventListener("ww-pending-filters", update);
    };
  }, []);
  return [filters, setPendingFilters] as const;
}
