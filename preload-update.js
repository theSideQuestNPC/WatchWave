"use strict";
// =============================================================
// electron/preload-update.ts — minimal bridge for the update window.
// =============================================================
Object.defineProperty(exports, "__esModule", { value: true });
const electron_1 = require("electron");
// Inlined because sandboxed preloads cannot require local modules.
const IPC = {
    updateWindowGetState: "update-window:get-state",
    updateWindowDownload: "update-window:download",
    updateWindowInstall: "update-window:install",
    updateWindowClose: "update-window:close",
    updateWindowStatus: "update-window:status",
};
const api = {
    getState: () => electron_1.ipcRenderer.invoke(IPC.updateWindowGetState),
    downloadUpdate: () => electron_1.ipcRenderer.invoke(IPC.updateWindowDownload),
    installUpdate: () => electron_1.ipcRenderer.invoke(IPC.updateWindowInstall),
    close: () => {
        electron_1.ipcRenderer.send(IPC.updateWindowClose);
    },
    onStatus: (callback) => {
        if (typeof callback !== "function")
            return () => undefined;
        const listener = (_event, snapshot) => {
            try {
                callback(snapshot);
            }
            catch {
                // ignore page errors
            }
        };
        electron_1.ipcRenderer.on(IPC.updateWindowStatus, listener);
        return () => {
            electron_1.ipcRenderer.removeListener(IPC.updateWindowStatus, listener);
        };
    },
};
electron_1.contextBridge.exposeInMainWorld("watchwaveUpdate", api);
