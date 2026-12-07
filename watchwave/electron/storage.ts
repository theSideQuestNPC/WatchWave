// =============================================================
// electron/storage.ts — tiny JSON settings store.
//
// Only non-sensitive window state is written here. Authentication tokens and
// passwords are never persisted by the desktop shell; the website keeps its
// own session storage.
// =============================================================

import { app, screen } from "electron";
import fs from "node:fs";
import path from "node:path";

export interface WindowState {
  width: number;
  height: number;
  x?: number;
  y?: number;
  maximized: boolean;
}

export const DEFAULT_WINDOW_STATE: WindowState = {
  width: 1280,
  height: 800,
  maximized: false,
};

const MIN_WIDTH = 960;
const MIN_HEIGHT = 600;

function settingsFile(): string {
  return path.join(app.getPath("userData"), "window-state.json");
}

function readJson(file: string): Record<string, unknown> | null {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8")) as Record<string, unknown>;
  } catch {
    return null;
  }
}

function clampNumber(value: unknown, min: number, max: number): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  return Math.min(max, Math.max(min, Math.round(value)));
}

/** True when the saved rectangle still overlaps a connected display. */
export function isVisibleOnSomeDisplay(bounds: {
  x: number;
  y: number;
  width: number;
  height: number;
}): boolean {
  return screen.getAllDisplays().some((display) => {
    const area = display.workArea;
    const overlapX =
      Math.min(bounds.x + bounds.width, area.x + area.width) -
      Math.max(bounds.x, area.x);
    const overlapY =
      Math.min(bounds.y + bounds.height, area.y + area.height) -
      Math.max(bounds.y, area.y);
    return overlapX >= 80 && overlapY >= 80;
  });
}

/** Load window state, falling back to defaults on any invalid data. */
export function loadWindowState(): WindowState {
  const raw = readJson(settingsFile());
  if (!raw || typeof raw !== "object") return { ...DEFAULT_WINDOW_STATE };

  const width = clampNumber(raw.width, MIN_WIDTH, 10000) ?? DEFAULT_WINDOW_STATE.width;
  const height = clampNumber(raw.height, MIN_HEIGHT, 10000) ?? DEFAULT_WINDOW_STATE.height;
  const x = clampNumber(raw.x, -20000, 20000);
  const y = clampNumber(raw.y, -20000, 20000);
  const maximized = raw.maximized === true;

  const bounds = { width, height, x: x ?? 0, y: y ?? 0 };
  const hasPosition = x != null && y != null;
  const positionValid = hasPosition && isVisibleOnSomeDisplay(bounds);

  return {
    width,
    height,
    ...(positionValid ? { x: x as number, y: y as number } : {}),
    maximized,
  };
}

let saveTimer: NodeJS.Timeout | null = null;

/** Persist window state atomically; bursts of resize/move events are debounced. */
export function saveWindowState(state: WindowState): void {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    saveTimer = null;
    const file = settingsFile();
    const temp = `${file}.tmp`;
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(temp, JSON.stringify(state, null, 2), "utf8");
      fs.renameSync(temp, file);
    } catch {
      // Window state is a convenience; never let it break shutdown.
    }
  }, 400);
}

/** Flush a pending debounced write (used on quit). */
export function flushWindowState(state: WindowState): void {
  if (saveTimer) {
    clearTimeout(saveTimer);
    saveTimer = null;
  }
  const file = settingsFile();
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(state, null, 2), "utf8");
  } catch {
    // ignore
  }
}

export function ensureWindowOnScreen(state: WindowState): {
  width: number;
  height: number;
  x?: number;
  y?: number;
} {
  const bounds = {
    width: state.width,
    height: state.height,
    x: state.x ?? 0,
    y: state.y ?? 0,
  };
  if (state.x != null && state.y != null && isVisibleOnSomeDisplay(bounds)) {
    return { width: state.width, height: state.height, x: state.x, y: state.y };
  }
  const primary = screen.getPrimaryDisplay().workArea;
  return {
    width: Math.min(state.width, primary.width),
    height: Math.min(state.height, primary.height),
  };
}
