"use strict";
// =============================================================
// electron/updater.ts — automatic application updates.
//
// electron-updater drives the lifecycle against the configured publisher
// (GitHub Releases by default). The renderer only ever sees validated snapshots
// and can never supply a URL, path or command.
// =============================================================
Object.defineProperty(exports, "__esModule", { value: true });
exports.UpdateManager = void 0;
const electron_1 = require("electron");
const electron_updater_1 = require("electron-updater");
const INITIAL_CHECK_DELAY_MS = 10_000;
const PERIODIC_CHECK_MS = 4 * 60 * 60 * 1000;
function cleanNotes(info) {
    const notes = info?.releaseNotes;
    if (!notes)
        return null;
    const toText = (value) => {
        if (typeof value === "string")
            return value;
        if (Array.isArray(value)) {
            return value
                .map((entry) => {
                if (typeof entry === "string")
                    return entry;
                if (entry && typeof entry === "object" && "note" in entry) {
                    return String(entry.note ?? "");
                }
                return "";
            })
                .filter(Boolean)
                .join("\n\n");
        }
        return "";
    };
    const text = toText(notes)
        .replace(/<\s*br\s*\/?>/gi, "\n")
        .replace(/<\s*li[^>]*>/gi, "• ")
        .replace(/<[^>]+>/g, "")
        .replace(/\r\n/g, "\n")
        .replace(/\n{3,}/g, "\n\n")
        .trim();
    return text ? text.slice(0, 4000) : null;
}
function errorMessage(error) {
    const raw = error instanceof Error ? error.message : typeof error === "string" ? error : "";
    const compact = raw.split("\n").map((line) => line.trim()).find(Boolean) ?? "";
    if (/\b404\b/.test(compact) && /github/i.test(raw)) {
        return "No published release was found. Check the GitHub owner/repository in electron-builder.yml.";
    }
    if (/ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ETIMEDOUT|net::/i.test(raw)) {
        return "Could not reach the update server. Check your connection and try again later.";
    }
    return compact.slice(0, 300) || "The update service is unavailable.";
}
class UpdateManager {
    status = "idle";
    availableVersion = null;
    releaseNotes = null;
    progress = null;
    error = null;
    listeners = new Set();
    initialTimer = null;
    periodicTimer = null;
    started = false;
    disposing = false;
    get supported() {
        return electron_1.app.isPackaged;
    }
    getSnapshot() {
        return {
            status: this.status,
            currentVersion: electron_1.app.getVersion(),
            availableVersion: this.availableVersion,
            releaseNotes: this.releaseNotes,
            progress: this.progress,
            error: this.error,
            updatesSupported: this.supported,
        };
    }
    /** Register a snapshot listener; returns an unsubscribe function. */
    onStatus(listener) {
        this.listeners.add(listener);
        listener(this.getSnapshot());
        return () => this.listeners.delete(listener);
    }
    setStatus(patch) {
        this.status = patch.status;
        if ("availableVersion" in patch)
            this.availableVersion = patch.availableVersion ?? null;
        if ("releaseNotes" in patch)
            this.releaseNotes = patch.releaseNotes ?? null;
        if ("progress" in patch)
            this.progress = patch.progress ?? null;
        if ("error" in patch)
            this.error = patch.error ?? null;
        this.emit();
    }
    emit() {
        const snapshot = this.getSnapshot();
        for (const listener of this.listeners) {
            try {
                listener(snapshot);
            }
            catch {
                // ignore broken listeners
            }
        }
    }
    /** Wire electron-updater events and schedule the first check. Idempotent. */
    init() {
        if (this.started)
            return;
        this.started = true;
        electron_updater_1.autoUpdater.autoDownload = true;
        electron_updater_1.autoUpdater.autoInstallOnAppQuit = true;
        electron_updater_1.autoUpdater.allowPrerelease = false;
        // Errors are surfaced through the status channel/window; keep the console
        // free of raw updater stacks.
        electron_updater_1.autoUpdater.logger = null;
        electron_updater_1.autoUpdater.on("checking-for-update", () => {
            this.setStatus({ status: "checking", error: null });
        });
        electron_updater_1.autoUpdater.on("update-available", (info) => {
            this.setStatus({
                status: "available",
                availableVersion: info.version,
                releaseNotes: cleanNotes(info),
                error: null,
                progress: null,
            });
        });
        electron_updater_1.autoUpdater.on("update-not-available", (info) => {
            this.setStatus({
                status: "not-available",
                availableVersion: info.version ?? null,
                releaseNotes: null,
                progress: null,
                error: null,
            });
        });
        electron_updater_1.autoUpdater.on("download-progress", (progress) => {
            this.setStatus({
                status: "downloading",
                progress: {
                    percent: Math.max(0, Math.min(100, Number(progress.percent) || 0)),
                    transferred: Number(progress.transferred) || 0,
                    total: Number(progress.total) || 0,
                    bytesPerSecond: Number(progress.bytesPerSecond) || 0,
                },
                error: null,
            });
        });
        electron_updater_1.autoUpdater.on("update-downloaded", (info) => {
            this.setStatus({
                status: "downloaded",
                availableVersion: info.version,
                releaseNotes: cleanNotes(info),
                error: null,
            });
        });
        electron_updater_1.autoUpdater.on("error", (error) => {
            // electron-updater can emit during shutdown; do not fight that.
            if (this.disposing || this.status === "installing")
                return;
            this.setStatus({
                status: "error",
                error: errorMessage(error),
                progress: null,
            });
        });
        if (!this.supported)
            return;
        this.initialTimer = setTimeout(() => {
            this.initialTimer = null;
            void this.checkForUpdates();
        }, INITIAL_CHECK_DELAY_MS);
        this.periodicTimer = setInterval(() => {
            void this.checkForUpdates();
        }, PERIODIC_CHECK_MS);
    }
    /**
     * Ask the update server. Manual checks return the current snapshot; network
     * and metadata failures become an `error` snapshot instead of throwing.
     */
    async checkForUpdates() {
        if (this.disposing)
            return this.getSnapshot();
        if (!this.supported) {
            this.setStatus({
                status: "idle",
                error: "Automatic updates are available in installed builds only.",
                progress: null,
            });
            return this.getSnapshot();
        }
        if (this.status === "checking" || this.status === "downloading" || this.status === "installing") {
            return this.getSnapshot();
        }
        this.setStatus({ status: "checking", error: null, progress: null });
        try {
            await electron_updater_1.autoUpdater.checkForUpdates();
        }
        catch (error) {
            this.setStatus({ status: "error", error: errorMessage(error), progress: null });
        }
        return this.getSnapshot();
    }
    /** Start (or resume) the background download. */
    async downloadUpdate() {
        if (this.disposing)
            return this.getSnapshot();
        if (!this.supported || (this.status !== "available" && this.status !== "error")) {
            return this.getSnapshot();
        }
        this.setStatus({ status: "downloading", error: null });
        try {
            await electron_updater_1.autoUpdater.downloadUpdate();
        }
        catch (error) {
            this.setStatus({ status: "error", error: errorMessage(error), progress: null });
        }
        return this.getSnapshot();
    }
    /** Quit and install the downloaded update. Safe to call repeatedly. */
    installUpdate() {
        if (!this.supported) {
            return { ok: false, error: "Updates are available in installed builds only." };
        }
        if (this.status !== "downloaded") {
            return { ok: false, error: "No update has been downloaded yet." };
        }
        this.setStatus({ status: "installing" });
        try {
            // isSilent = false (show installer), forceRunAfter = true.
            setImmediate(() => electron_updater_1.autoUpdater.quitAndInstall(false, true));
            return { ok: true };
        }
        catch (error) {
            const message = errorMessage(error);
            this.setStatus({ status: "error", error: message });
            return { ok: false, error: message };
        }
    }
    /** Stop timers before the process exits. */
    dispose() {
        this.disposing = true;
        if (this.initialTimer) {
            clearTimeout(this.initialTimer);
            this.initialTimer = null;
        }
        if (this.periodicTimer) {
            clearInterval(this.periodicTimer);
            this.periodicTimer = null;
        }
        this.listeners.clear();
    }
}
exports.UpdateManager = UpdateManager;
