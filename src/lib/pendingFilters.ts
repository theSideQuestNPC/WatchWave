// A filter chosen next to the navbar's search bar, before you've even run a
// search, needs somewhere to live until /search mounts and picks it up.
import { useEffect, useState } from "react";
import { DEFAULT_FILTERS, type Filters } from "@/lib/searchFilters";

const KEY = "ww_pending_filters_v1";
const listeners = new Set<() => void>();

function read(): Filters {
  if (typeof window === "undefined") return { ...DEFAULT_FILTERS };
  try {
    const parsed = JSON.parse(window.localStorage.getItem(KEY) ?? "null");
    return parsed && typeof parsed === "object" ? { ...DEFAULT_FILTERS, ...parsed } : { ...DEFAULT_FILTERS };
  } catch {
    return { ...DEFAULT_FILTERS };
  }
}

export function getPendingFilters(): Filters {
  return read();
}

export function setPendingFilters(next: Filters) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(KEY, JSON.stringify(next));
  } catch (error) {
    console.warn("[pendingFilters] Could not save pending search filters", error);
  }
  listeners.forEach((listener) => listener());
  window.dispatchEvent(new Event("ww-pending-filters"));
}

export function usePendingFilters() {
  const [filters, setFilters] = useState<Filters>(read);
  useEffect(() => {
    const update = () => setFilters(read());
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
