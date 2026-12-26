// =============================================================
// electron/updater.ts — checks GitHub Releases for a newer WatchWave
// build and installs it on quit, the same way the Android app auto-updates.
// =============================================================

import { app, ipcMain, BrowserWindow } from "electron";
import { autoUpdater } from "electron-updater";
import { isDevelopment } from "./config";
import { IPC, UpdateInfo } from "./types";

export function start(win: BrowserWindow | null): void {
  if (isDevelopment) return;

  const send = (channel: string, payload: UpdateInfo) => {
    if (win && !win.isDestroyed() && !win.webContents.isDestroyed()) {
      win.webContents.send(channel, payload);
    }
  };

  autoUpdater.autoDownload = true;
  // Our "2.2.7-10" build version turns prereleases on by default, which only
  // accepts semver tags and so skips every "2.2.7.N" release. Use "latest".
  autoUpdater.allowPrerelease = false;
  autoUpdater.autoInstallOnAppQuit = true;
  // A page-painted prompt (below, via preload) rather than electron-updater's
  // own silent OS notification, which is too easy to miss.
  autoUpdater.on("update-available", (info) =>
    send(IPC.updateAvailable, { version: info.version }),
  );
  autoUpdater.on("update-downloaded", (info) =>
    send(IPC.updateDownloaded, { version: info.version }),
  );
  ipcMain.handle(IPC.updateInstall, () => {
    autoUpdater.quitAndInstall();
  });

  autoUpdater.checkForUpdates().catch(() => {
    // No network, no release yet, or rate-limited — just skip this check.
  });
}
