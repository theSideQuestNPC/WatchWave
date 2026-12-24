// =============================================================
// electron/downloads.ts — redirects every browser-triggered download into a
// configurable folder (default: Downloads/WatchWave), lists what's in it for
// the in-app Downloads page, and serves local files back to the page for
// in-app playback over a privileged custom scheme (range requests included,
// via net.fetch on the equivalent file:// URL).
// =============================================================

import { app, dialog, net, protocol, shell, BrowserWindow, Session } from "electron";
import fs from "node:fs";
import path from "node:path";

export interface DownloadEntry {
  name: string;
  size: number;
  mtimeMs: number;
  playable: boolean;
}

export interface ActiveDownload {
  id: string;
  name: string;
  receivedBytes: number;
  totalBytes: number;
  state: "progressing" | "paused" | "interrupted" | "completed" | "cancelled";
  startTime: number;
}

const PLAYABLE_EXT = new Set([".mp4", ".webm", ".ogg", ".m4v", ".mov"]);

let nextDownloadId = 1;
const activeDownloads = new Map<string, { item: Electron.DownloadItem; name: string; startTime: number }>();

function settingsFile(): string {
  return path.join(app.getPath("userData"), "downloads-settings.json");
}

function defaultFolder(): string {
  return path.join(app.getPath("downloads"), "WatchWave");
}

let folder = defaultFolder();

function ensureFolder(): void {
  try {
    fs.mkdirSync(folder, { recursive: true });
  } catch {
    // Surfaced to the user when a download or folder listing actually fails.
  }
}

/** Call once at startup, before the window is created. */
export function loadDownloadsSettings(): void {
  try {
    const raw = JSON.parse(fs.readFileSync(settingsFile(), "utf8")) as { folder?: unknown };
    if (typeof raw.folder === "string" && raw.folder.trim()) folder = raw.folder;
  } catch {
    // use default
  }
  ensureFolder();
}

function saveDownloadsSettings(): void {
  const file = settingsFile();
  const temp = `${file}.tmp`;
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(temp, JSON.stringify({ folder }, null, 2), "utf8");
    fs.renameSync(temp, file);
  } catch {
    // Non-fatal: worst case the next launch falls back to the default folder.
  }
}

export function getDownloadsFolder(): string {
  return folder;
}

export async function chooseDownloadsFolder(win: BrowserWindow | null): Promise<string> {
  const options: Electron.OpenDialogOptions = {
    title: "Choose a download folder",
    defaultPath: folder,
    properties: ["openDirectory", "createDirectory"],
  };
  const result = win
    ? await dialog.showOpenDialog(win, options)
    : await dialog.showOpenDialog(options);
  if (result.canceled || !result.filePaths[0]) return folder;
  folder = result.filePaths[0];
  ensureFolder();
  saveDownloadsSettings();
  return folder;
}

/** Every download the page starts lands in the configured folder, deduped by name,
 *  and is tracked while in flight so the Downloads page can show live progress. */
export function registerDownloadInterception(ses: Session): void {
  ses.on("will-download", (_event, item) => {
    ensureFolder();
    const original = item.getFilename();
    const ext = path.extname(original);
    const base = original.slice(0, original.length - ext.length);
    let destination = path.join(folder, original);
    let n = 1;
    while (fs.existsSync(destination)) {
      destination = path.join(folder, `${base} (${n})${ext}`);
      n += 1;
    }
    item.setSavePath(destination);

    const id = String(nextDownloadId++);
    activeDownloads.set(id, { item, name: path.basename(destination), startTime: Date.now() });
    item.once("done", () => activeDownloads.delete(id));
  });
}

export function listActiveDownloads(): ActiveDownload[] {
  const out: ActiveDownload[] = [];
  for (const [id, entry] of activeDownloads) {
    const { item, name, startTime } = entry;
    const state = item.isPaused() ? "paused" : (item.getState() as ActiveDownload["state"]);
    out.push({
      id,
      name,
      receivedBytes: item.getReceivedBytes(),
      totalBytes: item.getTotalBytes(),
      state,
      startTime,
    });
  }
  return out;
}

export function pauseDownload(id: string): void {
  activeDownloads.get(id)?.item.pause();
}

export function resumeDownload(id: string): void {
  activeDownloads.get(id)?.item.resume();
}

export function cancelDownload(id: string): void {
  activeDownloads.get(id)?.item.cancel();
}

export function listDownloads(): DownloadEntry[] {
  try {
    return fs
      .readdirSync(folder, { withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => {
        const stat = fs.statSync(path.join(folder, entry.name));
        return {
          name: entry.name,
          size: stat.size,
          mtimeMs: stat.mtimeMs,
          playable: PLAYABLE_EXT.has(path.extname(entry.name).toLowerCase()),
        };
      })
      .sort((a, b) => b.mtimeMs - a.mtimeMs);
  } catch {
    return [];
  }
}

function resolveWithinFolder(name: string): string | null {
  const full = path.resolve(folder, name);
  const root = path.resolve(folder);
  if (full !== root && !full.startsWith(root + path.sep)) return null;
  return full;
}

export function revealDownload(name: string): void {
  const full = resolveWithinFolder(name);
  if (full && fs.existsSync(full)) shell.showItemInFolder(full);
}

export function deleteDownload(name: string): boolean {
  const full = resolveWithinFolder(name);
  if (!full) return false;
  try {
    fs.unlinkSync(full);
    return true;
  } catch {
    return false;
  }
}

/** Must run before app "ready"; marks the scheme as fetchable + stream-capable. */
export function registerPlaybackSchemePrivileges(): void {
  protocol.registerSchemesAsPrivileged([
    {
      scheme: "ww-download",
      privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, bypassCSP: true },
    },
  ]);
}

/** Serves a downloaded file back to the page; Range requests pass through to
 *  file:// via net.fetch, so seeking in the in-app player works for free. */
export function registerPlaybackProtocol(): void {
  protocol.handle("ww-download", async (request) => {
    const url = new URL(request.url);
    const name = decodeURIComponent(url.pathname.replace(/^\/+/, ""));
    const full = resolveWithinFolder(name);
    if (!full || !fs.existsSync(full)) {
      return new Response("Not found", { status: 404 });
    }
    const fileUrl = `file://${full.replace(/\\/g, "/")}`;
    const headers = new Headers();
    const range = request.headers.get("range");
    if (range) headers.set("range", range);
    return net.fetch(fileUrl, { headers });
  });
}
