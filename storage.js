"use strict";
// =============================================================
// electron/storage.ts — tiny JSON settings store.
//
// Only non-sensitive window state is written here. Authentication tokens and
// passwords are never persisted by the desktop shell; the website keeps its
// own session storage.
// =============================================================
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.DEFAULT_WINDOW_STATE = void 0;
exports.isVisibleOnSomeDisplay = isVisibleOnSomeDisplay;
exports.loadWindowState = loadWindowState;
exports.saveWindowState = saveWindowState;
exports.flushWindowState = flushWindowState;
exports.ensureWindowOnScreen = ensureWindowOnScreen;
const electron_1 = require("electron");
const node_fs_1 = __importDefault(require("node:fs"));
const node_path_1 = __importDefault(require("node:path"));
exports.DEFAULT_WINDOW_STATE = {
    width: 1280,
    height: 800,
    maximized: false,
};
const MIN_WIDTH = 960;
const MIN_HEIGHT = 600;
function settingsFile() {
    return node_path_1.default.join(electron_1.app.getPath("userData"), "window-state.json");
}
function readJson(file) {
    try {
        return JSON.parse(node_fs_1.default.readFileSync(file, "utf8"));
    }
    catch {
        return null;
    }
}
function clampNumber(value, min, max) {
    if (typeof value !== "number" || !Number.isFinite(value))
        return null;
    return Math.min(max, Math.max(min, Math.round(value)));
}
/** True when the saved rectangle still overlaps a connected display. */
function isVisibleOnSomeDisplay(bounds) {
    return electron_1.screen.getAllDisplays().some((display) => {
        const area = display.workArea;
        const overlapX = Math.min(bounds.x + bounds.width, area.x + area.width) - Math.max(bounds.x, area.x);
        const overlapY = Math.min(bounds.y + bounds.height, area.y + area.height) - Math.max(bounds.y, area.y);
        return overlapX >= 80 && overlapY >= 80;
    });
}
/** Load window state, falling back to defaults on any invalid data. */
function loadWindowState() {
    const raw = readJson(settingsFile());
    if (!raw || typeof raw !== "object")
        return { ...exports.DEFAULT_WINDOW_STATE };
    const width = clampNumber(raw.width, MIN_WIDTH, 10000) ?? exports.DEFAULT_WINDOW_STATE.width;
    const height = clampNumber(raw.height, MIN_HEIGHT, 10000) ?? exports.DEFAULT_WINDOW_STATE.height;
    const x = clampNumber(raw.x, -20000, 20000);
    const y = clampNumber(raw.y, -20000, 20000);
    const maximized = raw.maximized === true;
    const bounds = {
        width,
        height,
        x: x ?? 0,
        y: y ?? 0,
    };
    const hasPosition = x != null && y != null;
    const positionValid = hasPosition && isVisibleOnSomeDisplay(bounds);
    return {
        width,
        height,
        ...(positionValid ? { x: x, y: y } : {}),
        maximized,
    };
}
let saveTimer = null;
/** Persist window state atomically; bursts of resize/move events are debounced. */
function saveWindowState(state) {
    if (saveTimer)
        clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
        saveTimer = null;
        const file = settingsFile();
        const temp = `${file}.tmp`;
        try {
            node_fs_1.default.mkdirSync(node_path_1.default.dirname(file), { recursive: true });
            node_fs_1.default.writeFileSync(temp, JSON.stringify(state, null, 2), "utf8");
            node_fs_1.default.renameSync(temp, file);
        }
        catch {
            // Window state is a convenience; never let it break shutdown.
        }
    }, 400);
}
/** Flush a pending debounced write (used on quit). */
function flushWindowState(state) {
    if (saveTimer) {
        clearTimeout(saveTimer);
        saveTimer = null;
    }
    const file = settingsFile();
    try {
        node_fs_1.default.mkdirSync(node_path_1.default.dirname(file), { recursive: true });
        node_fs_1.default.writeFileSync(file, JSON.stringify(state, null, 2), "utf8");
    }
    catch {
        // ignore
    }
}
function ensureWindowOnScreen(state) {
    const bounds = {
        width: state.width,
        height: state.height,
        x: state.x ?? 0,
        y: state.y ?? 0,
    };
    if (state.x != null && state.y != null && isVisibleOnSomeDisplay(bounds)) {
        return bounds;
    }
    const primary = electron_1.screen.getPrimaryDisplay().workArea;
    return {
        width: Math.min(state.width, primary.width),
        height: Math.min(state.height, primary.height),
    };
}
