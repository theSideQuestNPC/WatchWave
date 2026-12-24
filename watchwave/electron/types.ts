// =============================================================
// electron/types.ts — shared contract between main, preload and the page.
//
// Nothing here touches Node.js at runtime: preload only uses these types
// and the IPC channel constants.
// =============================================================

/** IPC channel names, shared so both sides stay in sync. */
export const IPC = {
  presenceUpdate: "presence:update",
  presenceClear: "presence:clear",
  presenceStatus: "presence:status",
  presenceGetStatus: "presence:get-status",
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
  appReady: "app-ready",
  appError: "app-error",
  appRetry: "app:retry",
  chromeCss: "chrome:css",
  presencePatch: "presence:patch",
  downloadsGetFolder: "downloads:get-folder",
  downloadsChooseFolder: "downloads:choose-folder",
  downloadsList: "downloads:list",
  downloadsReveal: "downloads:reveal",
  downloadsDelete: "downloads:delete",
  downloadsActive: "downloads:active",
  downloadsPause: "downloads:pause",
  downloadsResume: "downloads:resume",
  downloadsCancel: "downloads:cancel",
} as const;

export type MediaCommand =
  | "play"
  | "pause"
  | "toggle-playback"
  | "previous"
  | "next"
  | "volume-up"
  | "volume-down";

export interface PresenceButton {
  label: string;
  url: string;
}

/** Untrusted payload sent by the page; validated in the main process. */
export interface PresencePayload {
  details: string;
  state?: string;
  largeImage?: string;
  largeImageText?: string;
  smallImage?: "logo" | "play" | "pause";
  startTimestamp?: number;
  endTimestamp?: number;
  buttons?: PresenceButton[];
  anonymous: boolean;
  /** Keep live TV / sports anonymous even when the page would show them. */
  alwaysAnonymousLiveSports?: boolean;
  /** Minutes of idle time before clearing presence; 0 = never. */
  idleTimeoutMinutes?: number;
}

export interface PresenceStatus {
  connected: boolean;
}

export interface MediaResult {
  ok: boolean;
  viaWebsite?: boolean;
  reason?: string;
}

export interface ShortcutInfo {
  action: string;
  accelerator: string;
  registered: boolean;
}

export interface PipStatus {
  active: boolean;
  supported: boolean;
  reason?: string;
}

export interface AppInfo {
  version: string;
  appUrl: string;
  platform: string;
  packaged: boolean;
}

export interface AppError {
  title: string;
  message: string;
  /** Which shell view to paint: a connectivity problem or a general failure. */
  kind?: "offline" | "error";
}

export interface DownloadEntry {
  name: string;
  size: number;
  mtimeMs: number;
  playable: boolean;
}

export interface ActiveDownload {
  id: string;
  name: string;
  receivedBytes: number;
  totalBytes: number;
  state: "progressing" | "paused" | "interrupted" | "completed" | "cancelled";
  startTime: number;
}

/** The only object exposed to the page via contextBridge. */
export interface WatchWaveBridge {
  presence: {
    send: (payload: PresencePayload) => Promise<void>;
    clear: () => Promise<void>;
    getStatus: () => Promise<PresenceStatus>;
    onStatus: (callback: (status: PresenceStatus) => void) => () => void;
    patch: (patch: PresencePayload) => Promise<void>;
  };
  media: {
    play: () => Promise<MediaResult>;
    pause: () => Promise<MediaResult>;
    togglePlayback: () => Promise<MediaResult>;
    previous: () => Promise<MediaResult>;
    next: () => Promise<MediaResult>;
    volumeUp: () => Promise<MediaResult>;
    volumeDown: () => Promise<MediaResult>;
    registerBridge: () => void;
    onCommand: (callback: (command: MediaCommand) => void) => () => void;
  };
  shortcuts: {
    list: () => Promise<ShortcutInfo[]>;
    onCommand: (callback: (action: string) => void) => () => void;
  };
  pip: {
    enter: () => Promise<PipStatus>;
    exit: () => Promise<PipStatus>;
    toggle: () => Promise<PipStatus>;
    getStatus: () => Promise<PipStatus>;
  };
  appInfo: {
    getInfo: () => Promise<AppInfo>;
  };
  /** Backwards-compatible alias for appInfo. */
  app: {
    getInfo: () => Promise<AppInfo>;
  };
  onAppReady: (callback: () => void) => () => void;
  onAppError: (callback: (error: AppError) => void) => () => void;
  downloads: {
    getFolder: () => Promise<string>;
    chooseFolder: () => Promise<string>;
    list: () => Promise<DownloadEntry[]>;
    reveal: (name: string) => Promise<void>;
    delete: (name: string) => Promise<boolean>;
    /** URL to hand a <video>/<a> element for in-app playback or opening the file. */
    playUrl: (name: string) => string;
    active: () => Promise<ActiveDownload[]>;
    pause: (id: string) => Promise<void>;
    resume: (id: string) => Promise<void>;
    cancel: (id: string) => Promise<void>;
  };
}

declare global {
  interface Window {
    watchwave?: WatchWaveBridge;
    watchwaveDesktop?: WatchWaveBridge;
  }
}
