"use strict";
// =============================================================
// electron/preload.ts — the only bridge the page can see.
//
// No ipcRenderer, no Node.js, no filesystem. Every method maps to one
// validated channel handled by the main process.
// =============================================================
Object.defineProperty(exports, "__esModule", { value: true });
const electron_1 = require("electron");
// Sandboxed preloads cannot require local modules, so channel strings are
// inlined here. Keep them in sync with `IPC` in electron/types.ts.
const IPC = {
    presenceUpdate: "presence:update",
    presenceClear: "presence:clear",
    presenceStatus: "presence:status",
    presenceGetStatus: "presence:get-status",
    updatesCheck: "updates:check",
    updatesDownload: "updates:download",
    updatesInstall: "updates:install",
    updatesGetState: "updates:get-state",
    updatesStatus: "updates:status",
    updatesProgress: "updates:progress",
    mediaPlay: "media:play",
    mediaPause: "media:pause",
    mediaToggle: "media:toggle-playback",
    mediaPrevious: "media:previous",
    mediaNext: "media:next",
    mediaVolumeUp: "media:volume-up",
    mediaVolumeDown: "media:volume-down",
    mediaRegister: "media:register",
    mediaCommand: "media:command",
    shortcutsList: "shortcuts:list",
    shortcutsCommand: "shortcuts:command",
    pipEnter: "pip:enter",
    pipExit: "pip:exit",
    pipToggle: "pip:toggle",
    pipStatus: "pip:status",
    appInfo: "app:info",
};
/**
 * Borderless window: make the site's own top bar draggable without touching
 * the page source, and keep every interactive control clickable.
 */
function installTitlebarDrag() {
    if (typeof document === "undefined")
        return;
    const STRIP_HEIGHT = 30;
    // App loader
    const loader = document.createElement("div");
    loader.id = "ww-app-loader";
    loader.style.cssText = `
    position: fixed;
    top: 0;
    left: 0;
    right: 0;
    height: 3px;
    background: linear-gradient(90deg, #5865f2, #5865f2);
    z-index: 999999;
    transform-origin: left;
    animation: ww-loader 1.5s ease-in-out infinite;
  `;
    const style = document.createElement("style");
    style.textContent = `
    @keyframes ww-loader {
      0% { transform: translateX(-100%); }
      50% { transform: translateX(0); }
      100% { transform: translateX(100%); }
    }
    @keyframes ww-loader-fade-out {
      0% { opacity: 1; }
      100% { opacity: 0; }
    }
  `;
    document.head.appendChild(style);
    document.documentElement.appendChild(loader);
    // Hide loader when app is ready
    window.addEventListener("app-ready", () => {
        loader.style.animation = "ww-loader-fade-out 0.3s ease-out forwards";
        setTimeout(() => loader.remove(), 300);
    });
    // Show in-app error dialog
    window.addEventListener("app-error", (event) => {
        const { title, message } = event.detail;
        showInAppError(title, message);
    });
    function showInAppError(title, message) {
        const existing = document.getElementById("ww-error-dialog");
        if (existing)
            existing.remove();
        const dialog = document.createElement("div");
        dialog.id = "ww-error-dialog";
        dialog.style.cssText = `
      position: fixed;
      top: 0;
      left: 0;
      right: 0;
      bottom: 0;
      background: rgba(0, 0, 0, 0.8);
      display: flex;
      align-items: center;
      justify-content: center;
      z-index: 999998;
      padding: 20px;
      animation: ww-fade-in 0.2s ease-out;
    `;
        const content = document.createElement("div");
        content.style.cssText = `
      background: #1e1e1e;
      border: 1px solid #333;
      border-radius: 12px;
      padding: 24px;
      max-width: 400px;
      width: 100%;
      color: #fff;
    `;
        const heading = document.createElement("h3");
        heading.style.cssText = "margin: 0 0 12px 0; font-size: 18px; font-weight: 600;";
        heading.textContent = title;
        const description = document.createElement("p");
        description.style.cssText = "margin: 0 0 20px 0; font-size: 14px; line-height: 1.5; color: #9b9b9b; white-space: pre-wrap;";
        description.textContent = message;
        const closeButton = document.createElement("button");
        closeButton.id = "ww-error-close";
        closeButton.style.cssText = `
        background: #5865f2;
        color: white;
        border: none;
        padding: 10px 20px;
        border-radius: 6px;
        font-size: 14px;
        font-weight: 600;
        cursor: pointer;
        width: 100%;
      `;
        closeButton.textContent = "Close";
        content.append(heading, description, closeButton);
        dialog.appendChild(content);
        document.body.appendChild(dialog);
        const closeBtn = document.getElementById("ww-error-close");
        if (closeBtn) {
            closeBtn.addEventListener("click", () => {
                dialog.style.animation = "ww-fade-out 0.2s ease-in forwards";
                setTimeout(() => dialog.remove(), 200);
            });
        }
        dialog.addEventListener("click", (e) => {
            if (e.target === dialog) {
                dialog.style.animation = "ww-fade-out 0.2s ease-in forwards";
                setTimeout(() => dialog.remove(), 200);
            }
        });
    }
    const errorStyle = document.createElement("style");
    errorStyle.textContent = `
    @keyframes ww-fade-in {
      from { opacity: 0; }
      to { opacity: 1; }
    }
    @keyframes ww-fade-out {
      from { opacity: 1; }
      to { opacity: 0; }
    }
  `;
    document.head.appendChild(errorStyle);
    const strip = () => {
        let node = document.getElementById("ww-titlebar-strip");
        if (!node) {
            node = document.createElement("div");
            node.id = "ww-titlebar-strip";
            node.setAttribute("aria-hidden", "true");
            document.documentElement.appendChild(node);
        }
        return node;
    };
    /** The site's top bar: the header itself, or the widest bar near the top. */
    const findBar = () => {
        const header = document.querySelector("header.wwave-header");
        if (header)
            return header;
        // The header is shifted below the strip once marked, so probe both the very
        // top and the band the nav now occupies.
        for (const y of [8, 40, 60]) {
            let node = document.elementFromPoint(8, y);
            while (node && node !== document.body && node !== document.documentElement) {
                const rect = node.getBoundingClientRect();
                if (rect.top <= y + 2 &&
                    rect.width >= window.innerWidth * 0.9 &&
                    rect.height > 0 &&
                    rect.height <= 160) {
                    return node;
                }
                node = node.parentElement;
            }
        }
        return null;
    };
    /** The modal sheet on screen, if one is open. */
    const openDialog = () => {
        const dialogs = Array.from(document.querySelectorAll('[role="dialog"][aria-modal="true"]'));
        for (const dialog of dialogs) {
            const rect = dialog.getBoundingClientRect();
            const style = getComputedStyle(dialog);
            if (rect.width > 0 &&
                rect.height > 0 &&
                style.display !== "none" &&
                style.visibility !== "hidden" &&
                Number(style.opacity) > 0) {
                return dialog;
            }
        }
        return null;
    };
    /** Controls inside a drag region must stay clickable. */
    const releaseControls = (root) => {
        root
            .querySelectorAll('a, button, input, select, textarea, label, [role="button"], [role="link"], [tabindex]')
            .forEach((el) => el.style.setProperty("-webkit-app-region", "no-drag"));
    };
    const mark = () => {
        const gap = document.getElementById("ww-titlebar-strip");
        // The player is fullscreen; leave its chrome (and no strip) on screen.
        if (document.fullscreenElement) {
            if (gap)
                gap.style.display = "none";
            return;
        }
        const bar = findBar();
        if (!bar)
            return;
        document.documentElement.dataset.wwTitlebar = "1";
        bar.style.setProperty("-webkit-app-region", "drag");
        bar.style.setProperty("--ww-drag", "1");
        bar.style.removeProperty("padding-right");
        // The native caption buttons live in their own strip above the site nav:
        // shift the nav down instead of squeezing its right-hand controls. The
        // fixed/sticky element is usually the <header> around the inner bar.
        const shell = bar.closest("header, nav") ?? bar;
        const shellStyle = getComputedStyle(shell);
        if (shellStyle.position === "fixed" || shellStyle.position === "sticky") {
            shell.style.setProperty("top", `${STRIP_HEIGHT}px`, "important");
        }
        else {
            shell.style.setProperty("margin-top", `${STRIP_HEIGHT}px`, "important");
        }
        // The strip is only a drag handle: transparent so the page itself
        // continues under the window controls (like other desktop apps), never a
        // solid band. Modal sheets need their own top bar clickable, so the strip
        // steps aside while one is open.
        const dialog = openDialog();
        if (dialog) {
            // A sheet covers the strip, so its own top bar becomes the drag handle.
            const dialogHeader = dialog.querySelector(":scope > header") ?? dialog;
            dialogHeader.style.setProperty("-webkit-app-region", "drag");
            releaseControls(dialogHeader);
        }
        const stripEl = strip();
        stripEl.style.cssText = [
            "position:fixed",
            "top:0",
            "left:0",
            "right:0",
            `height:${STRIP_HEIGHT}px`,
            "z-index:2147483000",
            "-webkit-app-region:drag",
            "background:transparent",
            `display:${dialog ? "none" : "block"}`,
        ].join(";");
        releaseControls(bar);
    };
    let timer = null;
    const schedule = () => {
        if (timer)
            clearTimeout(timer);
        timer = setTimeout(mark, 250);
    };
    const addLayoutStyle = () => {
        if (document.getElementById("ww-titlebar-layout"))
            return;
        const style = document.createElement("style");
        style.id = "ww-titlebar-layout";
        // The nav is pushed 30px down for the caption buttons, so the home hero
        // needs that space back plus a gap under the nav. The nav's dark fade is
        // stretched up over that strip too, so it starts at the window's top edge
        // instead of leaving a seam across the title bar.
        style.textContent = `@media (min-width: 640px) {
      html[data-ww-titlebar="1"] .ww-hero-wrap { padding-top: 118px !important; }
      html[data-ww-titlebar="1"] header.wwave-header > div[aria-hidden="true"]:first-child {
        top: -30px !important;
        height: calc(100% + 94px) !important;
      }
    }`;
        (document.head ?? document.documentElement).appendChild(style);
    };
    const boot = () => {
        addLayoutStyle();
        // The site hydrates late and re-renders on navigation, which replaces the
        // bar node, so keep re-applying instead of marking it once.
        [0, 500, 1500, 3000, 6000].forEach((delay) => setTimeout(mark, delay));
        new MutationObserver(schedule).observe(document.body, { childList: true, subtree: true });
        // Sheets animate in and out with CSS only, which emits no DOM mutation;
        // a slow poll keeps the strip and the sheet's own drag bar in sync.
        setInterval(mark, 1500);
    };
    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", boot, { once: true });
    }
    else {
        boot();
    }
    window.addEventListener("popstate", schedule);
    window.addEventListener("hashchange", schedule);
}
const WWD_STORAGE_KEY = "ww_discord_presence_v1";
const WWD_DEFAULTS = {
    enabled: false,
    anonymous: true,
    showPoster: true,
    showEpisodeNumber: true,
    showTime: "elapsed",
    showButton: true,
    hideWhenPausedMinutes: 5,
    alwaysAnonymousLiveSports: true,
    idleTimeoutMinutes: 15,
};
const WWD_PAGE_NAMES = {
    "/": "Home",
    "/movies": "Movies",
    "/tv": "TV Shows",
    "/anime": "Anime",
    "/upcoming": "Upcoming",
    "/search": "Search",
    "/live": "Live TV",
    "/sports": "Sports",
    "/categories": "Categories",
    "/my-list": "My List",
};
/** Discord asset key for the WatchWave artwork uploaded in the dev portal. */
const PRESENCE_LOGO_ASSET = "watchwave_logo";
/** Routes that are always browsing, even while media is playing. */
const WWD_BROWSE_PATHS = new Set(["/", ...Object.keys(WWD_PAGE_NAMES)]);
function wwdNumber(value, fallback, min, max) {
    const number = typeof value === "number" && Number.isFinite(value) ? Math.round(value) : fallback;
    return Math.min(max, Math.max(min, number));
}
function wwdRead() {
    try {
        const raw = window.localStorage.getItem(WWD_STORAGE_KEY);
        if (!raw)
            return { ...WWD_DEFAULTS };
        const saved = JSON.parse(raw);
        const bool = (key) => typeof saved[key] === "boolean" ? saved[key] : Boolean(WWD_DEFAULTS[key]);
        const time = saved.showTime;
        return {
            enabled: bool("enabled"),
            anonymous: bool("anonymous"),
            showPoster: bool("showPoster"),
            showEpisodeNumber: bool("showEpisodeNumber"),
            showTime: time === "off" || time === "elapsed" || time === "remaining" ? time : WWD_DEFAULTS.showTime,
            showButton: bool("showButton"),
            hideWhenPausedMinutes: wwdNumber(saved.hideWhenPausedMinutes, WWD_DEFAULTS.hideWhenPausedMinutes, 0, 240),
            alwaysAnonymousLiveSports: bool("alwaysAnonymousLiveSports"),
            idleTimeoutMinutes: wwdNumber(saved.idleTimeoutMinutes, WWD_DEFAULTS.idleTimeoutMinutes, 0, 240),
        };
    }
    catch {
        return { ...WWD_DEFAULTS };
    }
}
function wwdTitle() {
    return (document.title || "")
        .replace(/\s*[—|-]\s*WatchWave\s*$/i, "")
        .replace(/^WatchWave\s*[—|-]\s*/i, "")
        .trim();
}
function wwdPageName() {
    const path = window.location.pathname.replace(/\/+$/, "") || "/";
    const known = WWD_PAGE_NAMES[path];
    if (known)
        return known;
    const title = wwdTitle();
    return title.length >= 2 ? title.slice(0, 128) : undefined;
}
/** Generic site artwork that must never replace the uploaded logo asset. */
const WWD_GENERIC_IMAGE = /watchwave-share|ww-mark|wlogonobg|favicon|assets\/icon/i;
function wwdIsArtwork(value) {
    return typeof value === "string" && /^https:\/\//i.test(value) && !WWD_GENERIC_IMAGE.test(value);
}
let wwdLastPoster;
/**
 * Artwork for what the user has OPENED — a movie/TV show's details sheet or a
 * sports stream. Everything else is browsing: home rails, movie/TV/anime grids,
 * search, Live TV and the sports schedule keep the uploaded logo, so the image
 * never changes just because the page scrolled or another card loaded.
 */
function wwdPoster() {
    const dialogPoster = document.querySelector('[role="dialog"][aria-modal="true"] [data-presence-poster]')?.getAttribute("data-presence-poster");
    if (wwdIsArtwork(dialogPoster)) {
        wwdLastPoster = dialogPoster;
        return dialogPoster;
    }
    // Playback with the sheet already dismissed: keep the poster we last saw
    // rather than flipping to the logo mid-episode.
    if (document.body.hasAttribute("data-player-open") && wwdLastPoster)
        return wwdLastPoster;
    return undefined;
}
function subscribe(channel, callback) {
    if (typeof callback !== "function")
        return () => undefined;
    const listener = (_event, value) => {
        try {
            callback(value);
        }
        catch {
            // A throwing page callback must not break the bridge.
        }
    };
    electron_1.ipcRenderer.on(channel, listener);
    return () => {
        electron_1.ipcRenderer.removeListener(channel, listener);
    };
}
const invoke = (channel, payload) => electron_1.ipcRenderer.invoke(channel, payload);
const api = {
    presence: {
        isAvailable: true,
        update: (payload) => {
            electron_1.ipcRenderer.send(IPC.presenceUpdate, payload);
            // The site awaits this call; a bare `send` returns undefined and makes
            // `bridge.update(...).catch(...)` throw inside the page.
            return Promise.resolve();
        },
        clear: () => {
            electron_1.ipcRenderer.send(IPC.presenceClear);
            return Promise.resolve();
        },
        onStatus: (callback) => {
            const unsubscribe = subscribe(IPC.presenceStatus, callback);
            // Deliver the current state immediately, then follow broadcasts.
            void invoke(IPC.presenceGetStatus)
                .then((status) => callback(status))
                .catch(() => undefined);
            return unsubscribe;
        },
    },
    updates: {
        checkForUpdates: () => invoke(IPC.updatesCheck),
        downloadUpdate: () => invoke(IPC.updatesDownload),
        installUpdate: () => invoke(IPC.updatesInstall),
        getState: () => invoke(IPC.updatesGetState),
        onStatus: (callback) => subscribe(IPC.updatesStatus, callback),
        onProgress: (callback) => subscribe(IPC.updatesProgress, callback),
    },
    media: {
        play: () => invoke(IPC.mediaPlay),
        pause: () => invoke(IPC.mediaPause),
        togglePlayback: () => invoke(IPC.mediaToggle),
        previous: () => invoke(IPC.mediaPrevious),
        next: () => invoke(IPC.mediaNext),
        volumeUp: () => invoke(IPC.mediaVolumeUp),
        volumeDown: () => invoke(IPC.mediaVolumeDown),
        registerBridge: () => {
            electron_1.ipcRenderer.send(IPC.mediaRegister);
        },
        onCommand: (callback) => subscribe(IPC.mediaCommand, callback),
    },
    shortcuts: {
        list: () => invoke(IPC.shortcutsList),
        onCommand: (callback) => subscribe(IPC.shortcutsCommand, callback),
    },
    pip: {
        enter: () => invoke(IPC.pipEnter),
        exit: () => invoke(IPC.pipExit),
        toggle: () => invoke(IPC.pipToggle),
        getStatus: () => invoke(IPC.pipStatus),
    },
    app: {
        getInfo: () => invoke(IPC.appInfo),
    },
};
electron_1.contextBridge.exposeInMainWorld("watchwaveDesktop", api);
installTitlebarDrag();
// Presence tracking for Discord RPC (UI handled by React component)
if (typeof window !== "undefined") {
    setTimeout(() => {
        if (typeof document === "undefined")
            return;
        let lastSent = "";
        let lastSentAt = 0;
        let lastActivityAt = Date.now();
        let lastPlayingAt = Date.now();
        let clearedForIdle = false;
        // Discord restarts the elapsed clock whenever an activity without
        // timestamps is set, so browsing keeps one timestamp for the whole
        // browse stretch (navigation, idle clearing, window switches).
        let browseStartedAt = Date.now();
        const buildPayload = () => {
            const settings = wwdRead();
            const page = wwdPageName();
            const live = /live|sports/i.test(page ?? "");
            const anonymous = settings.anonymous || (settings.alwaysAnonymousLiveSports && live);
            const path = window.location.pathname.replace(/\/+$/, "") || "/";
            const browsing = WWD_BROWSE_PATHS.has(path);
            // Muted autoplay (the Live TV hero, previews) is browsing, and browse
            // routes never claim a title just because a video is on screen.
            const video = Array.from(document.querySelectorAll("video")).find((node) => node.duration > 0 && node.currentTime > 0 && !node.paused && !node.muted && !node.ended);
            const playing = !!video && !browsing;
            if (playing) {
                lastPlayingAt = Date.now();
                browseStartedAt = 0;
            }
            else if (!browseStartedAt) {
                browseStartedAt = Date.now();
            }
            const details = playing
                ? (wwdTitle() || "Watching on WatchWave")
                : "Browsing on WatchWave";
            const payload = {
                details: details.slice(0, 128),
                anonymous,
                largeImage: settings.showPoster && !anonymous ? (wwdPoster() ?? PRESENCE_LOGO_ASSET) : PRESENCE_LOGO_ASSET,
                largeImageText: anonymous ? "WatchWave" : (page ?? "WatchWave"),
            };
            if (!anonymous && page)
                payload.state = page.slice(0, 128);
            if (playing && video) {
                payload.smallImage = "play";
                if (settings.showTime === "elapsed")
                    payload.startTimestamp = Math.round(Date.now() - video.currentTime * 1000);
                if (settings.showTime === "remaining")
                    payload.endTimestamp = Math.round(Date.now() + Math.max(0, video.duration - video.currentTime) * 1000);
            }
            else if (browseStartedAt && settings.showTime !== "off") {
                payload.startTimestamp = browseStartedAt;
            }
            if (settings.showButton)
                payload.buttons = [{ label: "Watch on WatchWave", url: "https://watchwave.pro" }];
            return { payload, playing, settings, browsing };
        };
        const refreshPresence = (force = false) => {
            const { payload, playing, settings, browsing } = buildPayload();
            if (!settings.enabled) {
                if (lastSent)
                    api.presence.clear();
                lastSent = "";
                return;
            }
            const now = Date.now();
            const idle = settings.idleTimeoutMinutes > 0 && now - lastActivityAt > settings.idleTimeoutMinutes * 60_000;
            const pausedTooLong = !browsing && !playing && settings.hideWhenPausedMinutes > 0 && now - lastPlayingAt > settings.hideWhenPausedMinutes * 60_000;
            if (idle || pausedTooLong) {
                if (!clearedForIdle) {
                    api.presence.clear();
                    lastSent = "";
                    clearedForIdle = true;
                }
                return;
            }
            clearedForIdle = false;
            const json = JSON.stringify(payload);
            // Identical payloads are only re-sent as a 2-minute keepalive; the
            // explicit timestamps keep Discord's elapsed counter stable.
            if (!force && json === lastSent && now - lastSentAt < 120_000)
                return;
            lastSent = json;
            lastSentAt = now;
            void api.presence.update(payload).catch(() => undefined);
        };
        window.setInterval(refreshPresence, 8000);
        window.addEventListener("pointerdown", () => {
            lastActivityAt = Date.now();
        });
        window.addEventListener("keydown", () => {
            lastActivityAt = Date.now();
        });
        window.addEventListener("popstate", () => refreshPresence(true));
        window.addEventListener("hashchange", () => refreshPresence(true));
        for (const method of ["pushState", "replaceState"]) {
            const original = history[method];
            history[method] = function (...args) {
                const result = original.apply(this, args);
                window.setTimeout(() => refreshPresence(true), 500);
                return result;
            };
        }
        refreshPresence();
    }, 100);
}
