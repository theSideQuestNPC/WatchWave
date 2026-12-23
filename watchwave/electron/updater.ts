// =============================================================
// electron/updater.ts — checks GitHub Releases for a newer WatchWave
// build and installs it on quit, the same way the Android app auto-updates.
// =============================================================

import { app } from "electron";
import { autoUpdater } from "electron-updater";
import { isDevelopment } from "./config";

export function start(): void {
  if (isDevelopment) return;

  // electron-updater requires the app's own version to be valid semver, but
  // our version string follows Android's "2.2.7.N" scheme instead. Present
  // the dash form (the same one `npm run dist` briefly sets in package.json
  // to build latest.yml) just for the one read electron-updater's
  // constructor does, so comparisons line up without changing the real
  // app.getVersion() other code (Discord presence, the title bar) relies on.
  const realGetVersion = app.getVersion.bind(app);
  app.getVersion = () => realGetVersion().replace(/\.(\d+)$/, "-$1");
  try {
    autoUpdater.autoDownload = true;
    autoUpdater.autoInstallOnAppQuit = true;
    autoUpdater.checkForUpdatesAndNotify().catch(() => {
      // No network, no release yet, or rate-limited — just skip this check.
    });
  } finally {
    app.getVersion = realGetVersion;
  }
}
