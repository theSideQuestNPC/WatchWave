"use strict";
// =============================================================
// electron/shortcuts.ts — global keyboard shortcuts.
//
// Shortcuts are deliberately global but avoid keys the OS owns (e.g. plain
// F11/F12, Alt+Tab). Bindings are declared per action so they can become
// configurable later.
// =============================================================
Object.defineProperty(exports, "__esModule", { value: true });
exports.ShortcutManager = exports.DEFAULT_SHORTCUTS = void 0;
const electron_1 = require("electron");
exports.DEFAULT_SHORTCUTS = {
    "play-pause": "MediaPlayPause",
    "volume-up": "CommandOrControl+Alt+Up",
    "volume-down": "CommandOrControl+Alt+Down",
    "toggle-fullscreen": "CommandOrControl+Alt+F",
    "toggle-window": "CommandOrControl+Alt+W",
};
class ShortcutManager {
    onAction;
    registered = new Map();
    constructor(onAction) {
        this.onAction = onAction;
    }
    /** Register every shortcut once. Returns the resulting availability. */
    registerAll(bindings = {}) {
        this.unregisterAll();
        for (const action of Object.keys(exports.DEFAULT_SHORTCUTS)) {
            const accelerator = bindings[action] ?? exports.DEFAULT_SHORTCUTS[action];
            let ok = false;
            try {
                ok = electron_1.globalShortcut.register(accelerator, () => {
                    try {
                        this.onAction(action);
                    }
                    catch {
                        // never let a shortcut callback crash the app
                    }
                });
            }
            catch {
                ok = false;
            }
            this.registered.set(action, ok);
        }
        return this.list(bindings);
    }
    list(bindings = {}) {
        return Object.keys(exports.DEFAULT_SHORTCUTS).map((action) => {
            const accelerator = bindings[action] ?? exports.DEFAULT_SHORTCUTS[action];
            return {
                action,
                accelerator,
                registered: this.registered.get(action) ?? electron_1.globalShortcut.isRegistered(accelerator),
            };
        });
    }
    unregisterAll() {
        for (const action of Object.keys(exports.DEFAULT_SHORTCUTS)) {
            const accelerator = exports.DEFAULT_SHORTCUTS[action];
            try {
                if (electron_1.globalShortcut.isRegistered(accelerator))
                    electron_1.globalShortcut.unregister(accelerator);
            }
            catch {
                // ignore
            }
            this.registered.set(action, false);
        }
    }
}
exports.ShortcutManager = ShortcutManager;
