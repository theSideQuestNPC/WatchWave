// =============================================================
// electron/updater.ts — checks GitHub Releases for a newer WatchWave
// build and installs it on quit, the same way the Android app auto-updates.
// =============================================================

import { autoUpdater } from "electron-updater";
import { isDevelopment } from "./config";

export function start(): void {
  if (isDevelopment) return;
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.checkForUpdatesAndNotify().catch(() => {
    // No network, no release yet, or rate-limited — just skip this check.
  });
}
