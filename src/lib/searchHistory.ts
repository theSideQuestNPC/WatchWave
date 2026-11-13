import { useEffect, useState } from "react";

const KEY = "ww_search_history_v1";
const LIMIT = 12;
const listeners = new Set<() => void>();

function read(): string[] {
  if (typeof window === "undefined") return [];
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(parsed)
      ? parsed.filter((value): value is string => typeof value === "string")
      : [];
  } catch {
    return [];
  }
}

function emit() {
  listeners.forEach((listener) => listener());
  if (typeof window !== "undefined") window.dispatchEvent(new Event("ww-search-history"));
}

export function getSearchHistory() {
  return read();
}

export function addSearchHistory(query: string) {
  const value = query.trim();
  if (!value || typeof window === "undefined") return;
  const next = [
    value,
    ...read().filter((entry) => entry.toLocaleLowerCase() !== value.toLocaleLowerCase()),
  ].slice(0, LIMIT);
  try {
    window.localStorage.setItem(KEY, JSON.stringify(next));
  } catch (error) {
    console.warn("[searchHistory] Could not save local search history", error);
  }
  emit();
}

export function clearSearchHistory() {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(KEY);
  } catch (error) {
    throw new Error("Could not clear local search history.", { cause: error });
  }
  emit();
}

export function useSearchHistory() {
  const [history, setHistory] = useState<string[]>(read);
  useEffect(() => {
    const update = () => setHistory(read());
    listeners.add(update);
    window.addEventListener("storage", update);
    window.addEventListener("ww-search-history", update);
    update();
    return () => {
      listeners.delete(update);
      window.removeEventListener("storage", update);
      window.removeEventListener("ww-search-history", update);
    };
  }, []);
  return history;
}
