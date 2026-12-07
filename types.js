"use strict";
// =============================================================
// electron/types.ts — shared contract between main, preload and the page.
//
// Nothing here touches Node.js at runtime: preload only uses these types.
// =============================================================
Object.defineProperty(exports, "__esModule", { value: true });
exports.IPC = void 0;
/** IPC channel names, shared so both sides stay in sync. */
exports.IPC = {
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
    updateWindowGetState: "update-window:get-state",
    updateWindowDownload: "update-window:download",
    updateWindowInstall: "update-window:install",
    updateWindowClose: "update-window:close",
    updateWindowStatus: "update-window:status",
};
