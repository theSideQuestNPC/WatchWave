/**
 * YouTube IFrame API helpers — handles registration and mute/unMute
 * without the `this.api.isExternalMethodAvailable` error.
 */

/** Register the YouTube "listening" event so postMessage commands work. */
export function registerYouTubeIframe(
  iframe: HTMLIFrameElement,
  id = "ww",
  retries = [600, 1500, 3000],
) {
  const post = (obj: object) => {
    try {
      iframe.contentWindow?.postMessage(JSON.stringify(obj), "*");
    } catch {
      /* cross-origin — best effort */
    }
  };

  const register = () => {
    post({ event: "listening", id });
    post({ event: "command", func: "addEventListener", args: ["onStateChange"] });
  };

  register();
  const timers = retries.map((delay) => window.setTimeout(register, delay));
  return () => timers.forEach(window.clearTimeout);
}

/** Post a raw player command (playVideo, pauseVideo, seekTo, …). */
export function sendYouTubeCommand(
  iframe: HTMLIFrameElement | null,
  func: string,
  args: unknown[] = [],
) {
  if (!iframe) return;
  try {
    iframe.contentWindow?.postMessage(JSON.stringify({ event: "command", func, args }), "*");
  } catch {
    /* cross-origin — best effort */
  }
}

/** Send mute / unmute + volume commands to a YouTube iframe. */
export function sendYouTubeMuteCommand(iframe: HTMLIFrameElement | null, muted: boolean) {
  if (!iframe) return;
  const post = (obj: object) => {
    try {
      iframe.contentWindow?.postMessage(JSON.stringify(obj), "*");
    } catch {
      /* cross-origin — best effort */
    }
  };

  post({ event: "command", func: muted ? "mute" : "unMute", args: [] });
  if (!muted) {
    post({ event: "command", func: "setVolume", args: [100] });
  }
}
