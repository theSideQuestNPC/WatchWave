"use strict";
// =============================================================
// electron/config.ts — application URLs and origin guards.
// =============================================================
Object.defineProperty(exports, "__esModule", { value: true });
exports.TARGET_URL = exports.DEV_URL = exports.APP_URL = exports.isDevelopment = exports.DEFAULT_DEV_URL = exports.DEFAULT_APP_URL = void 0;
exports.isTrustedOrigin = isTrustedOrigin;
exports.isAllowedAppUrl = isAllowedAppUrl;
// Production target: the hosted site. Overridable with WATCHWAVE_URL.
exports.DEFAULT_APP_URL = "https://watchwave.pro";
exports.DEFAULT_DEV_URL = "http://localhost:8080";
/** True when the process was started with `--dev`. */
exports.isDevelopment = process.argv.includes("--dev");
function parseHttpUrl(value, fallback) {
    const raw = (value ?? "").trim() || fallback;
    try {
        const url = new URL(raw);
        if (url.protocol !== "https:" && url.protocol !== "http:")
            return fallback;
        return url.toString();
    }
    catch {
        return fallback;
    }
}
/** Production target: the hosted site, overridable with WATCHWAVE_URL. */
exports.APP_URL = parseHttpUrl(process.env.WATCHWAVE_URL, exports.DEFAULT_APP_URL);
/** Development target: the Vite dev server, overridable with WATCHWAVE_DEV_URL. */
exports.DEV_URL = parseHttpUrl(process.env.WATCHWAVE_DEV_URL, exports.DEFAULT_DEV_URL);
/**
 * The URL the window loads for this run: the local dev server when started with
 * `--dev`, otherwise the hosted site at APP_URL (https://watchwave.pro).
 */
exports.TARGET_URL = exports.isDevelopment ? exports.DEV_URL : exports.APP_URL;
const TRUSTED_ORIGINS = new Set([exports.APP_URL, exports.DEV_URL]
    .map((value) => {
    try {
        return new URL(value).origin;
    }
    catch {
        return "";
    }
})
    .filter(Boolean));
/** True when a URL belongs to the app's own trusted origin. */
function isTrustedOrigin(url) {
    try {
        return TRUSTED_ORIGINS.has(new URL(url).origin);
    }
    catch {
        return false;
    }
}
/**
 * Pages the main window is allowed to navigate to: the trusted origin itself.
 * Everything else opens in the system browser.
 */
function isAllowedAppUrl(url) {
    if (url.startsWith("about:"))
        return true;
    return isTrustedOrigin(url);
}
