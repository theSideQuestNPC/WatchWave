// =============================================================
// electron/pip.ts — Picture-in-Picture.
//
// Uses Chromium's native document Picture-in-Picture on the page's own video
// element — including the video inside the cross-origin player iframe — which
// gives a resizable, always-on-top mini-player without moving playback into a
// second renderer. The player must permit PiP (i.e. not set
// `disablePictureInPicture` and allow="picture-in-picture" on its iframe).
// =============================================================

import { BrowserWindow } from "electron";
import { PipStatus } from "./types";

const STATUS_SCRIPT = `(() => {
  const videos = Array.from(document.querySelectorAll("video"));
  const video = videos.sort((a, b) => (b.clientWidth * b.clientHeight) - (a.clientWidth * a.clientHeight))[0];
  if (!video) {
    return { active: false, supported: false, found: false, reason: "No video element was found on the page." };
  }
  const supported =
    typeof video.requestPictureInPicture === "function" && video.disablePictureInPicture !== true;
  return {
    active: document.pictureInPictureElement === video,
    supported,
    found: true,
    reason: supported ? undefined : "The player does not allow Picture-in-Picture.",
  };
})()`;

const ENTER_SCRIPT = `(async () => {
  const videos = Array.from(document.querySelectorAll("video"));
  const video = videos.sort((a, b) => (b.clientWidth * b.clientHeight) - (a.clientWidth * a.clientHeight))[0];
  if (!video) {
    return { active: false, supported: false, reason: "No video element was found on the page." };
  }
  if (typeof video.requestPictureInPicture !== "function" || video.disablePictureInPicture === true) {
    return { active: false, supported: false, reason: "The player does not allow Picture-in-Picture." };
  }
  try {
    if (document.pictureInPictureElement !== video) {
      // Live streams can still be buffering when PiP is requested; wait for
      // metadata (bounded) instead of failing with "metadata not loaded".
      if (video.readyState < 1) {
        await new Promise((resolve, reject) => {
          const timer = setTimeout(() => reject(new Error("Timed out waiting for video metadata.")), 8000);
          video.addEventListener("loadedmetadata", () => { clearTimeout(timer); resolve(undefined); }, { once: true });
          video.addEventListener("error", () => { clearTimeout(timer); reject(new Error("Video failed to load.")); }, { once: true });
        });
      }
      await video.requestPictureInPicture();
    }
    return { active: true, supported: true };
  } catch (error) {
    return {
      active: false,
      supported: true,
      reason: String(error && error.message ? error.message : error),
    };
  }
})()`;

const EXIT_SCRIPT = `(async () => {
  try {
    if (document.pictureInPictureElement && document.exitPictureInPicture) {
      await document.exitPictureInPicture();
    }
    return { active: false, supported: true };
  } catch (error) {
    return { active: false, supported: false, reason: String(error && error.message ? error.message : error) };
  }
})()`;

interface RawResult {
  active?: boolean;
  supported?: boolean;
  found?: boolean;
  reason?: unknown;
}

function unavailable(reason: string): PipStatus {
  return { active: false, supported: false, reason };
}

function toStatus(result: RawResult | undefined, fallbackReason: string): PipStatus {
  if (!result) return unavailable(fallbackReason);
  return {
    active: result.active === true,
    supported: result.supported === true,
    ...(typeof result.reason === "string" ? { reason: result.reason } : {}),
  };
}

/**
 * Execute `script` in every frame (main frame plus out-of-process iframes,
 * where the actual player <video> lives) and pick the most useful result:
 * an active/supported frame wins over frames that simply have no video.
 */
async function run(win: BrowserWindow | null, script: string, isStatus: boolean): Promise<PipStatus> {
  if (!win || win.isDestroyed() || win.webContents.isDestroyed()) {
    return unavailable("WatchWave window is not available.");
  }

  interface FrameLike {
    frames?: FrameLike[];
    executeJavaScript(code: string, userGesture?: boolean): Promise<unknown>;
  }
  const frames: FrameLike[] = [];
  const walk = (frame: FrameLike) => {
    frames.push(frame);
    if (Array.isArray(frame.frames)) for (const child of frame.frames) walk(child);
  };
  walk(win.webContents.mainFrame as unknown as FrameLike);

  let first: PipStatus | null = null;
  let foundVideo: PipStatus | null = null;
  for (const frame of frames) {
    let raw: RawResult | undefined;
    try {
      raw = (await frame.executeJavaScript(script, true)) as RawResult | undefined;
    } catch {
      continue; // detached or restricted frame — try the next one
    }
    const status = toStatus(raw, "The page did not report Picture-in-Picture status.");
    if (!first) first = status;
    if (isStatus && raw?.found === true) {
      // Prefer the frame that actually owns a <video> element.
      if (status.active || status.supported) return status;
      foundVideo = foundVideo ?? status;
    } else if (!isStatus && status.active) {
      return status;
    } else if (!isStatus && status.supported) {
      foundVideo = foundVideo ?? status;
    }
  }
  if (isStatus) return foundVideo ?? first ?? unavailable("The page did not report Picture-in-Picture status.");
  return foundVideo ?? first ?? unavailable("The page did not report Picture-in-Picture status.");
}

export async function getPipStatus(win: BrowserWindow | null): Promise<PipStatus> {
  return run(win, STATUS_SCRIPT, true);
}

export async function enterPip(win: BrowserWindow | null): Promise<PipStatus> {
  return run(win, ENTER_SCRIPT, false);
}

export async function exitPip(win: BrowserWindow | null): Promise<PipStatus> {
  return run(win, EXIT_SCRIPT, false);
}

export async function togglePip(win: BrowserWindow | null): Promise<PipStatus> {
  const status = await getPipStatus(win);
  if (!status.supported) return status;
  return status.active ? exitPip(win) : enterPip(win);
}
