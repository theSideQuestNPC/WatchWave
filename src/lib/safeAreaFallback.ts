// The installed Android app shell draws behind the status bar but may report
// env(safe-area-inset-top) as 0. Only its android-app marker enables this fallback;
// every website and other WebView remains flush with the top edge.
export const ANDROID_STATUS_BAR_FALLBACK_PX = 28;

export function resolveAndroidTopInset(measuredTop: number): number {
  return Number.isFinite(measuredTop) && measuredTop > 0
    ? measuredTop
    : ANDROID_STATUS_BAR_FALLBACK_PX;
}

export function needsAndroidTopFallback(input: {
  userAgent: string;
  standalone: boolean;
  androidAppClass: boolean;
  measuredTopInset: number;
  inlineSafeTop: string;
}): boolean {
  const inlineSafeTop = input.inlineSafeTop.trim();
  if (inlineSafeTop !== "") {
    const inlinePixels = Number.parseFloat(inlineSafeTop);
    if (!Number.isFinite(inlinePixels) || inlinePixels > 0) return false;
  }
  // Only the installed app shell gets the space, and it marks itself with the
  // android-app class. Its own user agent has the WebView marker stripped, and
  // every other WebView (a chat app's in-browser page) is a website: those stay
  // flush with the top of the screen.
  return input.androidAppClass;
}

function measureEnvTop(): number {
  const probe = document.createElement("div");
  probe.style.cssText =
    "position:fixed;top:0;left:0;visibility:hidden;pointer-events:none;padding-top:env(safe-area-inset-top,0px)";
  document.body.appendChild(probe);
  const value = parseFloat(getComputedStyle(probe).paddingTop) || 0;
  probe.remove();
  return value;
}

export function installAndroidTopFallback(): void {
  if (typeof window === "undefined") return;
  const root = document.documentElement;
  const apply = () => {
    if (root.dataset.safeTopFallback === "1") return;
    const shouldApply = needsAndroidTopFallback({
      userAgent: navigator.userAgent || "",
      standalone: window.matchMedia?.("(display-mode: standalone)").matches ?? false,
      androidAppClass: root.classList.contains("android-app"),
      measuredTopInset: measureEnvTop(),
      inlineSafeTop: root.style.getPropertyValue("--safe-top"),
    });
    if (!shouldApply) return;
    root.dataset.safeTopFallback = "1";
    root.style.setProperty("--safe-top", `${resolveAndroidTopInset(measureEnvTop())}px`);
  };
  apply();
  // The app shell may inject its own values shortly after load; recheck once.
  window.setTimeout(apply, 1200);
}
