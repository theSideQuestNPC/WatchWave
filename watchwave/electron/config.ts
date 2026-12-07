// =============================================================
// electron/config.ts — application URLs, origin guards and the
// constants that describe the website's chrome (navbar/titlebar).
// =============================================================

// Production target: the hosted site. `--dev` (npm run dev) switches the
// window to the local Vite server below; WATCHWAVE_URL can still override it.
export const DEFAULT_APP_URL = "https://watchwave.pro";
export const DEFAULT_DEV_URL = "http://localhost:8080";

/** True when the process was started with `--dev`. */
export const isDevelopment = process.argv.includes("--dev");

function parseHttpUrl(value: string | undefined, fallback: string): string {
  const raw = (value ?? "").trim() || fallback;
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:" && url.protocol !== "http:") return fallback;
    return url.toString();
  } catch {
    return fallback;
  }
}

/** Production target: the hosted site, overridable with WATCHWAVE_URL. */
export const APP_URL = parseHttpUrl(process.env.WATCHWAVE_URL, DEFAULT_APP_URL);

/** Development target: the Vite dev server, overridable with WATCHWAVE_DEV_URL. */
export const DEV_URL = parseHttpUrl(process.env.WATCHWAVE_DEV_URL, DEFAULT_DEV_URL);

/**
 * The URL the window loads for this run: the local dev server when started with
 * `--dev`, otherwise the app target at APP_URL (http://localhost:8080 for dev).
 */
export const TARGET_URL = isDevelopment ? DEV_URL : APP_URL;

const TRUSTED_ORIGINS = new Set(
  [APP_URL, DEV_URL]
    .map((value) => {
      try {
        return new URL(value).origin;
      } catch {
        return "";
      }
    })
    .filter(Boolean),
);

/** True when a URL belongs to the app's own trusted origin. */
export function isTrustedOrigin(url: string): boolean {
  try {
    return TRUSTED_ORIGINS.has(new URL(url).origin);
  } catch {
    return false;
  }
}

/**
 * Pages the main window is allowed to navigate to: the trusted origin itself.
 * Everything else opens in the system browser.
 */
export function isAllowedAppUrl(url: string): boolean {
  if (url.startsWith("about:")) return true;
  return isTrustedOrigin(url);
}

// ── Website chrome constants ────────────────────────────────────────────────
// These mirror src/components/Navbar.tsx. The header is
// `fixed top-0 h-[80px] md:h-[68px]`; the window minimum width (960px) is
// always above Tailwind's `md` breakpoint, so the desktop height applies.

/** Selector of the website's top navigation bar. */
export const NAVBAR_SELECTOR = "header.wwave-header";

/** Rendered navbar height in CSS pixels (md+ breakpoint). */
export const NAVBAR_HEIGHT = 68;

/**
 * Height of the native Windows caption-button strip drawn by
 * titleBarOverlay. Kept smaller than the navbar so the buttons read as a
 * titlebar and the site navbar sits below them.
 */
export const TITLEBAR_HEIGHT = 34;

/**
 * Gap in CSS pixels between the bottom of the caption buttons and the top of
 * the navbar.
 */
export const NAVBAR_TOP_GAP = 6;

/** Distance from the window's top edge to the navbar's top edge. */
export const NAVBAR_TOP_OFFSET = TITLEBAR_HEIGHT + NAVBAR_TOP_GAP;

/**
 * CSS injected into the page so the navbar becomes the window's drag region
 * while every interactive control inside it stays clickable. Applied only on
 * Windows, where the caption buttons overlay the page.
 */
export function titlebarDragCss(): string {
  return [
    // The navbar moved down by NAVBAR_TOP_OFFSET, so normal-flow page content
    // moves down by the same amount to preserve the site's original spacing.
    // Fixed elements (navbar, player overlay) are unaffected. Only applies on
    // pages that actually render the navbar.
    `body:has(${NAVBAR_SELECTOR}) { padding-top: ${NAVBAR_TOP_OFFSET}px !important; }`,
    // The hero's ambient background is a dynamic theme colour; pull it up into
    // the strip above the navbar so no flat body-colour bar shows at the top.
    // Its content keeps the same offset via extra top padding (76px site
    // padding + NAVBAR_TOP_OFFSET).
    `@media (min-width: 640px) {
      .ww-hero-wrap { margin-top: -${NAVBAR_TOP_OFFSET}px !important; padding-top: ${76 + NAVBAR_TOP_OFFSET}px !important; }
    }`,
    // Stretch the navbar's bottom fade up to the window's top edge so the
    // shadow reads as starting at the frame, not mid-window.
    `${NAVBAR_SELECTOR} > div[aria-hidden="true"] { top: -${NAVBAR_TOP_OFFSET}px !important; height: calc(100% + ${NAVBAR_TOP_OFFSET + 64}px) !important; }`,
    // Drag strip covering the caption buttons and the gap above the navbar.
    `${NAVBAR_SELECTOR}::before { content: ""; position: fixed; top: 0; left: 0; right: 0; height: ${NAVBAR_TOP_OFFSET}px; -webkit-app-region: drag; }`,
    // The site's canvas colour is #141414 (html), but body carries a bg-black
    // utility that wins. Match the canvas so the strip and transparent pages
    // share one colour and no bar can appear.
    `body { background-color: #141414 !important; }`,
    // Paint the caption-button strip with the same canvas colour. No z-index:
    // as the first child it sits above the body background but below every
    // later element (hero, navbar, overlays), so pages that reach the top
    // edge still cover it.
    `body::before { content: ""; position: fixed; top: 0; left: 0; right: 0; height: ${NAVBAR_TOP_OFFSET}px; background: #141414; pointer-events: none; }`,
    // Live TV pages use a dark-red ambient canvas; the Sports page uses #1e1e22.
    `body:has(main[style*="background-color: rgb(84, 39, 43)"])::before { background: #54272b; }`,
    `body:has(main[class*="1e1e22"])::before { background: #1e1e22; }`,
    `${NAVBAR_SELECTOR} { top: ${NAVBAR_TOP_OFFSET}px !important; -webkit-app-region: drag !important; }`,
    `${NAVBAR_SELECTOR} a, ${NAVBAR_SELECTOR} button, ${NAVBAR_SELECTOR} input, ${NAVBAR_SELECTOR} select, ${NAVBAR_SELECTOR} textarea, ${NAVBAR_SELECTOR} label, ${NAVBAR_SELECTOR} form, ${NAVBAR_SELECTOR} [role="button"], ${NAVBAR_SELECTOR} [role="link"], ${NAVBAR_SELECTOR} [role="menuitem"], ${NAVBAR_SELECTOR} [role="menu"], ${NAVBAR_SELECTOR} [role="listbox"], ${NAVBAR_SELECTOR} [role="dialog"], ${NAVBAR_SELECTOR} [tabindex] { -webkit-app-region: no-drag !important; }`,
  ].join("\n");
}
