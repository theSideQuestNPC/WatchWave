// Cross-origin embed popup/redirect ad guard.
//
// Blocks redirect ads, popup hijacks, and overlay divs from embeds without
// interfering with their playback initialization.
// NOTE: We intentionally do NOT override window.open — many embeds need it
// to initialize their player UI. The beforeunload guard and click hijack
// blocks already catch the ad patterns.
//
// Safe to call multiple times — subsequent calls are no-ops.
let installed = false;

export function installAdGuard() {
  if (installed || typeof window === "undefined") return;
  installed = true;

  // 1. Prompt on unexpected top-level navigation. Embeds try to hijack the
  //    tab by assigning to `top.location`. beforeunload gives the user a
  //    "leave / stay" prompt so they can cancel the redirect.
  let armed = true;
  window.addEventListener("beforeunload", (e) => {
    if (!armed) return;
    if (!document.body.classList.contains("ww-player-open")) return;
    e.preventDefault();
    (e as unknown as { returnValue: string }).returnValue = "";
    return "";
  });

  // 2. Freeze onbeforeunload so embeds can't clear our guard by nulling it.
  try {
    Object.defineProperty(window, "onbeforeunload", {
      configurable: false,
      get() {
        return null;
      },
      set() {
        /* swallow */
      },
    });
  } catch {
    /* already defined — ignore */
  }

  // 3. Block click hijacks: anchor clicks with target="_blank" originating
  //    from inside the player container are almost always ad overlays.
  document.addEventListener(
    "click",
    (e) => {
      if (!document.body.classList.contains("ww-player-open")) return;
      const t = e.target as HTMLElement | null;
      if (!t) return;

      // Block _blank anchor clicks
      const a = t.closest("a") as HTMLAnchorElement | null;
      if (a && a.target === "_blank") {
        e.preventDefault();
        e.stopPropagation();
      }

      // Block clicks on transparent overlay divs (common ad pattern)
      const cs = getComputedStyle(t);
      if (
        cs.position === "fixed" &&
        (cs.zIndex === "2147483647" || parseInt(cs.zIndex) > 9999) &&
        cs.opacity === "0"
      ) {
        e.preventDefault();
        e.stopPropagation();
        t.remove();
      }
    },
    true,
  );

  // 4. Block touch hijacks on mobile — some ads intercept touch events.
  document.addEventListener(
    "touchstart",
    (e) => {
      if (!document.body.classList.contains("ww-player-open")) return;
      const t = e.target as HTMLElement | null;
      if (!t) return;
      const cs = getComputedStyle(t);
      if (cs.position === "fixed" && (cs.zIndex === "2147483647" || parseInt(cs.zIndex) > 9999)) {
        e.preventDefault();
        e.stopPropagation();
      }
    },
    true,
  );

  // 5. MutationObserver: auto-remove ad overlay divs injected while player is open.
  const observer = new MutationObserver((mutations) => {
    if (!document.body.classList.contains("ww-player-open")) return;
    for (const m of mutations) {
      for (const node of m.addedNodes) {
        if (node.nodeType !== 1) continue;
        const el = node as HTMLElement;
        const cs = getComputedStyle(el);
        if (
          cs.position === "fixed" &&
          (cs.zIndex === "2147483647" || parseInt(cs.zIndex) > 9999) &&
          cs.opacity === "0"
        ) {
          el.remove();
        }
      }
    }
  });
  observer.observe(document.documentElement, {
    childList: true,
    subtree: true,
  });

  // 6. Block Ctrl+click / Cmd+click that open new tabs from inside the player.
  document.addEventListener(
    "click",
    (e) => {
      if (!document.body.classList.contains("ww-player-open")) return;
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        e.stopPropagation();
      }
    },
    true,
  );

  // 7. Block drag-to-new-tab.
  document.addEventListener(
    "dragstart",
    (e) => {
      if (!document.body.classList.contains("ww-player-open")) return;
      e.preventDefault();
    },
    true,
  );

  // Expose a disarm hook for our own explicit navigations.
  (window as unknown as { __disarmAdGuard?: () => void }).__disarmAdGuard = () => {
    armed = false;
    setTimeout(() => {
      armed = true;
    }, 1500);
  };
}

/** Mark the streaming player as open so beforeunload guards top-level
 *  redirects only while it's mounted. Returns a cleanup fn. */
export function markPlayerOpen(): () => void {
  if (typeof document === "undefined") return () => {};
  document.body.classList.add("ww-player-open");
  return () => document.body.classList.remove("ww-player-open");
}
