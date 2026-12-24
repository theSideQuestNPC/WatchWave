// Unified "where did my downloads go, and can I play them here" hook for the
// two native shells. The website itself has no filesystem access and no
// page-level awareness of being inside either shell, so detection is a
// capability check (does window.watchwave/window.Android exist), the same
// pattern src/lib/playerPreferences.ts already uses for Android.
import { useCallback, useEffect, useRef, useState } from "react";
import { isAndroidApp } from "@/lib/playerPreferences";

export interface DownloadEntry {
  name: string;
  size: number;
  mtimeMs: number;
  playable: boolean;
}

export type ActiveDownloadState = "progressing" | "paused" | "interrupted" | "completed" | "cancelled";

interface RawActiveDownload {
  id: string;
  name: string;
  receivedBytes: number;
  totalBytes: number;
  state: ActiveDownloadState;
}

/** An in-progress download, with speed/ETA computed client-side from successive polls. */
export interface ActiveDownload extends RawActiveDownload {
  bytesPerSecond: number;
  etaSeconds: number | null;
  /** DownloadManager on Android has no app-level pause — only cancel. */
  canPause: boolean;
}

interface ElectronDownloadsBridge {
  getFolder: () => Promise<string>;
  chooseFolder: () => Promise<string>;
  list: () => Promise<DownloadEntry[]>;
  reveal: (name: string) => Promise<void>;
  delete: (name: string) => Promise<boolean>;
  playUrl: (name: string) => string;
  active: () => Promise<RawActiveDownload[]>;
  pause: (id: string) => Promise<void>;
  resume: (id: string) => Promise<void>;
  cancel: (id: string) => Promise<void>;
}

interface AndroidDownloadsBridge {
  getDownloadFolderName?: () => string;
  setDownloadFolderName?: (name: string) => void;
  listDownloads?: () => string;
  deleteDownload?: (name: string) => boolean;
  revealDownload?: (name: string) => void;
  listActiveDownloads?: () => string;
  cancelActiveDownload?: (id: string) => void;
}

function electronBridge(): ElectronDownloadsBridge | undefined {
  return (window as unknown as { watchwave?: { downloads?: ElectronDownloadsBridge } }).watchwave
    ?.downloads;
}

function androidBridge(): AndroidDownloadsBridge | undefined {
  return (window as unknown as { Android?: AndroidDownloadsBridge }).Android;
}

/** True only inside the installed Windows (Electron) app shell. */
export function isElectronApp(): boolean {
  return typeof window !== "undefined" && !!electronBridge();
}

export type DownloadsPlatform = "windows" | "android" | null;

function parseJsonArray(raw: string | undefined): Record<string, unknown>[] {
  try {
    const parsed: unknown = JSON.parse(raw ?? "[]");
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((entry): entry is Record<string, unknown> => !!entry && typeof entry === "object");
  } catch {
    return [];
  }
}

function parseAndroidList(raw: string | undefined): DownloadEntry[] {
  return parseJsonArray(raw)
    .map((entry) => ({
      name: String(entry.name ?? ""),
      size: Number(entry.size ?? 0),
      mtimeMs: Number(entry.mtime ?? 0),
      playable: entry.playable === true,
    }))
    .filter((entry) => entry.name);
}

function parseAndroidActiveList(raw: string | undefined): RawActiveDownload[] {
  return parseJsonArray(raw)
    .map((entry) => ({
      id: String(entry.id ?? ""),
      name: String(entry.name ?? ""),
      receivedBytes: Number(entry.receivedBytes ?? 0),
      totalBytes: Number(entry.totalBytes ?? 0),
      state: (entry.state as ActiveDownloadState) ?? "progressing",
    }))
    .filter((entry) => entry.id);
}

/** Downloaded files on this device, playable in-app where the platform allows it,
 *  plus live progress for anything still downloading. */
export function useNativeDownloads() {
  const [platform] = useState<DownloadsPlatform>(() =>
    isElectronApp() ? "windows" : isAndroidApp() ? "android" : null,
  );
  const [folder, setFolder] = useState("");
  const [files, setFiles] = useState<DownloadEntry[]>([]);
  const [active, setActive] = useState<ActiveDownload[]>([]);
  const [loading, setLoading] = useState(true);
  const lastSample = useRef(new Map<string, { bytes: number; at: number; bytesPerSecond: number }>());

  const sampleSpeed = useCallback((raw: RawActiveDownload[]): ActiveDownload[] => {
    const now = Date.now();
    const canPause = platform === "windows";
    return raw.map((entry) => {
      const prev = lastSample.current.get(entry.id);
      let bytesPerSecond = 0;
      if (prev && entry.state === "progressing") {
        const elapsed = (now - prev.at) / 1000;
        // Below ~0.5s a rounding blip (or a dev-mode double effect firing back to
        // back) turns a tiny/near-zero denominator into a wildly inflated speed;
        // just keep the last good sample instead of overwriting it with noise.
        if (elapsed >= 0.5) {
          bytesPerSecond = Math.max(0, (entry.receivedBytes - prev.bytes) / elapsed);
          lastSample.current.set(entry.id, { bytes: entry.receivedBytes, at: now, bytesPerSecond });
        } else {
          bytesPerSecond = prev.bytesPerSecond;
        }
      } else {
        lastSample.current.set(entry.id, { bytes: entry.receivedBytes, at: now, bytesPerSecond: 0 });
      }
      const remaining = entry.totalBytes - entry.receivedBytes;
      const etaSeconds = bytesPerSecond > 0 && remaining > 0 ? remaining / bytesPerSecond : null;
      return { ...entry, bytesPerSecond, etaSeconds, canPause };
    });
  }, [platform]);

  const refreshFiles = useCallback(async () => {
    const electron = electronBridge();
    if (electron) {
      const [currentFolder, list] = await Promise.all([electron.getFolder(), electron.list()]);
      setFolder(currentFolder);
      setFiles(list);
      return;
    }
    const android = androidBridge();
    if (android) {
      setFolder(android.getDownloadFolderName?.() ?? "WatchWave");
      setFiles(parseAndroidList(android.listDownloads?.()));
      return;
    }
    setFiles([]);
  }, []);

  const refreshActive = useCallback(async () => {
    const electron = electronBridge();
    if (electron) {
      setActive(sampleSpeed(await electron.active()));
      return;
    }
    const android = androidBridge();
    if (android) {
      setActive(sampleSpeed(parseAndroidActiveList(android.listActiveDownloads?.())));
      return;
    }
    setActive([]);
  }, [sampleSpeed]);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      await Promise.all([refreshFiles(), refreshActive()]);
    } finally {
      setLoading(false);
    }
  }, [refreshFiles, refreshActive]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // Poll active downloads while any exist, so progress/speed update live; refresh
  // the finished-files list too once something completes, so it appears there.
  useEffect(() => {
    if (platform === null || active.length === 0) return;
    const timer = setInterval(() => {
      void refreshActive();
      if (active.some((entry) => entry.state === "completed" || entry.state === "cancelled")) {
        void refreshFiles();
      }
    }, 1000);
    return () => clearInterval(timer);
  }, [platform, active, refreshActive, refreshFiles]);

  const chooseFolder = useCallback(async () => {
    const electron = electronBridge();
    if (!electron) return;
    await electron.chooseFolder();
    await refreshFiles();
  }, [refreshFiles]);

  const renameAndroidFolder = useCallback(
    (name: string) => {
      androidBridge()?.setDownloadFolderName?.(name);
      void refreshFiles();
    },
    [refreshFiles],
  );

  const remove = useCallback(
    async (name: string) => {
      const electron = electronBridge();
      if (electron) await electron.delete(name);
      else androidBridge()?.deleteDownload?.(name);
      await refreshFiles();
    },
    [refreshFiles],
  );

  const reveal = useCallback((name: string) => {
    const electron = electronBridge();
    if (electron) void electron.reveal(name);
    else androidBridge()?.revealDownload?.(name);
  }, []);

  const playUrl = useCallback((name: string): string | null => {
    const electron = electronBridge();
    if (electron) return electron.playUrl(name);
    if (isAndroidApp()) return `/__ww_downloads__/${encodeURIComponent(name)}`;
    return null;
  }, []);

  const pauseActive = useCallback(
    async (id: string) => {
      await electronBridge()?.pause(id);
      await refreshActive();
    },
    [refreshActive],
  );

  const resumeActive = useCallback(
    async (id: string) => {
      await electronBridge()?.resume(id);
      await refreshActive();
    },
    [refreshActive],
  );

  const cancelActive = useCallback(
    async (id: string) => {
      const electron = electronBridge();
      if (electron) await electron.cancel(id);
      else androidBridge()?.cancelActiveDownload?.(id);
      await refreshActive();
    },
    [refreshActive],
  );

  return {
    platform,
    folder,
    files,
    active,
    loading,
    refresh,
    chooseFolder,
    renameAndroidFolder,
    remove,
    reveal,
    playUrl,
    pauseActive,
    resumeActive,
    cancelActive,
  };
}
