// Global TV focus manager. Active only when document.documentElement[data-mode="tv"].
// - Arrow keys move focus to the geometrically closest focusable element.
// - Focus is never lost: if the focused element unmounts, the nearest remaining
//   element (or the first content element) takes focus.
// - Row memory: leaving a [data-tv-row] remembers its card; re-entering restores it.
// - Left from the leftmost content item enters the TV sidebar ([data-tv-sidebar]).
import { useEffect, useRef } from "react";

const ROW_ATTR = "data-tv-row";
const SIDEBAR = "[data-tv-sidebar]";
const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
const rowMemory = new Map<string, string>();
const dialogSelector = '[role="dialog"][aria-modal="true"]';
let lastContentFocus: HTMLElement | null = null;
let lastRect: DOMRect | null = null;
let lastFocused: HTMLElement | null = null;

const isTv = () =>
  typeof document !== "undefined" && document.documentElement.getAttribute("data-mode") === "tv";

export function isTvBackKey(e: KeyboardEvent): boolean {
  return (
    ["Escape", "Backspace", "BrowserBack", "GoBack"].includes(e.key) || e.keyCode === 4
  );
}

function focusKey(el: HTMLElement): string | null {
  return (
    el.dataset.tvFocusKey ??
    (el.id ? `#${el.id}` : null) ??
    (el.getAttribute("href") ? `href:${el.getAttribute("href")}` : null) ??
    (el.getAttribute("aria-label") ? `label:${el.getAttribute("aria-label")}` : null)
  );
}

function isRendered(el: HTMLElement): boolean {
  if (
    el.hidden ||
    el.getAttribute("aria-disabled") === "true" ||
    el.closest('[aria-hidden="true"], [inert]')
  ) {
    return false;
  }
  for (let node: HTMLElement | null = el; node; node = node.parentElement) {
    const style = window.getComputedStyle(node);
    if (
      style.display === "none" ||
      style.visibility === "hidden" ||
      style.pointerEvents === "none" ||
      Number(style.opacity) === 0
    ) {
      return false;
    }
  }
  return el.getClientRects().length > 0;
}

const inSidebar = (el: Element | null) => !!el?.closest(SIDEBAR);
const hasFocus = (el: Element | null) =>
  !!el && el !== document.body && el !== document.documentElement;

function visibleFocusable(root: ParentNode = document): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(isRendered);
}

function firstFocusable(root: ParentNode): HTMLElement | null {
  for (const el of Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE))) {
    if (!inSidebar(el) && isRendered(el)) return el;
  }
  return null;
}

function activeDialog(active: HTMLElement | null): HTMLElement | null {
  const owning = active?.closest<HTMLElement>(dialogSelector);
  const dialogs = Array.from(document.querySelectorAll<HTMLElement>(dialogSelector)).filter(
    isRendered,
  );
  const top = dialogs
    .sort(
      (a, b) =>
        Number.parseInt(window.getComputedStyle(a).zIndex || "0", 10) -
        Number.parseInt(window.getComputedStyle(b).zIndex || "0", 10),
    )
    .at(-1);
  return top ?? (owning && isRendered(owning) ? owning : null);
}

function findRow(el: HTMLElement | null): { key: string | null; row: HTMLElement | null } {
  let cur: HTMLElement | null = el;
  while (cur && cur !== document.body) {
    if (cur.hasAttribute(ROW_ATTR)) {
      return { key: cur.getAttribute(ROW_ATTR), row: cur };
    }
    cur = cur.parentElement;
  }
  return { key: null, row: null };
}

/** Move focus into the TV sidebar (active page item first). */
export function focusTvSidebar(): boolean {
  const nav = document.querySelector<HTMLElement>(SIDEBAR);
  const target =
    nav?.querySelector<HTMLElement>('[aria-current="page"]') ??
    nav?.querySelector<HTMLElement>("[data-tv-sidebar-item]");
  target?.focus({ preventScroll: true });
  return !!target;
}

/** Move focus back to page content: last content item, else the first one. */
export function focusTvContent(preferLast = true): boolean {
  const last = lastContentFocus;
  if (preferLast && last?.isConnected && isRendered(last)) {
    last.focus();
    return true;
  }
  const root = document.querySelector<HTMLElement>("[data-tv-content]") ?? document.body;
  const first = firstFocusable(root);
  if (!first) return false;
  first.focus();
  first.scrollIntoView({ block: "nearest", inline: "nearest" });
  return true;
}

/** Props that make an element a stable TV focus target. */
export function useFocusable<T extends HTMLElement = HTMLElement>(
  key: string,
  options?: { autoFocus?: boolean },
) {
  const ref = useRef<T | null>(null);
  const autoFocus = options?.autoFocus ?? false;
  useEffect(() => {
    if (autoFocus && isTv() && !hasFocus(document.activeElement)) ref.current?.focus();
  }, [autoFocus]);
  return { ref, tabIndex: 0, "data-tv-focus-key": key } as const;
}

export function installSpatialNav(): () => void {
  if (typeof window === "undefined") return () => {};

  let returnFocus: HTMLElement | null = null;
  let currentDialog: HTMLElement | null = null;
  let focusFrame = 0;
  let recoverFrame = 0;

  const syncDialogFocus = () => {
    if (!isTv()) {
      currentDialog = null;
      return;
    }
    const active = document.activeElement as HTMLElement | null;
    const nextDialog = activeDialog(active);
    if (nextDialog === currentDialog) return;
    if (focusFrame) cancelAnimationFrame(focusFrame);
    currentDialog = nextDialog;
    if (nextDialog) {
      returnFocus = active && !nextDialog.contains(active) ? active : null;
      focusFrame = requestAnimationFrame(() => {
        if (!nextDialog.contains(document.activeElement)) {
          const first = visibleFocusable(nextDialog)[0];
          if (first) first.focus();
          else {
            nextDialog.tabIndex = -1;
            nextDialog.focus();
          }
        }
      });
    } else {
      const previous = returnFocus;
      returnFocus = null;
      if (previous?.isConnected) focusFrame = requestAnimationFrame(() => previous.focus());
    }
  };

  // Never lose focus: when nothing is focused, pick the element nearest to the
  // last focused position (its sibling), else the first content element.
  const scheduleRecover = () => {
    if (recoverFrame || !isTv() || hasFocus(document.activeElement)) return;
    recoverFrame = requestAnimationFrame(() => {
      recoverFrame = 0;
      if (!isTv() || hasFocus(document.activeElement)) return;
      const dialog = activeDialog(null);
      const scope: ParentNode =
        dialog ?? document.querySelector<HTMLElement>("[data-tv-content]") ?? document;
      let target: HTMLElement | null = null;
      if (lastRect) {
        const cx = lastRect.left + lastRect.width / 2;
        const cy = lastRect.top + lastRect.height / 2;
        let best = Infinity;
        for (const el of visibleFocusable(scope)) {
          if (inSidebar(el)) continue;
          const b = el.getBoundingClientRect();
          const d = Math.hypot(b.left + b.width / 2 - cx, b.top + b.height / 2 - cy);
          if (d < best) {
            best = d;
            target = el;
          }
        }
      } else {
        target = firstFocusable(scope);
      }
      target?.focus({ preventScroll: !lastRect });
    });
  };

  const onMutate = () => {
    syncDialogFocus();
    scheduleRecover();
  };
  const dialogObserver = new MutationObserver(onMutate);
  const modeObserver = new MutationObserver(onMutate);
  dialogObserver.observe(document.body, { childList: true, subtree: true });
  modeObserver.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["data-mode"],
  });

  const onFocusIn = (e: FocusEvent) => {
    syncDialogFocus();
    if (!isTv() || !(e.target instanceof HTMLElement)) return;
    lastRect = e.target.getBoundingClientRect();
    if (e.target.tagName !== "IFRAME") lastFocused = e.target;
    if (!inSidebar(e.target)) lastContentFocus = e.target;
  };

  const onKey = (e: KeyboardEvent) => {
    if (!isTv()) return;

    const active = document.activeElement as HTMLElement | null;
    const dialog = activeDialog(active);
    if (e.key === "Tab" && dialog) {
      const nodes = visibleFocusable(dialog);
      if (!nodes.length) {
        dialog.tabIndex = -1;
        dialog.focus();
        e.preventDefault();
        return;
      }
      const first = nodes[0];
      const last = nodes[nodes.length - 1];
      if (!active || !nodes.includes(active)) {
        (e.shiftKey ? last : first)?.focus();
        e.preventDefault();
      } else if (!e.shiftKey && active === last) {
        first?.focus();
        e.preventDefault();
      } else if (e.shiftKey && active === first) {
        last?.focus();
        e.preventDefault();
      }
      return;
    }
    if (
      active &&
      ((active.tagName === "INPUT" &&
        !["checkbox", "radio", "button", "submit", "reset"].includes(
          (active as HTMLInputElement).type,
        )) ||
        active.tagName === "TEXTAREA" ||
        (active as HTMLElement).isContentEditable)
    )
      return;

    // Some remotes report the center button as OK/Select instead of Enter.
    if (e.key === "OK" || e.key === "Select") {
      if (
        active &&
        (active.tagName === "A" ||
          active.tagName === "BUTTON" ||
          active.getAttribute("role") === "button")
      ) {
        active.click();
        e.preventDefault();
        return;
      }
    }

    const dir =
      e.key === "ArrowUp"
        ? "up"
        : e.key === "ArrowDown"
          ? "down"
          : e.key === "ArrowLeft"
            ? "left"
            : e.key === "ArrowRight"
              ? "right"
              : null;
    if (!dir) return;

    // The sidebar handles its own keys; content navigation never targets it.
    const nodes = visibleFocusable(dialog ?? document).filter((node) => !inSidebar(node));

    if (!nodes.length) return;
    if (!active || !nodes.includes(active)) {
      (firstFocusable(dialog ?? document.querySelector("[data-tv-content]") ?? document) ??
        nodes[0])?.focus();
      e.preventDefault();
      return;
    }

    // Remember position in current row before we potentially leave it.
    const activeRow = findRow(active);
    if (activeRow.key) {
      const key = focusKey(active);
      if (key) rowMemory.set(activeRow.key, key);
    }

    const r = active.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    let best: HTMLElement | null = null;
    let bestDist = Infinity;
    let bestRowKey: string | null = null;

    for (const el of nodes) {
      if (el === active) continue;
      const b = el.getBoundingClientRect();
      const bx = b.left + b.width / 2;
      const by = b.top + b.height / 2;
      const dx = bx - cx;
      const dy = by - cy;
      let ok = false;
      if (dir === "right") ok = dx > 8;
      else if (dir === "left") ok = dx < -8;
      else if (dir === "down") ok = dy > 8;
      else if (dir === "up") ok = dy < -8;
      if (!ok) continue;
      // Left/right stay within the same row band so focus never drifts between rows.
      if (
        (dir === "left" || dir === "right") &&
        Math.abs(dy) > Math.max(r.height, b.height) / 2 + 8
      )
        continue;
      const primary = dir === "left" || dir === "right" ? Math.abs(dx) : Math.abs(dy);
      const secondary = dir === "left" || dir === "right" ? Math.abs(dy) : Math.abs(dx);
      const dist = primary + secondary * 2;
      if (dist < bestDist) {
        bestDist = dist;
        best = el;
        bestRowKey = findRow(el).key;
      }
    }

    if (!best) {
      // Leftmost content item: open the sidebar. Otherwise keep focus where it is.
      if (dir === "left" && !dialog) focusTvSidebar();
      e.preventDefault();
      return;
    }

    // On vertical moves into a NEW row that we've visited before, restore the
    // remembered focus (Netflix-style stickiness).
    if ((dir === "up" || dir === "down") && bestRowKey && bestRowKey !== activeRow.key) {
      const rememberedKey = rowMemory.get(bestRowKey);
      const remembered = rememberedKey
        ? nodes.find((node) => focusKey(node) === rememberedKey)
        : undefined;
      if (remembered) best = remembered;
    }

    best.focus({ preventScroll: true });
    // Rows scroll horizontally to keep the card visible; the page scrolls vertically.
    best.scrollIntoView({
      block: dir === "up" || dir === "down" ? "center" : "nearest",
      inline: "nearest",
      behavior: "smooth",
    });
    e.preventDefault();
  };

  // Background trailer iframes must not swallow remote keys: pull focus back
  // unless the iframe is the open player or sits inside a dialog.
  const onWindowBlur = () => {
    if (!isTv()) return;
    window.setTimeout(() => {
      const a = document.activeElement as HTMLElement | null;
      if (a?.tagName !== "IFRAME") return;
      if (document.body.hasAttribute("data-player-open") || a.closest(dialogSelector)) return;
      if (lastFocused?.isConnected && isRendered(lastFocused)) {
        lastFocused.focus({ preventScroll: true });
      } else if (!focusTvContent(false)) {
        a.blur();
      }
    }, 0);
  };

  window.addEventListener("keydown", onKey);
  window.addEventListener("blur", onWindowBlur);
  document.addEventListener("focusin", onFocusIn);
  return () => {
    window.removeEventListener("keydown", onKey);
    window.removeEventListener("blur", onWindowBlur);
    document.removeEventListener("focusin", onFocusIn);
    dialogObserver.disconnect();
    modeObserver.disconnect();
    if (focusFrame) cancelAnimationFrame(focusFrame);
    if (recoverFrame) cancelAnimationFrame(recoverFrame);
  };
}
