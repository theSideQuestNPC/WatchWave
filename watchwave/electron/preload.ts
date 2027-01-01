// =============================================================
// electron/preload.ts — the only bridge the page can see.
//
// Bundled by esbuild into a single CommonJS file (sandboxed preloads cannot
// require local modules). No ipcRenderer, no Node.js, no filesystem escape:
// every method maps to one validated channel handled by the main process.
// =============================================================

import { contextBridge, ipcRenderer } from "electron";

// The titlebar/navbar CSS is fetched synchronously from the main process so
// it lands before first paint. webContents.insertCSS runs at dom-ready, which
// is late enough for the navbar move and strip colour to visibly flash.
function injectTitlebarCssEarly(): void {
  try {
    if (typeof document === "undefined") return;
    if (!document.documentElement) {
      document.addEventListener(
        "DOMContentLoaded",
        injectTitlebarCssEarly,
        { once: true },
      );
      return;
    }
    if (document.getElementById("ww-titlebar-css")) return;
    const css = ipcRenderer.sendSync(IPC.chromeCss) as string;
    if (typeof css !== "string" || !css) return;
    const style = document.createElement("style");
    style.id = "ww-titlebar-css";
    style.textContent = css;
    document.documentElement.appendChild(style);
  } catch {
    // Non-fatal: main also injects the same CSS at dom-ready.
  }
}
injectTitlebarCssEarly();

import { statusContent, statusStyles } from "./status";
import {
  IPC,
  AppError,
  AppInfo,
  MediaCommand,
  MediaResult,
  PipStatus,
  PresencePayload,
  PresenceStatus,
  ShortcutInfo,
  UpdateInfo,
  WatchWaveBridge,
} from "./types";

function subscribe<T>(channel: string, callback: (value: T) => void): () => void {
  if (typeof callback !== "function") return () => undefined;
  const listener = (_event: Electron.IpcRendererEvent, value: T) => {
    try {
      callback(value);
    } catch {
      // A throwing page callback must not break the bridge.
    }
  };
  ipcRenderer.on(channel, listener);
  return () => {
    ipcRenderer.removeListener(channel, listener);
  };
}

const invoke = <T>(channel: string, payload?: unknown): Promise<T> =>
  ipcRenderer.invoke(channel, payload) as Promise<T>;

const appInfoApi = {
  getInfo: (): Promise<AppInfo> => invoke<AppInfo>(IPC.appInfo),
};

const api: WatchWaveBridge = {
  presence: {
    send: (payload: PresencePayload) => {
      ipcRenderer.send(IPC.presenceUpdate, payload);
      // The site may await this call; a bare `send` returns undefined and makes
      // `bridge.presence.send(...).catch(...)` throw inside the page.
      return Promise.resolve();
    },
    clear: () => {
      ipcRenderer.send(IPC.presenceClear);
      return Promise.resolve();
    },
    getStatus: () => invoke<PresenceStatus>(IPC.presenceGetStatus),
    patch: (patch: PresencePayload) => {
      ipcRenderer.invoke(IPC.presencePatch, patch).catch(() => undefined);
      return Promise.resolve();
    },
    onStatus: (callback) => {
      const unsubscribe = subscribe<PresenceStatus>(IPC.presenceStatus, callback);
      // Deliver the current state immediately, then follow broadcasts.
      void invoke<PresenceStatus>(IPC.presenceGetStatus)
        .then((status) => callback(status))
        .catch(() => undefined);
      return unsubscribe;
    },
  },
  media: {
    play: () => invoke<MediaResult>(IPC.mediaPlay),
    pause: () => invoke<MediaResult>(IPC.mediaPause),
    togglePlayback: () => invoke<MediaResult>(IPC.mediaToggle),
    previous: () => invoke<MediaResult>(IPC.mediaPrevious),
    next: () => invoke<MediaResult>(IPC.mediaNext),
    volumeUp: () => invoke<MediaResult>(IPC.mediaVolumeUp),
    volumeDown: () => invoke<MediaResult>(IPC.mediaVolumeDown),
    registerBridge: () => {
      ipcRenderer.send(IPC.mediaRegister);
    },
    onCommand: (callback: (command: MediaCommand) => void) =>
      subscribe<MediaCommand>(IPC.mediaCommand, callback),
  },
  shortcuts: {
    list: () => invoke<ShortcutInfo[]>(IPC.shortcutsList),
    onCommand: (callback: (action: string) => void) =>
      subscribe<string>(IPC.shortcutsCommand, callback),
  },
  pip: {
    enter: () => invoke<PipStatus>(IPC.pipEnter),
    exit: () => invoke<PipStatus>(IPC.pipExit),
    toggle: () => invoke<PipStatus>(IPC.pipToggle),
    getStatus: () => invoke<PipStatus>(IPC.pipStatus),
  },
  appInfo: appInfoApi,
  app: appInfoApi,
  onAppReady: (callback: () => void) => subscribe<void>(IPC.appReady, () => callback()),
  onAppError: (callback: (error: AppError) => void) =>
    subscribe<AppError>(IPC.appError, callback),
  update: {
    onAvailable: (callback) => subscribe<UpdateInfo>(IPC.updateAvailable, callback),
    onDownloaded: (callback) => subscribe<UpdateInfo>(IPC.updateDownloaded, callback),
    install: () => invoke<void>(IPC.updateInstall),
  },
};

contextBridge.exposeInMainWorld("watchwave", api);
// Backwards-compatible alias for the name the first desktop build used.
contextBridge.exposeInMainWorld("watchwaveDesktop", api);

// ── Update prompt ────────────────────────────────────────────────────────
// Painted the same way as the loader/status views above, since the website
// doesn't know it's inside the desktop shell.
function showUpdateToast(
  message: string,
  action?: { label: string; onClick: () => void },
): void {
  const body = document.body ?? document.documentElement;
  document.getElementById("ww-update-toast")?.remove();
  const toast = document.createElement("div");
  toast.id = "ww-update-toast";
  toast.style.cssText =
    "position:fixed;right:16px;bottom:16px;z-index:999998;display:flex;" +
    "align-items:center;gap:12px;max-width:320px;padding:12px 14px;" +
    "background:#18181b;color:#fff;border:1px solid rgba(255,255,255,0.12);" +
    "border-radius:10px;font:13px -apple-system,Segoe UI,sans-serif;" +
    "box-shadow:0 8px 24px rgba(0,0,0,0.45);";
  const text = document.createElement("span");
  text.textContent = message;
  toast.appendChild(text);
  if (action) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.textContent = action.label;
    btn.style.cssText =
      "background:#e50914;color:#fff;border:none;border-radius:6px;" +
      "padding:6px 10px;font-weight:600;cursor:pointer;white-space:nowrap;";
    btn.addEventListener("click", action.onClick);
    toast.appendChild(btn);
  }
  body.appendChild(toast);
}

function installUpdateToasts(): void {
  ipcRenderer.on(IPC.updateAvailable, () => {
    showUpdateToast("Downloading a WatchWave update…");
  });
  ipcRenderer.on(IPC.updateDownloaded, (_event, info: UpdateInfo) => {
    showUpdateToast(`WatchWave ${info?.version ?? ""} is ready to install`, {
      label: "Restart now",
      onClick: () => {
        void ipcRenderer.invoke(IPC.updateInstall).catch(() => undefined);
      },
    });
  });
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", installUpdateToasts, { once: true });
} else {
  installUpdateToasts();
}

// ── In-page chrome: load bar and fatal-error dialog ─────────────────────────
// The website cannot render these itself (it does not know it is inside the
// desktop shell), so the preload paints them over the page.

function installChrome(): void {
  if (typeof document === "undefined") return;
  // The preload can run before <head>/<body> exist; never let chrome setup
  // take down the whole bridge.
  const boot = () => {
    installChromeNow();
  };
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot, { once: true });
  } else {
    boot();
  }
}

function installChromeNow(): void {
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
    @keyframes ww-fade-in {
      from { opacity: 0; }
      to { opacity: 1; }
    }
    @keyframes ww-fade-out {
      from { opacity: 1; }
      to { opacity: 0; }
    }
  `;
  document.head.appendChild(style);
  document.documentElement.appendChild(loader);

  const hideLoader = () => {
    if (!loader.isConnected) return;
    loader.style.animation = "ww-loader-fade-out 0.3s ease-out forwards";
    setTimeout(() => loader.remove(), 300);
  };
  // app-ready can arrive before this listener exists on fast loads; the
  // window load event is the guaranteed fallback.
  ipcRenderer.on(IPC.appReady, hideLoader);
  window.addEventListener("load", hideLoader, { once: true });

  // ── Shell-owned status view (offline / error) ────────────────────────────
  // Uses the same markup as the status page the main process loads when a
  // navigation fails, so the two never look different.
  const STATUS_VIEW_ID = "ww-status-view";
  const STATUS_STYLE_ID = "ww-status-style";
  let statusKind: "offline" | "error" | null = null;

  function removeStatusView(): void {
    statusKind = null;
    document.getElementById(STATUS_VIEW_ID)?.remove();
    document.getElementById(STATUS_STYLE_ID)?.remove();
  }

  function showStatusView(kind: "offline" | "error"): void {
    // The main process's own status page already fills the window.
    if (document.body?.classList.contains("ww-status-body")) return;
    if (statusKind === kind && document.getElementById(STATUS_VIEW_ID)) return;
    removeStatusView();
    statusKind = kind;

    const style = document.createElement("style");
    style.id = STATUS_STYLE_ID;
    style.textContent = statusStyles();
    (document.head ?? document.documentElement).appendChild(style);

    const overlay = document.createElement("div");
    overlay.id = STATUS_VIEW_ID;
    overlay.className = "ww-status-overlay";
    overlay.setAttribute("role", kind === "offline" ? "status" : "alertdialog");
    overlay.setAttribute("aria-live", "polite");
    overlay.innerHTML = statusContent(kind);

    const retry = overlay.querySelector<HTMLButtonElement>(
      '[data-ww-status-action="retry"]',
    );
    retry?.addEventListener("click", () => {
      if (!navigator.onLine) return;
      removeStatusView();
      void ipcRenderer.invoke(IPC.appRetry).catch(() => undefined);
    });

    if (kind === "error") {
      const actions = overlay.querySelector(".ww-status-actions");
      const dismiss = document.createElement("button");
      dismiss.type = "button";
      dismiss.className = "ww-status-dismiss";
      dismiss.textContent = "Dismiss";
      dismiss.addEventListener("click", removeStatusView);
      actions?.appendChild(dismiss);
    }

    (document.body ?? document.documentElement).appendChild(overlay);
  }

  ipcRenderer.on(IPC.appError, (_event, detail: AppError) => {
    loader.style.display = "none";
    showStatusView(detail?.kind === "offline" ? "offline" : "error");
  });

  // The shell owns connectivity chrome: an offline page is shown over the
  // mounted site and clears itself as soon as the connection returns.
  window.addEventListener("offline", () => showStatusView("offline"));
  window.addEventListener("online", () => {
    if (statusKind === "offline") removeStatusView();
  });
  if (!navigator.onLine) showStatusView("offline");
}

installChrome();

// ── Presence auto-tracking ──────────────────────────────────────────────────
// Sends Discord presence automatically based on what the page is showing.
// Disabled by default; the page (or the user via devtools) enables it through
// the `ww_discord_presence_v1` localStorage key documented in README.md.

const WWD_STORAGE_KEY = "ww_discord_presence_v1";
const WWD_DEFAULTS = {
  enabled: false,
  anonymous: true,
  showPoster: true,
  showEpisodeNumber: true,
  showTime: "elapsed",
  showButton: true,
  hideWhenPausedMinutes: 0,
  alwaysAnonymousLiveSports: false,
  idleTimeoutMinutes: 0,
};

/** Discord asset key for the WatchWave artwork uploaded in the dev portal. */
const PRESENCE_LOGO_ASSET = "watchwave_logo";

const WWD_PAGE_NAMES: Record<string, string> = {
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

/** Routes that are always browsing, even while media is playing. */
const WWD_BROWSE_PATHS = new Set<string>(["/", ...Object.keys(WWD_PAGE_NAMES)]);

interface WwdSettings {
  enabled: boolean;
  anonymous: boolean;
  showPoster: boolean;
  showEpisodeNumber: boolean;
  showTime: string;
  showButton: boolean;
  hideWhenPausedMinutes: number;
  alwaysAnonymousLiveSports: boolean;
  idleTimeoutMinutes: number;
}

function wwdNumber(value: unknown, fallback: number, min: number, max: number): number {
  const number = typeof value === "number" && Number.isFinite(value) ? Math.round(value) : fallback;
  return Math.min(max, Math.max(min, number));
}

function wwdRead(): WwdSettings {
  try {
    const raw = window.localStorage.getItem(WWD_STORAGE_KEY);
    if (!raw) return { ...WWD_DEFAULTS };
    const saved = JSON.parse(raw) as Record<string, unknown>;
    const bool = (key: keyof typeof WWD_DEFAULTS) =>
      typeof saved[key] === "boolean" ? (saved[key] as boolean) : Boolean(WWD_DEFAULTS[key]);
    const time = saved.showTime;
    return {
      enabled: bool("enabled"),
      anonymous: bool("anonymous"),
      showPoster: bool("showPoster"),
      showEpisodeNumber: bool("showEpisodeNumber"),
      showTime:
        time === "off" || time === "elapsed" || time === "remaining"
          ? (time as string)
          : WWD_DEFAULTS.showTime,
      showButton: bool("showButton"),
      hideWhenPausedMinutes: wwdNumber(
        saved.hideWhenPausedMinutes,
        WWD_DEFAULTS.hideWhenPausedMinutes,
        0,
        240,
      ),
      alwaysAnonymousLiveSports: bool("alwaysAnonymousLiveSports"),
      idleTimeoutMinutes: wwdNumber(
        saved.idleTimeoutMinutes,
        WWD_DEFAULTS.idleTimeoutMinutes,
        0,
        240,
      ),
    };
  } catch {
    return { ...WWD_DEFAULTS };
  }
}

function wwdTitle(): string {
  return (document.title || "")
    .replace(/\s*[—|-]\s*WatchWave\s*$/i, "")
    .replace(/^WatchWave\s*[—|-]\s*/i, "")
    .trim();
}

function wwdPageName(): string | undefined {
  const path = window.location.pathname.replace(/\/+$/, "") || "/";
  const known = WWD_PAGE_NAMES[path];
  if (known) return known;
  const title = wwdTitle();
  return title.length >= 2 ? title.slice(0, 128) : undefined;
}

/** Generic site artwork that must never replace the uploaded logo asset. */
const WWD_GENERIC_IMAGE = /watchwave-share|ww-mark|wlogonobg|favicon|assets\/icon/i;

function wwdIsArtwork(value: string | null | undefined): value is string {
  return typeof value === "string" && /^https:\/\//i.test(value) && !WWD_GENERIC_IMAGE.test(value);
}

/**
 * Artwork for what the user has OPENED — a movie/TV show's details sheet or a
 * sports stream. Everything else is browsing: the home rails, movie/TV/anime
 * grids, search, Live TV and the sports schedule all keep the uploaded logo, so
 * the image never changes just because the page scrolled or another card loaded.
 */
let wwdLastPoster: string | undefined;

function wwdPoster(): string | undefined {
  // Only artwork inside an open aria-modal sheet counts: the TitleModal card
  // (movie / TV show) or the sports stream player.
  const dialogPoster = document
    .querySelector('[role="dialog"][aria-modal="true"] [data-presence-poster]')
    ?.getAttribute("data-presence-poster");
  if (wwdIsArtwork(dialogPoster)) {
    wwdLastPoster = dialogPoster;
    return dialogPoster;
  }

  // Playback with the sheet already dismissed: keep the poster we last saw
  // rather than flipping to the logo mid-episode.
  if (document.body.hasAttribute("data-player-open") && wwdLastPoster) return wwdLastPoster;

  return undefined;
}

function startPresenceTracker(): void {
  setTimeout(() => {
    if (typeof document === "undefined") return;

    let lastSent = "";
    let lastSentAt = 0;
    let lastActivityAt = Date.now();
    let lastPlayingAt = Date.now();
    let clearedForIdle = false;
    // Discord starts an activity's elapsed clock when the activity is set, so an
    // activity without timestamps restarts at 0 on every update. Browsing has no
    // media clock, so it carries one timestamp for the whole browse stretch
    // (surviving navigation, idle clearing and window switches).
    let browseStartedAt = Date.now();
    let playStartedAt = 0;

    const buildPayload = (): {
      payload: Record<string, unknown>;
      playing: boolean;
      browsing: boolean;
      settings: WwdSettings;
    } => {
      const settings = wwdRead();
      const page = wwdPageName();
      const live = /live|sports/i.test(page ?? "");
      const anonymous = settings.anonymous || (settings.alwaysAnonymousLiveSports && live);
      const path = window.location.pathname.replace(/\/+$/, "") || "/";
      // The real player renders as a full-screen overlay, not its own route —
      // the URL stays on "/", "/movies", etc. while it's open. So a path being
      // a "browse route" must not win over an actually-open player, or every
      // title played from Home/Movies/TV/Anime gets stuck reporting "browsing"
      // even though a real, unmuted video is playing right there.
      const playerOpen = document.body.hasAttribute("data-player-open");
      const browsing = WWD_BROWSE_PATHS.has(path) && !playerOpen;
      // The real player is a cross-origin provider iframe, so there's no
      // <video> element this page can read directly — data-player-open (set
      // by the player overlay itself, only for real, unmuted playback, never
      // muted autoplay previews) is the only reliable signal here.
      const playing = playerOpen && !browsing;
      if (playing) {
        lastPlayingAt = Date.now();
        if (!playStartedAt) playStartedAt = Date.now();
        // Playback supplies the media clock; browsing starts fresh after it.
        browseStartedAt = 0;
      } else {
        playStartedAt = 0;
        if (!browseStartedAt) browseStartedAt = Date.now();
      }

      // The player overlay exposes what it's actually playing on document.body
      // (data-presence-*) — document.title never changes for it, since it's an
      // overlay rather than a route, so it can't be used as the title source.
      const presenceTitle = document.body.getAttribute("data-presence-title") || undefined;
      const presenceMediaType = document.body.getAttribute("data-presence-media-type") || undefined;
      const presenceSeason = document.body.getAttribute("data-presence-season");
      const presenceEpisode = document.body.getAttribute("data-presence-episode");
      const presenceEpisodeTitle = document.body.getAttribute("data-presence-episode-title") || undefined;
      const presencePosition = Number(document.body.getAttribute("data-presence-position"));
      const presenceDuration = Number(document.body.getAttribute("data-presence-duration"));
      const hasClock = playing && Number.isFinite(presencePosition) && presencePosition >= 0;

      const details = playing
        ? presenceTitle || wwdTitle() || "Watching on WatchWave"
        : "Browsing on WatchWave";
      let state: string | undefined;
      if (playing && presenceMediaType && presenceMediaType !== "movie" && presenceSeason && presenceEpisode) {
        state = `S${presenceSeason}:E${presenceEpisode}${presenceEpisodeTitle ? ` — ${presenceEpisodeTitle}` : ""}`;
      }

      const payload: Record<string, unknown> = {
        details: details.slice(0, 128),
        anonymous,
        largeImage:
          settings.showPoster && !anonymous
            ? (wwdPoster() ?? PRESENCE_LOGO_ASSET)
            : PRESENCE_LOGO_ASSET,
        largeImageText: anonymous
          ? "WatchWave"
          : ((playing && presenceTitle) || page || "WatchWave"),
      };
      if (!anonymous && state) payload.state = state.slice(0, 128);
      else if (!anonymous && playing) payload.state = presenceMediaType === "movie" ? "Movie" : "Series";
      else if (!anonymous && page) payload.state = page.slice(0, 128);
      if (playing) {
        payload.smallImage = "play";
        // Whole seconds keep the payload stable between refreshes: the offset is
        // constant while playback advances, so Discord is not re-timed each tick.
        if (hasClock && settings.showTime !== "off" && presenceDuration > 0) {
          // Start + end together makes Discord draw the progress bar.
          const start = Date.now() - presencePosition * 1000;
          payload.startTimestamp = Math.round(start);
          payload.endTimestamp = Math.round(start + presenceDuration * 1000);
        } else if (hasClock && settings.showTime === "elapsed") {
          payload.startTimestamp = Math.round(Date.now() - presencePosition * 1000);
        } else if (!hasClock && settings.showTime !== "off") {
          // No provider progress message yet: count from when playback began.
          payload.startTimestamp = playStartedAt;
        }
        if (hasClock && settings.showTime === "remaining" && presenceDuration > 0) {
          payload.endTimestamp = Math.round(
            Date.now() + Math.max(0, presenceDuration - presencePosition) * 1000,
          );
        }
      } else if (browseStartedAt && settings.showTime !== "off") {
        payload.startTimestamp = browseStartedAt;
      }
      if (settings.showButton) {
        payload.buttons = [{ label: "Watch on WatchWave", url: "https://watchwave.pro" }];
      }
      return { payload, playing, settings, browsing };
    };

    const refreshPresence = (force = false): void => {
      if (!document.body) return; // page still loading; the next tick retries
      const { payload, playing, settings, browsing } = buildPayload();
      if (!settings.enabled) {
        if (lastSent) void api.presence.clear();
        lastSent = "";
        return;
      }
      const now = Date.now();
      const idle =
        settings.idleTimeoutMinutes > 0 &&
        now - lastActivityAt > settings.idleTimeoutMinutes * 60_000;
      const pausedTooLong =
        !browsing &&
        !playing &&
        settings.hideWhenPausedMinutes > 0 &&
        now - lastPlayingAt > settings.hideWhenPausedMinutes * 60_000;
      if (idle || pausedTooLong) {
        if (!clearedForIdle) {
          void api.presence.clear();
          lastSent = "";
          clearedForIdle = true;
        }
        return;
      }
      clearedForIdle = false;
      const json = JSON.stringify(payload);
      // Push when something changed (or on demand). An identical payload is only
      // re-sent as a rare keepalive — the explicit timestamps above mean it never
      // restarts Discord's elapsed counter.
      if (!force && json === lastSent && now - lastSentAt < 120_000) return;
      lastSent = json;
      lastSentAt = now;
      void api.presence.send(payload as unknown as PresencePayload).catch(() => undefined);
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
    for (const method of ["pushState", "replaceState"] as const) {
      const original = history[method];
      history[method] = function (this: History, ...args: Parameters<typeof original>) {
        const result = original.apply(this, args);
        window.setTimeout(() => refreshPresence(true), 500);
        return result;
      } as typeof original;
    }
    refreshPresence();
  }, 100);
}

startPresenceTracker();

// ── Discord settings tab ────────────────────────────────────────────────────
// The hosted site has no Discord settings UI, so the desktop shell injects a
// "Discord" entry into the Settings sidebar on /profile plus a matching panel.
// Everything is plain DOM + inline styles (no website code is touched) and all
// values persist through the same `ww_discord_presence_v1` localStorage key the
// presence tracker reads.

const WWD_SETTINGS_KEY = "ww_discord_presence_v1";

function wwdReadSettings(): WwdSettings {
  return wwdRead();
}

function wwdWriteSettings(patch: Partial<WwdSettings>): void {
  try {
    const current = wwdRead();
    const next = { ...current, ...patch };
    window.localStorage.setItem(WWD_SETTINGS_KEY, JSON.stringify(next));
  } catch {
    // storage unavailable — ignore
  }
}

const DISCORD_ICON_SVG =
  '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="display:block"><line x1="6" x2="10" y1="11" y2="11"/><line x1="8" x2="8" y1="9" y2="13"/><line x1="15" x2="15.01" y1="12" y2="12"/><line x1="18" x2="18.01" y1="10" y2="10"/><path d="M17.32 5H6.68a4 4 0 0 0-3.98 3.59C2.6 9.42 2 14.46 2 16a3 3 0 0 0 3 3c1 0 1.5-.5 2-1l1.41-1.42A2 2 0 0 1 9.83 16h4.34a2 2 0 0 1 1.41.58L17 18c.5.5 1 1 2 1a3 3 0 0 0 3-3c0-1.54-.6-6.58-.68-7.26A4 4 0 0 0 17.32 5z"/></svg>';

// The panel mirrors the site's own settings design system (see
// src/routes/profile.tsx): Section/Row/Toggle/ChoiceButtons/Btn. The CSS below
// reproduces those Tailwind styles since the site can't be imported here.
const WWD_CSS = `
.wwd-section{margin-top:32px}.wwd-section:first-child{margin-top:0}
.wwd-h2{font-size:22px;font-weight:700;letter-spacing:-0.01em;color:#fff}
.wwd-desc{margin-top:4px;max-width:672px;font-size:15px;line-height:1.625;color:#9b9b9b}
.wwd-rows{margin-top:10px}
.wwd-row{display:flex;align-items:center;gap:14px;min-height:50px;padding:11px 0;border-bottom:1px solid #2c2c2c}
.wwd-row:last-child{border-bottom:0}
.wwd-row.stack{flex-direction:column;align-items:stretch}
.wwd-row-main{flex:1;min-width:0}
.wwd-row-label{font-size:18px;font-weight:700;line-height:22px;color:#fff}
.wwd-row-desc{margin-top:3px;font-size:15px;line-height:21px;color:#9b9b9b}
.wwd-row-ctl{display:flex;align-items:center;gap:10px;flex-shrink:0;min-width:0;max-width:100%}
.wwd-toggle{position:relative;display:block;box-sizing:border-box;width:50px;min-width:50px;max-width:50px;height:28px;min-height:28px;max-height:28px;flex:0 0 50px;padding:0;border:0;border-radius:999px;appearance:none;-webkit-appearance:none;line-height:0;cursor:pointer;transition:background-color .2s;background:#3a3a3a}
.wwd-toggle[aria-checked="true"]{background:#ececec}
.wwd-toggle:disabled{cursor:not-allowed;opacity:.4}
.wwd-knob{position:absolute;display:block;border-radius:50%;transition:left .2s,background-color .2s;left:4px;top:4px;width:20px;height:20px;background:#fff}
.wwd-toggle[aria-checked="true"] .wwd-knob{left:26px;background:#171717}
.wwd-seg{display:flex;align-items:center;gap:2px;max-width:100%;overflow-x:auto;border-radius:999px;background:#242424;padding:4px;scrollbar-width:none}
.wwd-seg::-webkit-scrollbar{display:none}
.wwd-seg button{min-height:36px;flex-shrink:0;border:0;border-radius:999px;padding:7px 16px;font-size:16px;font-weight:600;color:rgba(255,255,255,.75);background:transparent;cursor:pointer;transition:background-color .15s,color .15s}
.wwd-seg button:hover{background:rgba(255,255,255,.08);color:#fff}
.wwd-seg button[aria-pressed="true"]{background:#ededed;color:#171717}
.wwd-field{box-sizing:border-box;height:44px;width:88px;flex-shrink:0;border:0;border-radius:8px;background:#202020;padding:0 14px;font-size:15px;font-weight:700;color:#fff;outline:none;appearance:textfield;-moz-appearance:textfield}
.wwd-field::-webkit-outer-spin-button,.wwd-field::-webkit-inner-spin-button{-webkit-appearance:none;margin:0}
.wwd-field:focus-visible{box-shadow:0 0 0 2px rgba(255,255,255,.7)}
.wwd-unit{font-size:15px;font-weight:600;color:#9b9b9b;white-space:nowrap}
.wwd-status{font-size:15px;font-weight:700;color:#9b9b9b}
.wwd-status.ok{color:#ececec}
.wwd-danger{color:#f0766a}
@media(min-width:640px){.wwd-row.stack{flex-direction:row;align-items:center}.wwd-row.stack .wwd-row-ctl{flex-shrink:0}}
`;

function wwdEnsureStyle(): void {
  if (document.getElementById("wwd-settings-style")) return;
  const style = document.createElement("style");
  style.id = "wwd-settings-style";
  style.textContent = WWD_CSS;
  (document.head ?? document.documentElement).appendChild(style);
}

function wwdEl<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

function wwdRow(
  label: string,
  control: HTMLElement | null,
  opts?: { description?: string; stack?: boolean; danger?: boolean },
): HTMLElement {
  const row = wwdEl("div", `wwd-row${opts?.stack ? " stack" : ""}`);
  const main = wwdEl("div", "wwd-row-main");
  main.appendChild(
    wwdEl("div", `wwd-row-label${opts?.danger ? " wwd-danger" : ""}`, label),
  );
  if (opts?.description) {
    main.appendChild(wwdEl("p", "wwd-row-desc", opts.description));
  }
  row.appendChild(main);
  if (control) {
    const ctl = wwdEl("div", "wwd-row-ctl");
    ctl.appendChild(control);
    row.appendChild(ctl);
  }
  return row;
}

function wwdToggle(
  label: string,
  checked: boolean,
  onChange: (v: boolean) => void,
): HTMLButtonElement {
  const btn = wwdEl("button", "wwd-toggle") as HTMLButtonElement;
  btn.type = "button";
  btn.setAttribute("role", "switch");
  btn.setAttribute("aria-checked", String(checked));
  btn.setAttribute("aria-label", label);
  const knob = wwdEl("span", "wwd-knob");
  knob.setAttribute("aria-hidden", "true");
  btn.appendChild(knob);
  btn.addEventListener("click", () => {
    const next = btn.getAttribute("aria-checked") !== "true";
    btn.setAttribute("aria-checked", String(next));
    onChange(next);
  });
  return btn;
}

function wwdSegmented(
  label: string,
  value: string,
  options: { value: string; label: string }[],
  onChange: (v: string) => void,
): HTMLElement {
  const group = wwdEl("div", "wwd-seg");
  group.setAttribute("role", "group");
  group.setAttribute("aria-label", label);
  for (const opt of options) {
    const btn = wwdEl("button", undefined, opt.label) as HTMLButtonElement;
    btn.type = "button";
    btn.setAttribute("aria-pressed", String(opt.value === value));
    btn.addEventListener("click", () => {
      for (const b of Array.from(group.children)) {
        b.setAttribute("aria-pressed", "false");
      }
      btn.setAttribute("aria-pressed", "true");
      onChange(opt.value);
    });
    group.appendChild(btn);
  }
  return group;
}

function wwdNumField(
  value: number,
  min: number,
  max: number,
  onChange: (v: number) => void,
): HTMLElement {
  const wrap = wwdEl("span", "wwd-row-ctl");
  const input = wwdEl("input", "wwd-field") as HTMLInputElement;
  input.type = "number";
  input.min = String(min);
  input.max = String(max);
  input.value = String(value);
  input.setAttribute("aria-label", "Minutes");
  input.addEventListener("change", () => {
    const n = Math.min(max, Math.max(min, Math.round(Number(input.value) || 0)));
    input.value = String(n);
    onChange(n);
  });
  wrap.appendChild(input);
  wrap.appendChild(wwdEl("span", "wwd-unit", "min"));
  return wrap;
}

function buildDiscordPanel(): { panel: HTMLElement; refresh: () => void } {
  wwdEnsureStyle();
  const settings = wwdReadSettings();
  const panel = wwdEl("div", "ww-motion-enter");

  const section = wwdEl("section", "wwd-section");
  section.appendChild(wwdEl("h2", "wwd-h2", "Discord"));
  section.appendChild(
    wwdEl(
      "p",
      "wwd-desc",
      "Shows your WatchWave activity on your Discord profile. Requires Discord to be running on this PC. Titles playing inside the video player are only visible to others once the site reports them.",
    ),
  );

  const rows = wwdEl("div", "wwd-rows");

  const statusRow = wwdRow("Connection", null);
  const status = wwdEl("span", "wwd-status", "Checking…");
  const statusCtl = wwdEl("div", "wwd-row-ctl");
  statusCtl.appendChild(status);
  statusRow.appendChild(statusCtl);
  rows.appendChild(statusRow);

  const statusUnsub = api.presence.onStatus((s) => {
    status.textContent = s.connected ? "Connected" : "Not connected";
    status.classList.toggle("ok", s.connected);
  });

  rows.appendChild(
    wwdRow(
      "Rich presence",
      wwdToggle("Rich presence", settings.enabled, (v) => {
        wwdWriteSettings({ enabled: v });
        if (!v) {
          void api.presence.clear();
        } else if (settings.enabled && api.presence.patch) {
          void api.presence.patch({
            anonymous: settings.anonymous,
            alwaysAnonymousLiveSports: settings.alwaysAnonymousLiveSports,
            idleTimeoutMinutes: settings.idleTimeoutMinutes,
          });
        }
      }),
      { description: "Show your WatchWave activity on Discord." },
    ),
  );
  rows.appendChild(
    wwdRow(
      "Anonymous mode",
      wwdToggle("Anonymous mode", settings.anonymous, (v) =>
        wwdWriteSettings({ anonymous: v }),
      ),
      { description: "Hide what you're watching; only the WatchWave logo is shown." },
    ),
  );
  rows.appendChild(
    wwdRow(
      "Show title poster",
      wwdToggle("Show title poster", settings.showPoster, (v) =>
        wwdWriteSettings({ showPoster: v }),
      ),
      { description: "Use the title's poster art as the Discord image." },
    ),
  );
  rows.appendChild(
    wwdRow(
      "Time display",
      wwdSegmented(
        "Time display",
        settings.showTime,
        [
          { value: "elapsed", label: "Elapsed" },
          { value: "remaining", label: "Remaining" },
          { value: "off", label: "Off" },
        ],
        (v) => wwdWriteSettings({ showTime: v }),
      ),
      { description: "Show how long you've been watching, or time left.", stack: true },
    ),
  );
  rows.appendChild(
    wwdRow(
      "WatchWave button",
      wwdToggle("WatchWave button", settings.showButton, (v) =>
        wwdWriteSettings({ showButton: v }),
      ),
      { description: "Add a button that opens watchwave.pro." },
    ),
  );
  rows.appendChild(
    wwdRow(
      "Always anonymous on live & sports",
      wwdToggle(
        "Always anonymous on live & sports",
        settings.alwaysAnonymousLiveSports,
        (v) => wwdWriteSettings({ alwaysAnonymousLiveSports: v }),
      ),
      { description: "Never show live or sports titles to other people." },
    ),
  );
  rows.appendChild(
    wwdRow(
      "Hide when paused",
      wwdNumField(settings.hideWhenPausedMinutes, 0, 240, (v) =>
        wwdWriteSettings({ hideWhenPausedMinutes: v }),
      ),
      {
        description: "Clear presence after being paused this long (0 = never).",
        stack: true,
      },
    ),
  );
  rows.appendChild(
    wwdRow(
      "Idle timeout",
      wwdNumField(settings.idleTimeoutMinutes, 0, 240, (v) =>
        wwdWriteSettings({ idleTimeoutMinutes: v }),
      ),
      { description: "Clear presence after this much inactivity (0 = never).", stack: true },
    ),
  );
  // Mirror the desktop default: RPC on, anonymous on live/sports, never idle.
  wwdWriteSettings({
    enabled: true,
    anonymous: true,
    alwaysAnonymousLiveSports: true,
    idleTimeoutMinutes: 0,
  });
  if (api.presence.patch) {
    void api.presence.patch({
      anonymous: true,
      alwaysAnonymousLiveSports: true,
      idleTimeoutMinutes: 0,
    });
  }

  section.appendChild(rows);
  panel.appendChild(section);

  return {
    panel,
    refresh: () => statusUnsub(),
  };
}

const DISCORD_TAB_ID = "ww-discord-tab";
const DISCORD_PANEL_ID = "ww-discord-panel";

function installDiscordSettings(): void {
  if (typeof document === "undefined") return;
  // The site now renders its own Discord tab inside Settings (and marks it), so
  // never inject a second one. The selectors below only exist while the
  // Settings sheet is open, whatever route it was opened from — the old
  // "/profile" path check broke that once Settings became a modal.
  if (
    document.querySelector("[data-ww-discord-settings-support]") ||
    (window as unknown as { __wwDiscordSettingsNative?: boolean }).__wwDiscordSettingsNative
  ) {
    return;
  }

  const nav = document.querySelector('nav[aria-label="Settings sections"]');
  const main = document.querySelector("main[data-settings-scroll]");
  if (!nav || !main) return;
  if (nav.contains(document.getElementById(DISCORD_TAB_ID))) return;
  const stale = document.getElementById(DISCORD_PANEL_ID);
  if (stale) stale.remove();

  // ── Sidebar entry, styled like the site's own tab buttons ──
  const tabBtn = document.createElement("button");
  tabBtn.id = DISCORD_TAB_ID;
  tabBtn.type = "button";
  tabBtn.className =
    "group flex h-12 w-full shrink-0 items-center gap-3 whitespace-nowrap border-b border-white/[0.06] px-1 text-left text-base font-bold transition-colors duration-150 last:border-b-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70 md:h-9 md:gap-2 md:rounded-full md:border-b-0 md:px-3 md:text-sm text-white hover:bg-white/[0.06]";
  const iconSpan = document.createElement("span");
  iconSpan.style.cssText =
    "display:inline-flex;flex-shrink:0;width:20px;height:20px;align-items:center;justify-content:center;overflow:visible;line-height:0;";
  iconSpan.innerHTML = DISCORD_ICON_SVG;
  const label = document.createElement("span");
  label.className = "min-w-0 flex-1 truncate";
  label.textContent = "Discord";
  tabBtn.appendChild(iconSpan);
  tabBtn.appendChild(label);
  nav.appendChild(tabBtn);

  // ── Panel appended inside the settings scroll area ──
  const { panel } = buildDiscordPanel();
  panel.id = DISCORD_PANEL_ID;
  panel.style.display = "none";
  main.appendChild(panel);

  const reactContent = () =>
    Array.from(main.children).filter(
      (el): el is HTMLElement => el instanceof HTMLElement && el.id !== DISCORD_PANEL_ID,
    );

  const activate = () => {
    tabBtn.setAttribute("aria-current", "page");
    tabBtn.classList.add("md:bg-[#353535]");
    for (const el of reactContent()) el.style.display = "none";
    panel.style.display = "block";
    panel.classList.remove("ww-motion-enter");
    void panel.offsetWidth;
    panel.classList.add("ww-motion-enter");
  };
  const deactivate = () => {
    tabBtn.removeAttribute("aria-current");
    tabBtn.classList.remove("md:bg-[#353535]");
    panel.style.display = "none";
    for (const el of reactContent()) el.style.display = "";
  };

  tabBtn.addEventListener("click", activate);
  // Any real settings tab click returns control to the site.
  nav.addEventListener("click", (e) => {
    if (e.target instanceof Node && tabBtn.contains(e.target)) return;
    deactivate();
  });
  // Search mode hides the nav; leave Discord mode when it opens.
  const searchInput = document.querySelector('input[aria-label="Search settings"]');
  searchInput?.addEventListener("input", deactivate);

  // If the user lands on /profile?tab=discord style links later, nothing
  // else is needed — the tab is opt-in via the sidebar entry.
}

// SPA navigation keeps the same document, so poll lightly and inject whenever
// the settings page is (re)mounted.
if (typeof window !== "undefined") {
  setInterval(installDiscordSettings, 1200);
  installDiscordSettings();
}
