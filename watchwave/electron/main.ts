// =============================================================
// electron/main.ts — WatchWave Desktop main process.
//
// A native shell around the hosted WatchWave website. No website source is
// bundled; the page is loaded from WATCHWAVE_URL (default https://watchwave.pro).
// =============================================================

import {
  app,
  BrowserWindow,
  globalShortcut,
  ipcMain,
  Menu,
  net,
  session,
  shell,
  IpcMainInvokeEvent,
  IpcMainEvent,
} from "electron";
import fs from "node:fs";
import path from "node:path";
import {
  APP_URL,
  DEV_URL,
  isAllowedAppUrl,
  isDevelopment,
  TARGET_URL,
  titlebarDragCss,
  TITLEBAR_HEIGHT,
} from "./config";
import * as updater from "./updater";

/**
 * Pages without the website navbar (auth wall, legal pages) have no drag
 * region at all, which makes the borderless window impossible to move. This
 * script keeps a slim drag strip across the top of such pages — stopping
 * short of the right edge so the caption buttons and page buttons there stay
 * clickable — and hides it whenever the real navbar is present.
 */
const DRAG_STRIP_JS = `(() => {
  if (window.__wwDragStrip) return "already";
  window.__wwDragStrip = true;
  const STRIP_ID = "ww-drag-strip";
  const sync = () => {
    // Hide while real content owns the top edge: fullscreen and the player
    // overlay. Everywhere else the strip is the window's drag handle — it
    // sits above modals too, so the window stays movable on any page.
    const blocked =
      !!document.fullscreenElement ||
      (document.body && document.body.hasAttribute("data-player-open"));
    let strip = document.getElementById(STRIP_ID);
    if (!strip) {
      strip = document.createElement("div");
      strip.id = STRIP_ID;
      strip.setAttribute("aria-hidden", "true");
      strip.style.cssText =
        "position:fixed;top:0;left:0;right:160px;height:${TITLEBAR_HEIGHT}px;" +
        "z-index:2147483000;-webkit-app-region:drag;";
      document.documentElement.appendChild(strip);
    }
    strip.style.display = blocked ? "none" : "block";
  };
  sync();
  setInterval(sync, 1000);
  return "installed";
})()`;
import * as downloads from "./downloads";
import { MediaController } from "./media";
import { enterPip, exitPip, getPipStatus, togglePip } from "./pip";
import { PresenceManager } from "./presence";
import { ShortcutManager } from "./shortcuts";
import {
  DEFAULT_WINDOW_STATE,
  ensureWindowOnScreen,
  flushWindowState,
  loadWindowState,
  saveWindowState,
  WindowState,
} from "./storage";
import { statusPageHtml, StatusKind } from "./status";
import { IPC, PresencePayload, PresenceStatus } from "./types";

const MIN_WIDTH = 960;
const MIN_HEIGHT = 600;
const THEME_BACKGROUND = "#0b0b0f";

// Must run before the app's "ready" event.
downloads.registerPlaybackSchemePrivileges();

/** Window icon; harmless when absent (packaged builds use the exe icon). */
function windowIcon(): string | undefined {
  const candidate = path.join(app.getAppPath(), "build", "icon.png");
  try {
    return fs.existsSync(candidate) ? candidate : undefined;
  } catch {
    return undefined;
  }
}

let mainWindow: BrowserWindow | null = null;

// `screen` is unavailable before app ready, so state is read in whenReady().
let storedState: WindowState = { ...DEFAULT_WINDOW_STATE };
let cleanedUp = false;

const presence = new PresenceManager();
// Default RPC: always on, anonymous on live TV + sports so it never reveals
// what someone is watching, and never timeouts so idle clearing can't hide it.
presence.update({
  details: "Browsing on WatchWave",
  state: "Idle",
  anonymous: true,
});

const media = new MediaController(() => mainWindow);
const shortcuts = new ShortcutManager((action) => handleShortcut(action));

// ── Single instance ─────────────────────────────────────────────────────────
const hasLock = app.requestSingleInstanceLock();
if (!hasLock) {
  app.quit();
}

function isTrustedMainSender(event: IpcMainInvokeEvent | IpcMainEvent): boolean {
  if (!mainWindow || mainWindow.isDestroyed()) return false;
  if (event.sender !== mainWindow.webContents) return false;
  return isAllowedAppUrl(event.senderFrame?.url ?? "");
}

function handle(
  channel: string,
  handler: (...args: any[]) => unknown,
  trusted: (event: IpcMainInvokeEvent | IpcMainEvent) => boolean = isTrustedMainSender,
): void {
  ipcMain.handle(channel, async (event: IpcMainInvokeEvent, ...args: any[]) => {
    if (!trusted(event)) throw new Error("Unauthorized IPC sender.");
    return handler(...args);
  });
}

function listen(
  channel: string,
  handler: (...args: any[]) => void,
  trusted: (event: IpcMainInvokeEvent | IpcMainEvent) => boolean = isTrustedMainSender,
): void {
  ipcMain.on(channel, (event: IpcMainEvent, ...args: any[]) => {
    if (!trusted(event)) return;
    handler(...args);
  });
}

// ── Window ──────────────────────────────────────────────────────────────────
function persistWindowState(win: BrowserWindow): void {
  if (win.isDestroyed()) return;
  const bounds = win.getNormalBounds();
  storedState = {
    width: bounds.width,
    height: bounds.height,
    x: bounds.x,
    y: bounds.y,
    maximized: win.isMaximized(),
  };
  saveWindowState(storedState);
}

function createMainWindow(): BrowserWindow {
  const bounds = ensureWindowOnScreen(storedState);
  const win = new BrowserWindow({
    ...bounds,
    minWidth: MIN_WIDTH,
    minHeight: MIN_HEIGHT,
    show: false,
    title: "WatchWave",
    backgroundColor: THEME_BACKGROUND,
    icon: windowIcon(),
    autoHideMenuBar: true,
    // Borderless: the page theme runs into the title bar. Native caption
    // buttons stay, drawn over a matching backdrop.
    ...(process.platform === "win32"
      ? {
          titleBarStyle: "hidden" as const,
          titleBarOverlay: {
            // Fully transparent: the page paints the strip, so the buttons sit
            // on the site's own background instead of a solid block. The
            // navbar is pushed below this strip via injected CSS.
            color: "#00000000",
            symbolColor: "#f4f4f5",
            height: TITLEBAR_HEIGHT,
          },
        }
      : process.platform === "darwin"
        ? { titleBarStyle: "hiddenInset" as const }
        : {}),
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      spellcheck: false,
      // Media app: keep rAF/timers running when the window is partially
      // covered — the live-TV scroll PiP and presence tracker depend on them.
      backgroundThrottling: false,
    },
  });
  mainWindow = win;
  if (storedState.maximized) win.maximize();

  win.once("ready-to-show", () => {
    if (!win.isDestroyed()) win.show();
    win.webContents.send(IPC.appReady);
  });

  win.on("page-title-updated", (event) => {
    event.preventDefault();
    win.setTitle("WatchWave");
  });

  // The player registers a beforeunload guard; without this the close button
  // would silently do nothing while a video is playing.
  win.webContents.on("will-prevent-unload", (event) => {
    event.preventDefault();
  });

  win.on("resize", () => persistWindowState(win));
  win.on("move", () => persistWindowState(win));
  win.on("maximize", () => persistWindowState(win));
  win.on("unmaximize", () => persistWindowState(win));
  win.on("close", () => {
    persistWindowState(win);
    flushWindowState(storedState);
    presence.clear();
  });
  win.on("closed", () => {
    if (mainWindow === win) mainWindow = null;
  });

  // External links open in the system browser; same-origin stays inside.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (isAllowedAppUrl(url)) {
      void win.loadURL(url);
      return { action: "deny" };
    }
    openExternalSafe(url);
    return { action: "deny" };
  });

  win.webContents.on("will-navigate", (event, url) => {
    if (isAllowedAppUrl(url)) return;
    event.preventDefault();
    openExternalSafe(url);
  });

  win.webContents.on("will-attach-webview", (event) => {
    event.preventDefault();
  });

  // Make the website navbar the window's drag region (Windows only — macOS
  // uses hiddenInset and Linux has native decorations). The CSS reserves
  // space at the navbar's right end for the caption buttons.
  const injectTitlebarCss = () => {
    if (process.platform !== "win32") return;
    void win.webContents.insertCSS(titlebarDragCss()).catch(() => undefined);
    void win.webContents.executeJavaScript(DRAG_STRIP_JS, true).catch(() => undefined);
  };
  win.webContents.on("dom-ready", injectTitlebarCss);
  win.webContents.on("did-finish-load", injectTitlebarCss);

  let rendererRecoveries = 0;
  win.webContents.on("render-process-gone", (_event, details) => {
    if (details.reason === "clean-exit" || details.reason === "killed") return;
    if (rendererRecoveries >= 2) {
      showStatusPage(win, net.isOnline() ? "error" : "offline");
      return;
    }
    rendererRecoveries += 1;
    setTimeout(() => {
      if (!win.isDestroyed()) void win.loadURL(TARGET_URL);
    }, 800 * rendererRecoveries);
  });

  let loadRetries = 0;
  // A successful page load clears the retry budget, so a later navigation
  // failure starts fresh instead of jumping straight to the status screen.
  win.webContents.on("did-finish-load", () => {
    loadRetries = 0;
  });
  win.webContents.on(
    "did-fail-load",
    (_event, errorCode, _errorDescription, _validatedUrl, isMainFrame) => {
      if (!isMainFrame || errorCode === -3) return;
      if (loadRetries < 2) {
        loadRetries += 1;
        setTimeout(() => {
          if (!win.isDestroyed()) void win.loadURL(TARGET_URL);
        }, 1500 * loadRetries);
        return;
      }
      showStatusPage(win, isOfflineFailure(errorCode) ? "offline" : "error");
    },
  );

  void loadApp(win);
  return win;
}

/** Chromium net errors that mean the machine has no usable connection. */
const OFFLINE_ERROR_CODES = new Set([
  -7, // ERR_TIMED_OUT
  -21, // ERR_NETWORK_CHANGED
  -100, // ERR_CONNECTION_CLOSED
  -101, // ERR_CONNECTION_RESET
  -102, // ERR_CONNECTION_REFUSED
  -105, // ERR_NAME_NOT_RESOLVED
  -106, // ERR_INTERNET_DISCONNECTED
  -109, // ERR_ADDRESS_UNREACHABLE
  -118, // ERR_CONNECTION_TIMED_OUT
  -130, // ERR_PROXY_CONNECTION_FAILED
]);

function isOfflineFailure(errorCode: number): boolean {
  if (!net.isOnline()) return true;
  return OFFLINE_ERROR_CODES.has(errorCode);
}

/**
 * Paints the shell's own status screen. Used when the failed navigation left
 * no website document to overlay, so the view must own the whole window.
 */
function showStatusPage(win: BrowserWindow, kind: StatusKind): void {
  if (win.isDestroyed()) return;
  const html = statusPageHtml(kind, TARGET_URL);
  void win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`).catch(() => undefined);
}

function openExternalSafe(raw: string): void {
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:" && url.protocol !== "http:") return;
    void shell.openExternal(url.toString());
  } catch {
    // ignore malformed URLs
  }
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitForServer(url: string, timeoutMs = 60_000): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(url, {
        method: "GET",
        signal: AbortSignal.timeout(2500),
      });
      if (response.ok) return true;
    } catch {
      // server not up yet
    }
    await wait(1000);
  }
  return false;
}

async function loadApp(win: BrowserWindow): Promise<void> {
  if (isDevelopment) {
    const ready = await waitForServer(DEV_URL);
    if (!ready) {
      // No website document exists to host the shell UI, so let the status
      // page fill the whole window — never a native dialog or extra window.
      showStatusPage(win, "error");
      return;
    }
  }
  if (win.isDestroyed()) return;
  try {
    await win.loadURL(TARGET_URL);
  } catch {
    // did-fail-load already reports the failure
  }
}

// ── Shortcuts ───────────────────────────────────────────────────────────────
function handleShortcut(action: string): void {
  const win = mainWindow;
  if (!win || win.isDestroyed()) return;
  switch (action) {
    case "toggle-fullscreen":
      win.setFullScreen(!win.isFullScreen());
      break;
    case "toggle-window":
      if (win.isVisible() && win.isFocused()) {
        win.hide();
      } else {
        win.show();
        win.focus();
      }
      break;
    case "toggle-pip":
      void togglePip(win);
      break;
    case "play-pause":
      void media.handle("toggle-playback");
      break;
    case "volume-up":
      void media.handle("volume-up");
      break;
    case "volume-down":
      void media.handle("volume-down");
      break;
    default:
      break;
  }
  if (!win.webContents.isDestroyed()) {
    win.webContents.send(IPC.shortcutsCommand, action);
  }
}

// ── IPC registration ────────────────────────────────────────────────────────
function registerIpc(): void {
  listen(IPC.presenceUpdate, (payload: PresencePayload) => {
    presence.update(payload);
  });
  listen(IPC.presenceClear, () => presence.clear());
  handle(IPC.presenceGetStatus, () => presence.getStatus());
  handle(
    IPC.presencePatch,
    (event, patch: Parameters<typeof presence.patch>[0]) => {
      presence.patch(patch);
      return true;
    },
  );

  handle(IPC.mediaPlay, () => media.handle("play"));
  handle(IPC.mediaPause, () => media.handle("pause"));
  handle(IPC.mediaToggle, () => media.handle("toggle-playback"));
  handle(IPC.mediaPrevious, () => media.handle("previous"));
  handle(IPC.mediaNext, () => media.handle("next"));
  handle(IPC.mediaVolumeUp, () => media.handle("volume-up"));
  handle(IPC.mediaVolumeDown, () => media.handle("volume-down"));
  listen(IPC.mediaRegister, () => media.registerBridge());

  handle(IPC.shortcutsList, () => shortcuts.list());

  handle(IPC.pipEnter, () => enterPip(mainWindow));
  handle(IPC.pipExit, () => exitPip(mainWindow));
  handle(IPC.pipToggle, () => togglePip(mainWindow));
  handle(IPC.pipStatus, () => getPipStatus(mainWindow));

  // Synchronous: the preload asks for the titlebar CSS before first paint so
  // the navbar offset and drag regions never flash in late.
  ipcMain.on(IPC.chromeCss, (event: IpcMainEvent) => {
    if (!isTrustedMainSender(event)) {
      event.returnValue = "";
      return;
    }
    event.returnValue = process.platform === "win32" ? titlebarDragCss() : "";
  });

  handle(IPC.appInfo, () => ({
    version: app.getVersion(),
    appUrl: APP_URL,
    platform: process.platform,
    packaged: app.isPackaged,
  }));

  handle(IPC.downloadsGetFolder, () => downloads.getDownloadsFolder());
  handle(IPC.downloadsChooseFolder, () => downloads.chooseDownloadsFolder(mainWindow));
  handle(IPC.downloadsList, () => downloads.listDownloads());
  handle(IPC.downloadsReveal, (name: string) => downloads.revealDownload(name));
  handle(IPC.downloadsDelete, (name: string) => downloads.deleteDownload(name));
  handle(IPC.downloadsActive, () => downloads.listActiveDownloads());
  handle(IPC.downloadsPause, (id: string) => downloads.pauseDownload(id));
  handle(IPC.downloadsResume, (id: string) => downloads.resumeDownload(id));
  handle(IPC.downloadsCancel, (id: string) => downloads.cancelDownload(id));

  // The error dialog's "Try again" button lands here: reload the app URL.
  listen(IPC.appRetry, () => {
    const win = mainWindow;
    if (!win || win.isDestroyed() || win.webContents.isDestroyed()) return;
    void loadApp(win);
  });
}

// ── App lifecycle ───────────────────────────────────────────────────────────
app.setAppUserModelId("pro.watchwave.desktop");

if (hasLock) {
  app.on("second-instance", () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  });

  app.on("web-contents-created", (_event, contents) => {
    contents.on("will-attach-webview", (event) => event.preventDefault());
  });

  app.whenReady().then(() => {
    Menu.setApplicationMenu(null);
    const allowedPermissions = new Set(["fullscreen", "clipboard-sanitized-write"]);
    session.defaultSession.setPermissionRequestHandler((contents, permission, callback) => {
      callback(isAllowedAppUrl(contents.getURL()) && allowedPermissions.has(permission));
    });
    session.defaultSession.setPermissionCheckHandler(
      (_contents, permission, requestingOrigin) => {
        return allowedPermissions.has(permission) && isAllowedAppUrl(requestingOrigin);
      },
    );

    storedState = loadWindowState();
    downloads.loadDownloadsSettings();
    downloads.registerPlaybackProtocol();
    downloads.registerDownloadInterception(session.defaultSession);
    registerIpc();
    presence.onStatus((status) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send(IPC.presenceStatus, status);
      }
    });
    // Connect while the app runs so the Discord row can show the real state
    // instead of "not running" until the first activity is sent.
    presence.start();
    // Apply the desktop default the moment Discord is ready so the first
    // activity is anonymous on live/sports and never idle-timed.
    const removeOnReady = presence.onStatus((status: PresenceStatus) => {
      if (status.connected) {
        presence.patch({
          anonymous: true,
          alwaysAnonymousLiveSports: true,
          idleTimeoutMinutes: 0,
        });
        removeOnReady();
      }
    });
    void removeOnReady;

    createMainWindow();
    shortcuts.registerAll();
    media.registerMediaKeys();
    updater.start();

    app.on("activate", () => {
      if (!mainWindow) createMainWindow();
    });
  });
}

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});

app.on("before-quit", () => {
  if (cleanedUp) return;
  cleanedUp = true;
  shortcuts.unregisterAll();
  media.dispose();
  presence.clear();
  void presence.destroy();
  flushWindowState(storedState);
});

// Ensure OS media keys are released if the app is killed abruptly.
app.on("will-quit", () => {
  try {
    globalShortcut.unregisterAll();
  } catch {
    // ignore
  }
});
