"use strict";
// =============================================================
// electron/main.ts — WatchWave Desktop main process.
//
// A native shell around the hosted WatchWave website. No website source is
// bundled; the page is loaded from WATCHWAVE_URL (default https://watchwave.pro).
// =============================================================
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const electron_1 = require("electron");
const node_fs_1 = __importDefault(require("node:fs"));
const node_path_1 = __importDefault(require("node:path"));
const config_1 = require("./config");
const media_1 = require("./media");
const pip_1 = require("./pip");
const presence_1 = require("./presence");
const shortcuts_1 = require("./shortcuts");
const storage_1 = require("./storage");
const types_1 = require("./types");
const updater_1 = require("./updater");
const MIN_WIDTH = 960;
const MIN_HEIGHT = 600;
const THEME_BACKGROUND = "#0b0b0f";
/** Window icon; harmless when absent (packaged builds use the exe icon). */
function windowIcon() {
    const candidate = node_path_1.default.join(__dirname, "..", "..", "build", "icon.png");
    try {
        return node_fs_1.default.existsSync(candidate) ? candidate : undefined;
    }
    catch {
        return undefined;
    }
}
let mainWindow = null;
let updateWindow = null;
// `screen` is unavailable before app ready, so state is read in whenReady().
let storedState = { ...storage_1.DEFAULT_WINDOW_STATE };
let cleanedUp = false;
const presence = new presence_1.PresenceManager();
const updater = new updater_1.UpdateManager();
const media = new media_1.MediaController(() => mainWindow);
const shortcuts = new shortcuts_1.ShortcutManager((action) => handleShortcut(action));
const announcedUpdates = new Set();
// ── Single instance ─────────────────────────────────────────────────────────
const hasLock = electron_1.app.requestSingleInstanceLock();
if (!hasLock) {
    electron_1.app.quit();
}
function isTrustedMainSender(event) {
    if (!mainWindow || mainWindow.isDestroyed())
        return false;
    if (event.sender !== mainWindow.webContents)
        return false;
    return (0, config_1.isAllowedAppUrl)(event.senderFrame?.url ?? "");
}
function isTrustedUpdateSender(event) {
    if (!updateWindow || updateWindow.isDestroyed())
        return false;
    if (event.sender !== updateWindow.webContents)
        return false;
    return (event.senderFrame?.url ?? "").startsWith("file://");
}
function handle(channel, handler, trusted = isTrustedMainSender) {
    electron_1.ipcMain.handle(channel, async (event, ...args) => {
        if (!trusted(event))
            throw new Error("Unauthorized IPC sender.");
        return handler(...args);
    });
}
function listen(channel, handler, trusted = isTrustedMainSender) {
    electron_1.ipcMain.on(channel, (event, ...args) => {
        if (!trusted(event))
            return;
        handler(...args);
    });
}
// ── Window ──────────────────────────────────────────────────────────────────
function persistWindowState(win) {
    if (win.isDestroyed())
        return;
    const bounds = win.getNormalBounds();
    storedState = {
        width: bounds.width,
        height: bounds.height,
        x: bounds.x,
        y: bounds.y,
        maximized: win.isMaximized(),
    };
    (0, storage_1.saveWindowState)(storedState);
}
function createMainWindow() {
    const bounds = (0, storage_1.ensureWindowOnScreen)(storedState);
    const win = new electron_1.BrowserWindow({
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
                titleBarStyle: "hidden",
                titleBarOverlay: {
                    // Fully transparent: the page paints the strip, so the buttons sit
                    // on the site's own background instead of a solid block.
                    color: "#00000000",
                    symbolColor: "#f4f4f5",
                    height: 30,
                },
            }
            : process.platform === "darwin"
                ? { titleBarStyle: "hiddenInset" }
                : {}),
        webPreferences: {
            preload: node_path_1.default.join(__dirname, "preload.js"),
            contextIsolation: true,
            nodeIntegration: false,
            sandbox: true,
            webSecurity: true,
            allowRunningInsecureContent: false,
            spellcheck: false,
        },
    });
    mainWindow = win;
    if (storedState.maximized)
        win.maximize();
    win.once("ready-to-show", () => {
        if (!win.isDestroyed())
            win.show();
        // Send ready event to preload to hide loader
        win.webContents.send("app-ready");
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
        (0, storage_1.flushWindowState)(storedState);
        presence.clear();
    });
    win.on("closed", () => {
        if (mainWindow === win)
            mainWindow = null;
    });
    // External links open in the system browser; same-origin stays inside.
    win.webContents.setWindowOpenHandler(({ url }) => {
        if ((0, config_1.isAllowedAppUrl)(url)) {
            void win.loadURL(url);
            return { action: "deny" };
        }
        openExternalSafe(url);
        return { action: "deny" };
    });
    win.webContents.on("will-navigate", (event, url) => {
        if ((0, config_1.isAllowedAppUrl)(url))
            return;
        event.preventDefault();
        openExternalSafe(url);
    });
    win.webContents.on("will-attach-webview", (event) => {
        event.preventDefault();
    });
    let rendererRecoveries = 0;
    win.webContents.on("render-process-gone", (_event, details) => {
        if (details.reason === "clean-exit" || details.reason === "killed")
            return;
        if (rendererRecoveries >= 2)
            return;
        rendererRecoveries += 1;
        setTimeout(() => {
            if (!win.isDestroyed())
                void win.loadURL(config_1.TARGET_URL);
        }, 800 * rendererRecoveries);
    });
    let loadRetries = 0;
    win.webContents.on("did-fail-load", (_event, errorCode, errorDescription, validatedUrl, isMainFrame) => {
        if (!isMainFrame || errorCode === -3)
            return;
        if (loadRetries < 2) {
            loadRetries += 1;
            setTimeout(() => {
                if (!win.isDestroyed())
                    void win.loadURL(config_1.TARGET_URL);
            }, 1500 * loadRetries);
            return;
        }
        // Send error to renderer to show in-app error dialog
        win.webContents.send("app-error", {
            title: "Load Failed",
            message: `The WatchWave website could not be loaded.\n\n${validatedUrl || config_1.TARGET_URL}\n${errorDescription} (${errorCode})`,
        });
    });
    void loadApp(win);
    return win;
}
function openExternalSafe(raw) {
    try {
        const url = new URL(raw);
        if (url.protocol !== "https:" && url.protocol !== "http:")
            return;
        void electron_1.shell.openExternal(url.toString());
    }
    catch {
        // ignore malformed URLs
    }
}
function wait(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}
async function waitForServer(url, timeoutMs = 60_000) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
        try {
            const response = await fetch(url, {
                method: "GET",
                signal: AbortSignal.timeout(2500),
            });
            if (response.ok)
                return true;
        }
        catch {
            // server not up yet
        }
        await wait(1000);
    }
    return false;
}
async function loadApp(win) {
    if (config_1.isDevelopment) {
        const ready = await waitForServer(config_1.DEV_URL);
        if (!ready) {
            // Send error to renderer to show in-app error dialog
            win.webContents.send("app-error", {
                title: "Server Not Reachable",
                message: `The development server is not reachable at ${config_1.DEV_URL}.\n\nStart the website dev server first (npm run dev), or set WATCHWAVE_DEV_URL.`,
            });
            if (!win.isDestroyed())
                win.destroy();
            electron_1.app.quit();
            return;
        }
    }
    if (win.isDestroyed())
        return;
    try {
        await win.loadURL(config_1.TARGET_URL);
    }
    catch {
        // did-fail-load already reports the failure
    }
}
// ── Update window ───────────────────────────────────────────────────────────
function ensureUpdateWindow() {
    if (updateWindow && !updateWindow.isDestroyed())
        return updateWindow;
    const win = new electron_1.BrowserWindow({
        width: 560,
        height: 560,
        minWidth: 480,
        minHeight: 420,
        show: false,
        title: "WatchWave Update",
        backgroundColor: "#101014",
        autoHideMenuBar: true,
        resizable: true,
        minimizable: true,
        maximizable: false,
        fullscreenable: false,
        webPreferences: {
            preload: node_path_1.default.join(__dirname, "preload-update.js"),
            contextIsolation: true,
            nodeIntegration: false,
            sandbox: true,
            webSecurity: true,
            spellcheck: false,
        },
    });
    updateWindow = win;
    win.setMenuBarVisibility(false);
    win.on("closed", () => {
        if (updateWindow === win)
            updateWindow = null;
    });
    win.once("ready-to-show", () => {
        if (win.isDestroyed())
            return;
        win.show();
        win.focus();
        win.webContents.send(types_1.IPC.updateWindowStatus, updater.getSnapshot());
    });
    void win.loadFile(node_path_1.default.join(__dirname, "..", "..", "electron", "update.html"));
    return win;
}
function showUpdateWindow() {
    const win = ensureUpdateWindow();
    if (!win.isVisible())
        win.show();
    win.focus();
}
function broadcastUpdate(snapshot) {
    if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send(types_1.IPC.updatesStatus, snapshot);
        if (snapshot.progress) {
            mainWindow.webContents.send(types_1.IPC.updatesProgress, snapshot.progress);
        }
    }
    if (updateWindow && !updateWindow.isDestroyed()) {
        updateWindow.webContents.send(types_1.IPC.updateWindowStatus, snapshot);
    }
}
function announceUpdate(snapshot) {
    if (!snapshot.updatesSupported)
        return;
    const version = snapshot.availableVersion;
    if (!version)
        return;
    if (snapshot.status === "available" && !announcedUpdates.has(version)) {
        announcedUpdates.add(version);
        showUpdateWindow();
    }
    if (snapshot.status === "downloaded") {
        showUpdateWindow();
    }
}
// ── Shortcuts ───────────────────────────────────────────────────────────────
function handleShortcut(action) {
    const win = mainWindow;
    if (!win || win.isDestroyed())
        return;
    switch (action) {
        case "toggle-fullscreen":
            win.setFullScreen(!win.isFullScreen());
            break;
        case "toggle-window":
            if (win.isVisible() && win.isFocused()) {
                win.hide();
            }
            else {
                win.show();
                win.focus();
            }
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
        win.webContents.send(types_1.IPC.shortcutsCommand, action);
    }
}
// ── IPC registration ────────────────────────────────────────────────────────
function registerIpc() {
    listen(types_1.IPC.presenceUpdate, (payload) => {
        presence.update(payload);
    });
    listen(types_1.IPC.presenceClear, () => presence.clear());
    handle(types_1.IPC.presenceGetStatus, () => presence.getStatus());
    handle(types_1.IPC.updatesCheck, () => updater.checkForUpdates());
    handle(types_1.IPC.updatesDownload, () => updater.downloadUpdate());
    handle(types_1.IPC.updatesInstall, () => updater.installUpdate());
    handle(types_1.IPC.updatesGetState, () => updater.getSnapshot());
    handle(types_1.IPC.mediaPlay, () => media.handle("play"));
    handle(types_1.IPC.mediaPause, () => media.handle("pause"));
    handle(types_1.IPC.mediaToggle, () => media.handle("toggle-playback"));
    handle(types_1.IPC.mediaPrevious, () => media.handle("previous"));
    handle(types_1.IPC.mediaNext, () => media.handle("next"));
    handle(types_1.IPC.mediaVolumeUp, () => media.handle("volume-up"));
    handle(types_1.IPC.mediaVolumeDown, () => media.handle("volume-down"));
    listen(types_1.IPC.mediaRegister, () => media.registerBridge());
    handle(types_1.IPC.shortcutsList, () => shortcuts.list());
    handle(types_1.IPC.pipEnter, () => (0, pip_1.enterPip)(mainWindow));
    handle(types_1.IPC.pipExit, () => (0, pip_1.exitPip)(mainWindow));
    handle(types_1.IPC.pipToggle, () => (0, pip_1.togglePip)(mainWindow));
    handle(types_1.IPC.pipStatus, () => (0, pip_1.getPipStatus)(mainWindow));
    handle(types_1.IPC.appInfo, () => ({
        version: electron_1.app.getVersion(),
        appUrl: config_1.TARGET_URL,
        platform: process.platform,
        packaged: electron_1.app.isPackaged,
    }));
    // Update window channels (separate window, separate guard).
    handle(types_1.IPC.updateWindowGetState, () => updater.getSnapshot(), isTrustedUpdateSender);
    handle(types_1.IPC.updateWindowDownload, () => updater.downloadUpdate(), isTrustedUpdateSender);
    handle(types_1.IPC.updateWindowInstall, () => updater.installUpdate(), isTrustedUpdateSender);
    listen(types_1.IPC.updateWindowClose, () => {
        if (updateWindow && !updateWindow.isDestroyed())
            updateWindow.close();
    }, isTrustedUpdateSender);
}
// ── App lifecycle ───────────────────────────────────────────────────────────
electron_1.app.setAppUserModelId("pro.watchwave.desktop");
electron_1.app.on("second-instance", () => {
    if (!mainWindow)
        return;
    if (mainWindow.isMinimized())
        mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
});
electron_1.app.on("web-contents-created", (_event, contents) => {
    contents.on("will-attach-webview", (event) => event.preventDefault());
});
electron_1.app.whenReady().then(() => {
    electron_1.Menu.setApplicationMenu(null);
    const allowedPermissions = new Set(["fullscreen", "clipboard-sanitized-write"]);
    electron_1.session.defaultSession.setPermissionRequestHandler((contents, permission, callback) => {
        callback((0, config_1.isAllowedAppUrl)(contents.getURL()) && allowedPermissions.has(permission));
    });
    electron_1.session.defaultSession.setPermissionCheckHandler((_contents, permission, requestingOrigin) => {
        return allowedPermissions.has(permission) && (0, config_1.isAllowedAppUrl)(requestingOrigin);
    });
    storedState = (0, storage_1.loadWindowState)();
    registerIpc();
    presence.onStatus((status) => {
        if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send(types_1.IPC.presenceStatus, status);
        }
    });
    // Connect while the app runs so the Discord row can show the real state
    // instead of "not running" until the first activity is sent.
    presence.start();
    updater.onStatus((snapshot) => {
        broadcastUpdate(snapshot);
        announceUpdate(snapshot);
    });
    createMainWindow();
    shortcuts.registerAll();
    media.registerMediaKeys();
    updater.init();
    electron_1.app.on("activate", () => {
        if (!mainWindow)
            createMainWindow();
    });
});
electron_1.app.on("window-all-closed", () => {
    if (process.platform !== "darwin")
        electron_1.app.quit();
});
electron_1.app.on("before-quit", () => {
    if (cleanedUp)
        return;
    cleanedUp = true;
    shortcuts.unregisterAll();
    media.dispose();
    updater.dispose();
    presence.clear();
    void presence.destroy();
    (0, storage_1.flushWindowState)(storedState);
});
