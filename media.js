"use strict";
// =============================================================
// electron/media.ts — native media controls.
//
// Two layers:
//  1. a documented renderer bridge (`media:command`) the website can adopt,
//  2. a direct fallback that drives the largest <video> on the page, so
//     play/pause/volume work on the hosted site without changing it.
//
// Previous/next are inherently site-specific (route/queue changes) and are
// only forwarded to the website bridge.
// =============================================================
Object.defineProperty(exports, "__esModule", { value: true });
exports.MediaController = void 0;
const electron_1 = require("electron");
const types_1 = require("./types");
const VIDEO_SELECTOR = `(() => {
  const videos = Array.from(document.querySelectorAll("video"));
  if (!videos.length) return null;
  videos.sort((a, b) => (b.clientWidth * b.clientHeight) - (a.clientWidth * a.clientHeight));
  return videos[0];
})()`;
function actionScript(action) {
    return `(async () => {
    const video = ${VIDEO_SELECTOR};
    if (!video) return { ok: false, reason: "No video element found on the page." };
    try {
      if ("${action}" === "play") {
        await video.play();
      } else if ("${action}" === "pause") {
        video.pause();
      } else if ("${action}" === "toggle") {
        if (video.paused) { await video.play(); } else { video.pause(); }
      } else if ("${action}" === "volume-up") {
        video.muted = false;
        video.volume = Math.min(1, Math.round((video.volume + 0.1) * 10) / 10);
      } else if ("${action}" === "volume-down") {
        video.volume = Math.max(0, Math.round((video.volume - 0.1) * 10) / 10);
      }
      return { ok: true };
    } catch (error) {
      return { ok: false, reason: String(error && error.message ? error.message : error) };
    }
  })()`;
}
class MediaController {
    getWindow;
    bridgeRegistered = false;
    mediaKeysRegistered = false;
    constructor(getWindow) {
        this.getWindow = getWindow;
    }
    /** The website has taken over `media:command` handling. */
    registerBridge() {
        this.bridgeRegistered = true;
    }
    get websiteBridgeRegistered() {
        return this.bridgeRegistered;
    }
    window() {
        const win = this.getWindow();
        if (!win || win.isDestroyed() || win.webContents.isDestroyed())
            return null;
        return win;
    }
    async applyToVideo(action) {
        const win = this.window();
        if (!win)
            return { ok: false, viaWebsite: false, reason: "WatchWave window is not available." };
        try {
            const result = (await win.webContents.executeJavaScript(actionScript(action), true));
            if (result?.ok === true)
                return { ok: true, viaWebsite: false };
            return {
                ok: false,
                viaWebsite: false,
                reason: typeof result?.reason === "string" ? result.reason : "Playback is not available.",
            };
        }
        catch (error) {
            return {
                ok: false,
                viaWebsite: false,
                reason: error instanceof Error ? error.message : "Playback command failed.",
            };
        }
    }
    async handle(command) {
        const win = this.window();
        if (!win)
            return { ok: false, viaWebsite: false, reason: "WatchWave window is not available." };
        win.webContents.send(types_1.IPC.mediaCommand, command);
        if (this.bridgeRegistered)
            return { ok: true, viaWebsite: true };
        switch (command) {
            case "play":
                return this.applyToVideo("play");
            case "pause":
                return this.applyToVideo("pause");
            case "toggle-playback":
                return this.applyToVideo("toggle");
            case "volume-up":
                return this.applyToVideo("volume-up");
            case "volume-down":
                return this.applyToVideo("volume-down");
            case "previous":
            case "next":
                return {
                    ok: false,
                    viaWebsite: false,
                    reason: "The website has not registered previous/next media handling.",
                };
            default:
                return { ok: false, viaWebsite: false, reason: "Unknown media command." };
        }
    }
    /**
     * OS media keys. Chromium additionally forwards `navigator.mediaSession`
     * metadata to Windows SMTC when the page sets it.
     */
    registerMediaKeys() {
        if (this.mediaKeysRegistered)
            return;
        this.mediaKeysRegistered = true;
        const bind = (accelerator, command) => {
            try {
                electron_1.globalShortcut.register(accelerator, () => {
                    void this.handle(command);
                });
            }
            catch {
                // Another app may own the key; ignore.
            }
        };
        bind("MediaPlayPause", "toggle-playback");
        bind("MediaNextTrack", "next");
        bind("MediaPreviousTrack", "previous");
    }
    dispose() {
        if (!this.mediaKeysRegistered)
            return;
        this.mediaKeysRegistered = false;
        for (const accelerator of ["MediaPlayPause", "MediaNextTrack", "MediaPreviousTrack"]) {
            try {
                electron_1.globalShortcut.unregister(accelerator);
            }
            catch {
                // ignore
            }
        }
    }
}
exports.MediaController = MediaController;
