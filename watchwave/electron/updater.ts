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

  // electron-updater requires the app's own version to be valid semver, but
  // our version string follows Android's "2.2.7.N" scheme instead. Present
  // the dash form (the same one `npm run dist` briefly sets in package.json
  // to build latest.yml) just for the one read electron-updater's
  // constructor does, so comparisons line up without changing the real
  // app.getVersion() other code (Discord presence, the title bar) relies on.
  const realGetVersion = app.getVersion.bind(app);
  app.getVersion = () => realGetVersion().replace(/\.(\d+)$/, "-$1");
  try {
    autoUpdater.checkForUpdates().catch(() => {
      // No network, no release yet, or rate-limited — just skip this check.
    });
  } finally {
    app.getVersion = realGetVersion;
  }
}
