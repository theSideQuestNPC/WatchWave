// Unified "where did my downloads go, and can I play them here" hook for the
// two native shells. The website itself has no filesystem access and no
// page-level awareness of being inside either shell, so detection is a
// capability check (does window.watchwave/window.Android exist), the same
// pattern src/lib/playerPreferences.ts already uses for Android.
import { useCallback, useEffect, useState } from "react";
import { isAndroidApp } from "@/lib/playerPreferences";

export interface DownloadEntry {
  name: string;
  size: number;
  mtimeMs: number;
  playable: boolean;
}

interface ElectronDownloadsBridge {
  getFolder: () => Promise<string>;
  chooseFolder: () => Promise<string>;
  list: () => Promise<DownloadEntry[]>;
  reveal: (name: string) => Promise<void>;
  delete: (name: string) => Promise<boolean>;
  playUrl: (name: string) => string;
}

interface AndroidDownloadsBridge {
  getDownloadFolderName?: () => string;
  setDownloadFolderName?: (name: string) => void;
  listDownloads?: () => string;
  deleteDownload?: (name: string) => boolean;
  revealDownload?: (name: string) => void;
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

function parseAndroidList(raw: string | undefined): DownloadEntry[] {
  try {
    const parsed: unknown = JSON.parse(raw ?? "[]");
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((entry): entry is Record<string, unknown> => !!entry && typeof entry === "object")
      .map((entry) => ({
        name: String(entry.name ?? ""),
        size: Number(entry.size ?? 0),
        mtimeMs: Number(entry.mtime ?? 0),
        playable: entry.playable === true,
      }))
      .filter((entry) => entry.name);
  } catch {
    return [];
  }
}

/** Downloaded files on this device, playable in-app where the platform allows it. */
export function useNativeDownloads() {
  const [platform] = useState<DownloadsPlatform>(() =>
    isElectronApp() ? "windows" : isAndroidApp() ? "android" : null,
  );
  const [folder, setFolder] = useState("");
  const [files, setFiles] = useState<DownloadEntry[]>([]);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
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
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const chooseFolder = useCallback(async () => {
    const electron = electronBridge();
    if (!electron) return;
    await electron.chooseFolder();
    await refresh();
  }, [refresh]);

  const renameAndroidFolder = useCallback(
    (name: string) => {
      androidBridge()?.setDownloadFolderName?.(name);
      void refresh();
    },
    [refresh],
  );

  const remove = useCallback(
    async (name: string) => {
      const electron = electronBridge();
      if (electron) await electron.delete(name);
      else androidBridge()?.deleteDownload?.(name);
      await refresh();
    },
    [refresh],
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

  return {
    platform,
    folder,
    files,
    loading,
    refresh,
    chooseFolder,
    renameAndroidFolder,
    remove,
    reveal,
    playUrl,
  };
}
