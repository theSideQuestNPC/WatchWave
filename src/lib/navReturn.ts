// =============================================================
// navReturn.ts
// "Back" should close a page the way a popup closes, not reload one.
//
// The router already has `scrollRestoration: true`, which restores the exact
// scroll offset on a real history pop (`back`). A fresh `navigate({ to: "/" })`
// cannot do that: it pushes a NEW history entry, lands at the top of the page
// and re-renders home from scratch.
//
// So before any in-app navigation into a browsable page we arm this flag; the
// page's Back control then pops history when it's safe and only falls back to
// a fresh navigation for a deep link (no in-app history to return to).
// =============================================================

import { useEffect } from "react";

let armed = false;
// The scroll offset at the moment the user left, so returning can land on the
// exact spot rather than merely near it. Paired with the path it belongs to:
// without the path, the DESTINATION page (category/genre) mounted this hook
// too, applied the origin page's offset to itself (landing mid-page, header
// and back button skipped) and consumed the mark — so Back no longer restored
// anything. The mark may only be consumed by the page it was saved on.
let savedScroll: number | null = null;
let savedPath: string | null = null;

/** Call right before navigating into a category/genre page, from any in-app UI. */
export function markReturnTarget(): void {
  armed = true;
  if (typeof window === "undefined") {
    savedScroll = null;
    savedPath = null;
    return;
  }
  savedScroll = window.scrollY;
  savedPath = window.location.pathname + window.location.search;
}

/**
 * True when popping history should land on the page the user came from.
 * Consumes the mark so a later deep-link visit doesn't rely on stale state.
 */
export function consumeReturnTarget(): boolean {
  const wasArmed = armed;
  armed = false;
  return wasArmed;
}

/**
 * Put the page back exactly where the user left it.
 *
 * The router's own scroll restoration fires on the history pop, but the page is
 * taller a beat later (rows mount, lazy images load), so the offset drifts by
 * several hundred pixels. This re-asserts the saved offset a few times while
 * the height settles, and abandons the moment the user scrolls themselves.
 */
export function useRestoreScrollPoint(): void {
  useEffect(() => {
    // Only the page the user actually left may restore. A destination page
    // runs this hook too (it renders the same browsable layout) and must
    // leave the mark untouched, so Back to the origin page still works.
    if (savedScroll == null || savedScroll <= 0) return;
    if (!savedPath || window.location.pathname + window.location.search !== savedPath) return;
    const target = savedScroll;
    savedScroll = null; // consume: one restore per departure
    savedPath = null;
    let cancelled = false;

    const cancel = () => {
      cancelled = true;
    };
    window.addEventListener("wheel", cancel, { passive: true });
    window.addEventListener("touchstart", cancel, { passive: true });
    window.addEventListener("keydown", cancel);

    const assert = () => {
      if (!cancelled) window.scrollTo(0, target);
    };
    assert();
    const raf = window.requestAnimationFrame(assert);

    // Watching the body's height is what gets this exact: the offset only
    // drifts because rows keep mounting and lazy images keep resolving after
    // the restore, so re-assert on every height change rather than on a
    // guess at how long loading takes. Stops after a couple of seconds.
    const observer = new ResizeObserver(assert);
    observer.observe(document.body);
    const stop = window.setTimeout(() => observer.disconnect(), 2500);

    return () => {
      cancelled = true;
      window.cancelAnimationFrame(raf);
      window.clearTimeout(stop);
      observer.disconnect();
      window.removeEventListener("wheel", cancel);
      window.removeEventListener("touchstart", cancel);
      window.removeEventListener("keydown", cancel);
    };
  }, []);
}
