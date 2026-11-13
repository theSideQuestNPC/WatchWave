// Global client-side error tracking.
// Captures uncaught exceptions and unhandled promise rejections, logs them
// with full stack + request context to the console (surfaced in the dev
// tools console + Lovable's console-log capture), and shows a user-friendly
// sonner toast so the crash never happens silently.
import { toast } from "sonner";

type Entry = {
  at: string;
  kind: "error" | "unhandledrejection";
  message: string;
  stack?: string;
  url: string;
  userAgent: string;
  source?: string;
  line?: number;
  col?: number;
};

const HISTORY_KEY = "pf_error_log";
const MAX = 50;

function push(entry: Entry) {
  try {
    const raw = localStorage.getItem(HISTORY_KEY);
    const arr: Entry[] = raw ? JSON.parse(raw) : [];
    arr.unshift(entry);
    localStorage.setItem(HISTORY_KEY, JSON.stringify(arr.slice(0, MAX)));
  } catch {
    /* storage full / blocked */
  }
}

export function getErrorLog(): Entry[] {
  try {
    return JSON.parse(localStorage.getItem(HISTORY_KEY) || "[]");
  } catch {
    return [];
  }
}

export function clearErrorLog() {
  try {
    localStorage.removeItem(HISTORY_KEY);
  } catch {
    /* ignore */
  }
}

let installed = false;
export function installGlobalErrorTracking() {
  if (installed || typeof window === "undefined") return;
  installed = true;

  window.addEventListener("error", (ev) => {
    const err = ev.error;
    const entry: Entry = {
      at: new Date().toISOString(),
      kind: "error",
      message: err?.message || ev.message || "Unknown error",
      stack: err?.stack,
      url: location.href,
      userAgent: navigator.userAgent,
      source: ev.filename,
      line: ev.lineno,
      col: ev.colno,
    };
    push(entry);
    // eslint-disable-next-line no-console
    console.error("[ww:global-error]", entry);
    toast.error("Something went wrong", { description: entry.message });
  });

  window.addEventListener("unhandledrejection", (ev) => {
    const reason: any = ev.reason;
    const entry: Entry = {
      at: new Date().toISOString(),
      kind: "unhandledrejection",
      message: reason?.message || String(reason),
      stack: reason?.stack,
      url: location.href,
      userAgent: navigator.userAgent,
    };
    push(entry);
    // eslint-disable-next-line no-console
    console.error("[ww:unhandled-rejection]", entry);
    toast.error("A background task failed", { description: entry.message });
  });
}
