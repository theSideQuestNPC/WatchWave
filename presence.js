"use strict";
// =============================================================
// electron/presence.ts — Discord Rich Presence.
//
// Lazy connection, exponential reconnect (5s → 60s), one setActivity call
// every 15 seconds at most, newest payload wins. Discord being closed is a
// normal condition and is never allowed to crash the app.
// =============================================================
Object.defineProperty(exports, "__esModule", { value: true });
exports.PresenceManager = void 0;
exports.validatePresencePayload = validatePresencePayload;
const discord_rpc_1 = require("@xhayper/discord-rpc");
const DEFAULT_CLIENT_ID = "1573373026404278312";
const DISCORD_CLIENT_ID = (process.env.DISCORD_CLIENT_ID || DEFAULT_CLIENT_ID).trim();
const MIN_ACTIVITY_INTERVAL_MS = 15_000;
const INITIAL_RETRY_MS = 5_000;
const MAX_RETRY_MS = 60_000;
const WATCHING_ACTIVITY_TYPE = 3;
/** Discord image asset keys. */
const IMAGE_KEYS = {
    logo: "watchwave_logo",
    watchwave_logo: "watchwave_logo",
};
function clean(value) {
    return typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
}
function isHttpsUrl(value, maxLength = 256) {
    if (value.length > maxLength)
        return false;
    try {
        const url = new URL(value);
        return url.protocol === "https:";
    }
    catch {
        return false;
    }
}
function isButton(value) {
    if (!value || typeof value !== "object")
        return false;
    const button = value;
    const label = clean(button.label);
    const url = clean(button.url);
    return label.length >= 1 && label.length <= 32 && isHttpsUrl(url);
}
function validTimestamp(value) {
    if (typeof value !== "number" || !Number.isFinite(value))
        return undefined;
    if (value <= 0 || value > 9_999_999_999_999)
        return undefined;
    return Math.trunc(value);
}
/**
 * Validate an untrusted payload from the renderer. Returns null when the
 * payload is malformed so the caller can reject it without throwing.
 */
function validatePresencePayload(raw) {
    if (!raw || typeof raw !== "object")
        return null;
    const input = raw;
    const details = clean(input.details);
    if (details.length < 2 || details.length > 128)
        return null;
    const state = input.state == null ? undefined : clean(input.state);
    if (state != null && (state.length < 2 || state.length > 128))
        return null;
    const largeImage = input.largeImage == null ? undefined : clean(input.largeImage);
    if (largeImage != null) {
        const allowedKey = largeImage in IMAGE_KEYS;
        if (!allowedKey && !isHttpsUrl(largeImage))
            return null;
    }
    const largeImageText = input.largeImageText == null ? undefined : clean(input.largeImageText).slice(0, 128);
    const smallImage = input.smallImage === "logo" ? input.smallImage : undefined;
    const startTimestamp = validTimestamp(input.startTimestamp);
    const endTimestamp = validTimestamp(input.endTimestamp);
    if (startTimestamp != null && endTimestamp != null && endTimestamp <= startTimestamp)
        return null;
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
    };
}
function imageKey(value, fallback = "watchwave_logo") {
    if (!value)
        return fallback;
    return IMAGE_KEYS[value] ?? value;
}
function isWatchwaveButton(button) {
    try {
        const host = new URL(button.url).hostname.replace(/^www\./, "").toLowerCase();
        return host === "watchwave.pro";
    }
    catch {
        return false;
    }
}
/** Public payload → Discord activity, with anonymous mode enforced here. */
function toActivity(payload) {
    const buttons = payload.anonymous
        ? (payload.buttons ?? []).filter(isWatchwaveButton).slice(0, 1)
        : (payload.buttons ?? []).slice(0, 2);
    const activity = {
        type: WATCHING_ACTIVITY_TYPE,
        details: payload.details,
        largeImageKey: payload.anonymous ? "watchwave_logo" : imageKey(payload.largeImage),
        largeImageText: payload.anonymous
            ? "WatchWave"
            : (payload.largeImageText ?? "WatchWave"),
        instance: false,
    };
    if (payload.state)
        activity.state = payload.state;
    if (payload.startTimestamp != null)
        activity.startTimestamp = payload.startTimestamp;
    if (payload.endTimestamp != null)
        activity.endTimestamp = payload.endTimestamp;
    if (payload.smallImage) {
        activity.smallImageKey = imageKey(payload.smallImage);
    }
    if (buttons.length)
        activity.buttons = buttons;
    return activity;
}
class PresenceManager {
    client = null;
    connecting = false;
    connected = false;
    started = false;
    destroyed = false;
    pending = null;
    flushTimer = null;
    retryTimer = null;
    retryDelay = INITIAL_RETRY_MS;
    lastActivityAt = 0;
    listeners = new Set();
    get configured() {
        return DISCORD_CLIENT_ID !== DEFAULT_CLIENT_ID && DISCORD_CLIENT_ID.length > 0;
    }
    getStatus() {
        return { connected: this.connected };
    }
    /** Connect at app start so settings can report whether Discord is running. */
    start() {
        if (this.destroyed || this.started)
            return;
        this.started = true;
        this.ensureConnected();
    }
    onStatus(listener) {
        this.listeners.add(listener);
        listener(this.getStatus());
        return () => this.listeners.delete(listener);
    }
    emitStatus() {
        const status = this.getStatus();
        for (const listener of this.listeners) {
            try {
                listener(status);
            }
            catch {
                // A broken listener must not break presence.
            }
        }
    }
    /** Accept a payload from the page. Returns false when validation fails. */
    update(raw) {
        if (this.destroyed)
            return false;
        const payload = validatePresencePayload(raw);
        if (!payload)
            return false;
        this.pending = payload;
        this.ensureConnected();
        this.scheduleFlush();
        return true;
    }
    clear() {
        this.pending = null;
        if (this.flushTimer) {
            clearTimeout(this.flushTimer);
            this.flushTimer = null;
        }
        if (this.retryTimer && !this.started) {
            clearTimeout(this.retryTimer);
            this.retryTimer = null;
        }
        const client = this.client;
        if (!client || !this.connected)
            return;
        this.lastActivityAt = Date.now();
        void Promise.resolve(client.user?.clearActivity()).catch(() => {
            this.handleDisconnect();
        });
    }
    scheduleFlush() {
        if (this.flushTimer)
            return;
        const elapsed = Date.now() - this.lastActivityAt;
        const wait = Math.max(0, MIN_ACTIVITY_INTERVAL_MS - elapsed);
        this.flushTimer = setTimeout(() => {
            this.flushTimer = null;
            void this.flush();
        }, wait);
    }
    async flush() {
        if (this.destroyed || !this.pending)
            return;
        if (!this.client || !this.connected) {
            this.ensureConnected();
            return;
        }
        const payload = this.pending;
        this.pending = null;
        this.lastActivityAt = Date.now();
        try {
            await this.client.user?.setActivity(toActivity(payload));
        }
        catch {
            this.handleDisconnect();
            this.pending = this.pending ?? payload;
            this.scheduleReconnect();
        }
    }
    ensureConnected() {
        if (this.destroyed || this.connecting || this.connected || this.client) {
            if (this.connected)
                void this.flush();
            return;
        }
        this.connecting = true;
        this.connect();
    }
    connect() {
        void (async () => {
            try {
                const client = new discord_rpc_1.Client({
                    clientId: DISCORD_CLIENT_ID,
                });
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
            }
            catch {
                this.connecting = false;
                this.connected = false;
                this.client = null;
                this.emitStatus();
                this.scheduleReconnect();
            }
        })();
    }
    handleDisconnect() {
        this.client = null;
        this.connecting = false;
        if (this.connected) {
            this.connected = false;
            this.emitStatus();
        }
        if (!this.destroyed && (this.pending || this.started || this.retryTimer))
            this.scheduleReconnect();
    }
    scheduleReconnect() {
        if (this.destroyed || this.retryTimer || (!this.pending && !this.started))
            return;
        const delay = this.retryDelay;
        this.retryDelay = Math.min(MAX_RETRY_MS, this.retryDelay * 2);
        this.retryTimer = setTimeout(() => {
            this.retryTimer = null;
            if (this.destroyed)
                return;
            this.ensureConnected();
        }, delay);
    }
    /** Clear, disconnect and forget listeners. Safe to call more than once. */
    async destroy() {
        if (this.destroyed)
            return;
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
            }
            catch {
                // Discord may already be gone.
            }
            try {
                await client.destroy();
            }
            catch {
                // ignore
            }
        }
        this.listeners.clear();
    }
}
exports.PresenceManager = PresenceManager;
