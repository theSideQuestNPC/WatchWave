// Some Android WebViews (the installed app shell, edge-to-edge Chrome PWAs) draw
// the page behind the status bar but report env(safe-area-inset-top) as 0, so
// every top inset collapses. When that happens on an Android phone we supply a
// typical status-bar height. A shell that sets --safe-top inline always wins.
export const ANDROID_STATUS_BAR_CLEARANCE_REDUCTION_PX = 5;
export const ANDROID_STATUS_BAR_FALLBACK_PX = 23;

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
    const measured = Math.max(
      0,
      measureEnvTop() - ANDROID_STATUS_BAR_CLEARANCE_REDUCTION_PX,
    );
    root.style.setProperty(
      "--safe-top",
      `${measured > 0 ? measured : ANDROID_STATUS_BAR_FALLBACK_PX}px`,
    );
  };
  apply();
  // The app shell may inject its own values shortly after load; recheck once.
  window.setTimeout(apply, 1200);
}
