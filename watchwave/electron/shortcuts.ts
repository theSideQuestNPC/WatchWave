// =============================================================
// electron/shortcuts.ts — global keyboard shortcuts.
//
// Shortcuts are deliberately global but avoid keys the OS owns (e.g. plain
// F11/F12, Alt+Tab). Bindings are declared per action so they can become
// configurable later.
//
// Note: the OS media play/pause key is NOT bound here — MediaController
// registers MediaPlayPause itself because MediaController already handles the
// "play-pause" action. The action remains available through media.handle.
// =============================================================

import { globalShortcut } from "electron";

export const DEFAULT_SHORTCUTS: Record<string, string> = {
  "volume-up": "CommandOrControl+Alt+Up",
  "volume-down": "CommandOrControl+Alt+Down",
  "toggle-fullscreen": "CommandOrControl+Alt+F",
  "toggle-window": "CommandOrControl+Alt+W",
  "toggle-pip": "CommandOrControl+Alt+P",
};

export class ShortcutManager {
  private onAction: (action: string) => void;
  private registered = new Map<string, boolean>();

  constructor(onAction: (action: string) => void) {
    this.onAction = onAction;
  }

  /** Register every shortcut once. Returns the resulting availability. */
  registerAll(bindings: Record<string, string> = {}): { action: string; accelerator: string; registered: boolean }[] {
    this.unregisterAll();
    for (const action of Object.keys(DEFAULT_SHORTCUTS)) {
      const accelerator = bindings[action] ?? DEFAULT_SHORTCUTS[action];
      let ok = false;
      try {
        ok = globalShortcut.register(accelerator, () => {
          try {
            this.onAction(action);
          } catch {
            // never let a shortcut callback crash the app
          }
        });
      } catch {
        ok = false;
      }
      this.registered.set(action, ok);
    }
    return this.list(bindings);
  }

  list(bindings: Record<string, string> = {}): { action: string; accelerator: string; registered: boolean }[] {
    return Object.keys(DEFAULT_SHORTCUTS).map((action) => {
      const accelerator = bindings[action] ?? DEFAULT_SHORTCUTS[action];
      return {
        action,
        accelerator,
        registered: this.registered.get(action) ?? globalShortcut.isRegistered(accelerator),
      };
    });
  }

  unregisterAll(): void {
    for (const action of Object.keys(DEFAULT_SHORTCUTS)) {
      const accelerator = DEFAULT_SHORTCUTS[action];
      try {
        if (globalShortcut.isRegistered(accelerator)) globalShortcut.unregister(accelerator);
      } catch {
        // ignore
      }
      this.registered.set(action, false);
    }
  }
}
