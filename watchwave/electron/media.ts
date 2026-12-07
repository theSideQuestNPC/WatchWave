// =============================================================
// electron/media.ts — native media controls.
//
// Two layers:
//  1. a documented renderer bridge (`media:command`) the website can adopt,
//  2. a direct fallback that drives the largest <video> on the page —
//     including videos inside the cross-origin player iframe — so
//     play/pause/volume work on the hosted site without changing it.
//
// Previous/next are inherently site-specific (route/queue changes) and are
// only forwarded to the website bridge.
// =============================================================

import { globalShortcut, WebFrameMain, BrowserWindow } from "electron";
import { IPC, MediaCommand, MediaResult } from "./types";

const NO_VIDEO_REASON = "No video element found on the page.";

const VIDEO_SELECTOR = `(() => {
  const videos = Array.from(document.querySelectorAll("video"));
  if (!videos.length) return null;
  videos.sort((a, b) => (b.clientWidth * b.clientHeight) - (a.clientWidth * a.clientHeight));
  return videos[0];
})()`;

function actionScript(action: string): string {
  return `(async () => {
    const video = ${VIDEO_SELECTOR};
    if (!video) return { ok: false, reason: ${JSON.stringify(NO_VIDEO_REASON)} };
    try {
      if (${JSON.stringify(action)} === "play") {
        await video.play();
      } else if (${JSON.stringify(action)} === "pause") {
        video.pause();
      } else if (${JSON.stringify(action)} === "toggle") {
        if (video.paused) { await video.play(); } else { video.pause(); }
      } else if (${JSON.stringify(action)} === "volume-up") {
        video.muted = false;
        video.volume = Math.min(1, Math.round((video.volume + 0.1) * 10) / 10);
      } else if (${JSON.stringify(action)} === "volume-down") {
        video.volume = Math.max(0, Math.round((video.volume - 0.1) * 10) / 10);
      }
      return { ok: true };
    } catch (error) {
      return { ok: false, reason: String(error && error.message ? error.message : error) };
    }
  })()`;
}

interface FrameLike {
  frames?: FrameLike[];
  executeJavaScript(code: string, userGesture?: boolean): Promise<unknown>;
}

/** Main frame plus every descendant frame (including out-of-process iframes). */
function collectFrames(root: WebFrameMain): WebFrameMain[] {
  const out: WebFrameMain[] = [];
  const walk = (frame: WebFrameMain) => {
    out.push(frame);
    const children = (frame as unknown as FrameLike).frames;
    if (Array.isArray(children)) {
      for (const child of children) walk(child as unknown as WebFrameMain);
    }
  };
  walk(root);
  return out;
}

export class MediaController {
  private getWindow: () => BrowserWindow | null;
  private bridgeRegistered = false;
  private mediaKeysRegistered = false;

  constructor(getWindow: () => BrowserWindow | null) {
    this.getWindow = getWindow;
  }

  /** The website has taken over `media:command` handling. */
  registerBridge(): void {
    this.bridgeRegistered = true;
  }

  get websiteBridgeRegistered(): boolean {
    return this.bridgeRegistered;
  }

  private window(): BrowserWindow | null {
    const win = this.getWindow();
    if (!win || win.isDestroyed() || win.webContents.isDestroyed()) return null;
    return win;
  }

  /**
   * Run `script` in every frame of the window and return the first result
   * that succeeded; otherwise the first result that found a video (which
   * carries the real failure reason); otherwise a generic "no video" result.
   */
  private async runInFrames(win: BrowserWindow, script: string): Promise<{
    ok: boolean;
    reason?: string;
  }> {
    let videoFailure: { ok: boolean; reason?: string } | null = null;
    for (const frame of collectFrames(win.webContents.mainFrame)) {
      let result: { ok?: boolean; reason?: unknown } | undefined;
      try {
        result = (await frame.executeJavaScript(script, true)) as
          | { ok?: boolean; reason?: unknown }
          | undefined;
      } catch {
        continue; // detached or restricted frame — try the next one
      }
      if (result?.ok === true) return { ok: true };
      if (
        !videoFailure &&
        result &&
        typeof result.reason === "string" &&
        result.reason !== NO_VIDEO_REASON
      ) {
        videoFailure = { ok: false, reason: result.reason };
      }
    }
    if (videoFailure) return videoFailure;
    return { ok: false, reason: NO_VIDEO_REASON };
  }

  private async applyToVideo(action: string): Promise<MediaResult> {
    const win = this.window();
    if (!win) {
      return { ok: false, viaWebsite: false, reason: "WatchWave window is not available." };
    }
    const result = await this.runInFrames(win, actionScript(action));
    if (result.ok) return { ok: true, viaWebsite: false };
    return {
      ok: false,
      viaWebsite: false,
      reason: typeof result.reason === "string" ? result.reason : "Playback is not available.",
    };
  }

  async handle(command: MediaCommand | string): Promise<MediaResult> {
    const win = this.window();
    if (!win) {
      return { ok: false, viaWebsite: false, reason: "WatchWave window is not available." };
    }
    win.webContents.send(IPC.mediaCommand, command);
    if (this.bridgeRegistered) return { ok: true, viaWebsite: true };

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
  registerMediaKeys(): void {
    if (this.mediaKeysRegistered) return;
    this.mediaKeysRegistered = true;
    const bind = (accelerator: string, command: MediaCommand) => {
      try {
        globalShortcut.register(accelerator, () => {
          void this.handle(command);
        });
      } catch {
        // Another app may own the key; ignore.
      }
    };
    // MediaPlayPause is intentionally bound here (not in shortcuts.ts): the
    // MediaController owns OS media-key handling. These keys never produce
    // text input, so they cannot interfere with typing in text fields.
    bind("MediaPlayPause", "toggle-playback");
    bind("MediaNextTrack", "next");
    bind("MediaPreviousTrack", "previous");
  }

  dispose(): void {
    if (!this.mediaKeysRegistered) return;
    this.mediaKeysRegistered = false;
    for (const accelerator of ["MediaPlayPause", "MediaNextTrack", "MediaPreviousTrack"]) {
      try {
        globalShortcut.unregister(accelerator);
      } catch {
        // ignore
      }
    }
  }
}
