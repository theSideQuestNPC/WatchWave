// =============================================================
// electron/presence.ts — Discord Rich Presence.
//
// Lazy connection, exponential reconnect (5s → 60s), one setActivity call
// every 15 seconds at most, newest payload wins. Discord being closed is a
// normal condition and is never allowed to crash the app.
// =============================================================

import type { PresenceButton, PresencePayload, PresenceStatus } from "./types";

const DEFAULT_CLIENT_ID = "1573373026404278312";
const DISCORD_CLIENT_ID = (process.env.DISCORD_CLIENT_ID || DEFAULT_CLIENT_ID).trim();

const MIN_ACTIVITY_INTERVAL_MS = 15_000;
const INITIAL_RETRY_MS = 5_000;
const MAX_RETRY_MS = 60_000;
const WATCHING_ACTIVITY_TYPE = 3;

/** Discord image asset keys for large images. */
const LARGE_IMAGE_KEYS: Record<string, string> = {
  logo: "watchwave_logo",
  watchwave_logo: "watchwave_logo",
};

/** Discord image asset keys for small images. */
const SMALL_IMAGE_KEYS: Record<string, string> = {
  logo: "watchwave_logo",
  watchwave_logo: "watchwave_logo",
  play: "play",
  pause: "pause",
};

const WATCHWAVE_URL = "https://watchwave.pro";

interface DiscordActivity {
  type: number;
  /** 2 = the member list shows "Watching <details>" instead of the app name. */
  statusDisplayType: number;
  details: string;
  state?: string;
  largeImageKey: string;
  largeImageText: string;
  smallImageKey?: string;
  startTimestamp?: number;
  endTimestamp?: number;
  buttons?: PresenceButton[];
  instance: boolean;
}

// The shape of the @xhayper/discord-rpc Client we rely on. Typed loosely so
// the module can be loaded dynamically regardless of its export format.
interface DiscordClientLike {
  on(event: string, listener: (...args: unknown[]) => void): void;
  login(): Promise<unknown>;
  destroy(): Promise<void>;
  user?: {
    setActivity(activity: DiscordActivity, pid?: number): Promise<unknown>;
    clearActivity(pid?: number): Promise<unknown>;
  } | null;
}

type DiscordClientCtor = new (options: { clientId: string }) => DiscordClientLike;

function clean(value: unknown): string {
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
}

function isHttpsUrl(value: string, maxLength = 256): boolean {
  if (value.length > maxLength) return false;
  try {
    const url = new URL(value);
    return url.protocol === "https:";
  } catch {
    return false;
  }
}

function isButton(value: unknown): value is PresenceButton {
  if (!value || typeof value !== "object") return false;
  const button = value as PresenceButton;
  const label = clean(button.label);
  const url = clean(button.url);
  return label.length >= 1 && label.length <= 32 && isHttpsUrl(url);
}

function validTimestamp(value: unknown): number | undefined {
  if (typeof value !== "number" || !Number.isFinite(value)) return undefined;
  if (value <= 0 || value > 9_999_999_999_999) return undefined;
  return Math.trunc(value);
}

/**
 * Validate an untrusted payload from the renderer. Returns null when the
 * payload is malformed so the caller can reject it without throwing.
 */
export function validatePresencePayload(raw: unknown): PresencePayload | null {
  if (!raw || typeof raw !== "object") return null;
  const input = raw as Record<string, unknown>;

  const details = clean(input.details);
  if (details.length < 2 || details.length > 128) return null;

  const state = input.state == null ? undefined : clean(input.state);
  if (state != null && (state.length < 2 || state.length > 128)) return null;

  const largeImage = input.largeImage == null ? undefined : clean(input.largeImage);
  if (largeImage != null) {
    const allowedKey = largeImage in LARGE_IMAGE_KEYS;
    if (!allowedKey && !isHttpsUrl(largeImage)) return null;
  }

  const largeImageText =
    input.largeImageText == null ? undefined : clean(input.largeImageText).slice(0, 128);

  const smallImage =
    input.smallImage === "logo" || input.smallImage === "play" || input.smallImage === "pause"
      ? input.smallImage
      : undefined;

  const startTimestamp = validTimestamp(input.startTimestamp);
  const endTimestamp = validTimestamp(input.endTimestamp);
  if (startTimestamp != null && endTimestamp != null && endTimestamp <= startTimestamp) {
    return null;
  }

  const buttons = Array.isArray(input.buttons)
    ? input.buttons.filter(isButton).slice(0, 2)
    : undefined;

  return {
    details,
    ...(state ? { state } : {}),
    ...(largeImage ? { largeImage } : {}),
    ...(largeImageText ? { largeImageText } : {}),
    ...(smallImage ? { smallImage } : {}),
    ...(startTimestamp != null ? { startTimestamp } : {}),
    ...(endTimestamp != null ? { endTimestamp } : {}),
    ...(buttons?.length ? { buttons } : {}),
    anonymous: input.anonymous === true,
    alwaysAnonymousLiveSports: input.alwaysAnonymousLiveSports === true,
    idleTimeoutMinutes:
      typeof input.idleTimeoutMinutes === "number" && Number.isFinite(input.idleTimeoutMinutes)
        ? Math.round(input.idleTimeoutMinutes)
        : undefined,
  };
}

function largeImageKey(value: string | undefined): string {
  if (!value) return "watchwave_logo";
  if (value === "logo") return "watchwave_logo";
  return LARGE_IMAGE_KEYS[value] ?? value;
}

function smallImageKey(value: string | undefined): string | undefined {
  if (!value) return undefined;
  return SMALL_IMAGE_KEYS[value] ?? value;
}

function isWatchwaveButton(button: PresenceButton): boolean {
  try {
    const url = new URL(button.url);
    if (url.protocol !== "https:") return false;
    const host = url.hostname.replace(/^www\./, "").toLowerCase();
    return host === "watchwave.pro";
  } catch {
    return false;
  }
}

/** Public payload → Discord activity, with anonymous mode enforced here. */
function toActivity(payload: PresencePayload): DiscordActivity {
  // Anonymous mode: the site may not pick custom artwork or arbitrary links.
  const buttons = payload.anonymous
    ? (payload.buttons ?? []).filter(isWatchwaveButton).slice(0, 1)
    : (payload.buttons ?? []).slice(0, 2);

  // Always prepend the "Watch on WatchWave for free" button.
  const watchwaveButton: PresenceButton = {
    label: "Watch on WatchWave for free",
    url: WATCHWAVE_URL,
  };
  const allButtons = [watchwaveButton, ...buttons].slice(0, 2);

  // Use the payload's details directly — the preload already distinguishes
  // "Watching on WatchWave" (playing) from "Browsing on WatchWave" (not playing).
  const activity: DiscordActivity = {
    type: WATCHING_ACTIVITY_TYPE,
    statusDisplayType: 2,
    details: payload.details,
    largeImageKey: payload.anonymous ? "watchwave_logo" : largeImageKey(payload.largeImage),
    largeImageText: payload.anonymous ? "WatchWave" : (payload.largeImageText ?? "WatchWave"),
    instance: false,
  };
  if (payload.state) activity.state = payload.state;
  if (payload.startTimestamp != null) activity.startTimestamp = payload.startTimestamp;
  if (payload.endTimestamp != null) activity.endTimestamp = payload.endTimestamp;
  const smallKey = smallImageKey(payload.smallImage);
  if (smallKey) activity.smallImageKey = smallKey;
  if (allButtons.length) activity.buttons = allButtons;
  return activity;
}

export class PresenceManager {
  private client: DiscordClientLike | null = null;
  private clientCtor: DiscordClientCtor | null = null;
  private connecting = false;
  private connected = false;
  private started = false;
  private destroyed = false;
  private pending: PresencePayload | null = null;
  private flushTimer: NodeJS.Timeout | null = null;
  private retryTimer: NodeJS.Timeout | null = null;
  private retryDelay = INITIAL_RETRY_MS;
  private lastActivityAt = 0;
  private listeners = new Set<(status: PresenceStatus) => void>();

  get configured(): boolean {
    return DISCORD_CLIENT_ID !== DEFAULT_CLIENT_ID && DISCORD_CLIENT_ID.length > 0;
  }

  getStatus(): PresenceStatus {
    return { connected: this.connected };
  }

  /** Connect at app start so settings can report whether Discord is running. */
  start(): void {
    if (this.destroyed || this.started) return;
    this.started = true;
    this.ensureConnected();
  }

  onStatus(listener: (status: PresenceStatus) => void): () => void {
    this.listeners.add(listener);
    listener(this.getStatus());
    return () => this.listeners.delete(listener);
  }

  private emitStatus(): void {
    const status = this.getStatus();
    for (const listener of this.listeners) {
      try {
        listener(status);
      } catch {
        // A broken listener must not break presence.
      }
    }
  }

  /** Accept a payload from the page. Returns false when validation fails. */
  update(raw: unknown): boolean {
    if (this.destroyed) return false;
    const payload = validatePresencePayload(raw);
    if (!payload) return false;
    this.pending = payload;
    this.ensureConnected();
    this.scheduleFlush();
    return true;
  }

  clear(): void {
    this.pending = null;
    if (this.flushTimer) {
      clearTimeout(this.flushTimer);
      this.flushTimer = null;
    }
    const client = this.client;
    if (!client || !this.connected) return;
    this.lastActivityAt = Date.now();
    void Promise.resolve(client.user?.clearActivity()).catch(() => {
      this.handleDisconnect();
    });
  }

  private scheduleFlush(): void {
    if (this.flushTimer) return;
    const elapsed = Date.now() - this.lastActivityAt;
    const wait = Math.max(0, MIN_ACTIVITY_INTERVAL_MS - elapsed);
    this.flushTimer = setTimeout(() => {
      this.flushTimer = null;
      void this.flush();
    }, wait);
  }

  private async flush(): Promise<void> {
    if (this.destroyed || !this.pending) return;
    if (!this.client || !this.connected) {
      this.ensureConnected();
      return;
    }
    const payload = this.pending;
    this.pending = null;

    // Desktop-default enforcement: live TV / sports stay anonymous and the
    // presence never gets cleared by an idle timeout.
    const effectivePayload = {
      ...payload,
      anonymous: payload.anonymous ?? payload.alwaysAnonymousLiveSports ?? false,
      alwaysAnonymousLiveSports: true,
      idleTimeoutMinutes: 0,
    };

    this.lastActivityAt = Date.now();
    try {
      await this.client.user?.setActivity(toActivity(effectivePayload));
    } catch {
      this.handleDisconnect();
      this.pending = this.pending ?? payload;
      this.scheduleReconnect();
    }
  }

  private ensureConnected(): void {
    if (this.destroyed) return;
    if (this.connecting || this.connected || this.client) {
      if (this.connected) void this.flush();
      return;
    }
    this.connecting = true;
    void this.connect();
  }

  private async loadClientCtor(): Promise<DiscordClientCtor | null> {
    if (this.clientCtor) return this.clientCtor;
    try {
      const mod = (await import("@xhayper/discord-rpc")) as unknown as {
        Client?: DiscordClientCtor;
      };
      this.clientCtor = mod.Client ?? null;
    } catch {
      this.clientCtor = null;
    }
    return this.clientCtor;
  }

  private async connect(): Promise<void> {
    try {
      const Ctor = await this.loadClientCtor();
      if (!Ctor || this.destroyed) throw new Error("discord-rpc unavailable");

      const client = new Ctor({ clientId: DISCORD_CLIENT_ID });
      client.on("ready", () => {
        this.connecting = false;
        this.connected = true;
        this.retryDelay = INITIAL_RETRY_MS;
        this.emitStatus();
        if (this.pending) {
          this.lastActivityAt = 0;
          this.scheduleFlush();
        }
      });
      client.on("disconnected", () => this.handleDisconnect());

      await client.login();
      this.client = client;
      this.connecting = false;

      // Some library versions resolve login before emitting "ready".
      if (!this.connected) {
        this.connected = true;
        this.retryDelay = INITIAL_RETRY_MS;
        this.emitStatus();
        if (this.pending) {
          this.lastActivityAt = 0;
          this.scheduleFlush();
        }
      }
    } catch {
      this.connecting = false;
      this.connected = false;
      this.client = null;
      this.emitStatus();
      this.scheduleReconnect();
    }
  }

  private handleDisconnect(): void {
    this.client = null;
    this.connecting = false;
    if (this.connected) {
      this.connected = false;
      this.emitStatus();
    }
    if (!this.destroyed && (this.pending || this.started || this.retryTimer)) {
      this.scheduleReconnect();
    }
  }

  private scheduleReconnect(): void {
    if (this.destroyed || this.retryTimer || (!this.pending && !this.started)) return;
    const delay = this.retryDelay;
    this.retryDelay = Math.min(MAX_RETRY_MS, this.retryDelay * 2);
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      if (this.destroyed) return;
      this.ensureConnected();
    }, delay);
  }

  /**
   * Replace the current pending payload with an updated one from the page.
   * Safe to call from the desktop settings panel to flip defaults (e.g. always
   * anonymous on live TV / sports, never idle).
   */
  patch(patch: Partial<PresencePayload> & { alwaysAnonymousLiveSports?: boolean; idleTimeoutMinutes?: number }): void {
    if (this.destroyed || !this.pending) return;
    const next = { ...this.pending, ...patch, anonymous: patch.anonymous ?? this.pending.anonymous } as PresencePayload;
    if (validatePresencePayload(next)) {
      this.pending = next;
      this.scheduleFlush();
    }
  }

  /** Clear, disconnect and forget listeners. Safe to call more than once. */
  async destroy(): Promise<void> {
    if (this.destroyed) return;
    this.destroyed = true;
    this.started = false;
    this.pending = null;
    if (this.flushTimer) {
      clearTimeout(this.flushTimer);
      this.flushTimer = null;
    }
    if (this.retryTimer) {
      clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
    const client = this.client;
    this.client = null;
    this.connected = false;
    if (client) {
      try {
        await client.user?.clearActivity();
      } catch {
        // Discord may already be gone.
      }
      try {
        await client.destroy();
      } catch {
        // ignore
      }
    }
    this.listeners.clear();
  }
}
