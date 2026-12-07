"use strict";
// =============================================================
// electron/pip.ts — Picture-in-Picture.
//
// Uses Chromium's native document Picture-in-Picture on the page's own video
// element, which gives a resizable, always-on-top mini-player without moving
// playback into a second renderer. The player must permit PiP (i.e. not set
// `disablePictureInPicture`).
// =============================================================
Object.defineProperty(exports, "__esModule", { value: true });
exports.getPipStatus = getPipStatus;
exports.enterPip = enterPip;
exports.exitPip = exitPip;
exports.togglePip = togglePip;
const STATUS_SCRIPT = `(() => {
  const videos = Array.from(document.querySelectorAll("video"));
  const video = videos.sort((a, b) => (b.clientWidth * b.clientHeight) - (a.clientWidth * a.clientHeight))[0];
  if (!video) {
    return { active: false, supported: false, reason: "No video element was found on the page." };
  }
  const supported =
    typeof video.requestPictureInPicture === "function" && video.disablePictureInPicture !== true;
  return {
    active: document.pictureInPictureElement === video,
    supported,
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
function unavailable(reason) {
    return { active: false, supported: false, reason };
}
async function run(win, script) {
    if (!win || win.isDestroyed() || win.webContents.isDestroyed()) {
        return unavailable("WatchWave window is not available.");
    }
    try {
        const result = (await win.webContents.executeJavaScript(script, true));
        if (!result)
            return unavailable("The page did not report Picture-in-Picture status.");
        return {
            active: result.active === true,
            supported: result.supported === true,
            ...(typeof result.reason === "string" ? { reason: result.reason } : {}),
        };
    }
    catch (error) {
        return unavailable(error instanceof Error ? error.message : "Picture-in-Picture failed.");
    }
}
async function getPipStatus(win) {
    return run(win, STATUS_SCRIPT);
}
async function enterPip(win) {
    return run(win, ENTER_SCRIPT);
}
async function exitPip(win) {
    return run(win, EXIT_SCRIPT);
}
async function togglePip(win) {
    const status = await getPipStatus(win);
    if (!status.supported)
        return status;
    return status.active ? exitPip(win) : enterPip(win);
}
