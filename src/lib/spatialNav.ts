// Arrow-key / D-pad spatial navigation, active only when
// document.documentElement[data-mode="tv"]. Finds the geometrically closest
// focusable element in the pressed direction and focuses it.
//
// Row memory: when the user moves up/down out of a horizontal row, we remember
// which card they were on. On the next up/down back into the same row we
// restore that focus, so nav feels sticky like Netflix on TV.

const ROW_ATTR = "data-tv-row";
const rowMemory = new Map<string, string>();
const dialogSelector = '[role="dialog"][aria-modal="true"]';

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

function visibleFocusable(root: ParentNode = document): HTMLElement[] {
  return Array.from(
    root.querySelectorAll<HTMLElement>(
      'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
    ),
  ).filter(isRendered);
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

export function installSpatialNav(): () => void {
  if (typeof window === "undefined") return () => {};

  let returnFocus: HTMLElement | null = null;
  let currentDialog: HTMLElement | null = null;
  let focusFrame = 0;
  const syncDialogFocus = () => {
    if (document.documentElement.getAttribute("data-mode") !== "tv") {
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
  const dialogObserver = new MutationObserver(syncDialogFocus);
  const modeObserver = new MutationObserver(syncDialogFocus);
  dialogObserver.observe(document.body, { childList: true, subtree: true });
  modeObserver.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["data-mode"],
  });

  const onKey = (e: KeyboardEvent) => {
    if (document.documentElement.getAttribute("data-mode") !== "tv") return;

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
      (active.tagName === "INPUT" ||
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

    const nodes = visibleFocusable(dialog ?? document);

    if (!nodes.length) return;
    if (!active || !nodes.includes(active)) {
      nodes[0]?.focus();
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
      if (dialog) e.preventDefault();
      return;
    }

    // On vertical moves into a NEW row that we've visited before, restore the
    // remembered focus (Netflix-style stickiness).
    if ((dir === "up" || dir === "down") && bestRowKey && bestRowKey !== activeRow.key) {
      const rememberedKey = rowMemory.get(bestRowKey);
      const remembered = rememberedKey
        ? nodes.find((node) => {
            const key = focusKey(node);
            return key === rememberedKey;
          })
        : undefined;
      if (remembered) best = remembered;
    }

    best.focus();
    best.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "smooth" });
    e.preventDefault();
  };

  window.addEventListener("keydown", onKey);
  document.addEventListener("focusin", syncDialogFocus);
  return () => {
    window.removeEventListener("keydown", onKey);
    document.removeEventListener("focusin", syncDialogFocus);
    dialogObserver.disconnect();
    modeObserver.disconnect();
    if (focusFrame) cancelAnimationFrame(focusFrame);
  };
}
