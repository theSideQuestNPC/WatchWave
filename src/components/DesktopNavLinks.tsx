// =============================================================
// DesktopNavLinks.tsx
// The desktop nav row with a single pill that slides to the active link,
// like Netflix's top bar. One pill element, measured from the active link,
// so it glides between items instead of fading in and out on each one.
// =============================================================

import { Link } from "@tanstack/react-router";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
} from "react";

export type NavLinkItem = {
  to: string;
  label: string;
  external?: boolean;
};

// useLayoutEffect warns during SSR; fall back to useEffect on the server.
const useIsoLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;

const PILL_HEIGHT = 36;
const SLIDE_MS = 380;
const EASE = "cubic-bezier(0.22, 1, 0.36, 1)";

function findLink(nav: HTMLElement | null, to: string): HTMLElement | null {
  if (!nav) return null;
  for (const el of nav.querySelectorAll<HTMLElement>("[data-nav-to]")) {
    if (el.getAttribute("data-nav-to") === to) return el;
  }
  return null;
}

type PillState = {
  x: number;
  w: number;
  visible: boolean;
  // Snap into place with no animation (first paint, resize, font load).
  instant: boolean;
};

export function DesktopNavLinks({
  items,
  activeTo,
  fontFamily,
}: {
  items: NavLinkItem[];
  /** `to` of the item matching the current page, or null (e.g. on /search). */
  activeTo: string | null;
  fontFamily: string;
}) {
  const navRef = useRef<HTMLElement>(null);
  const activeRef = useRef(activeTo);
  activeRef.current = activeTo;
  const firstMeasure = useRef(true);

  const [pill, setPill] = useState<PillState>({ x: 0, w: 0, visible: false, instant: true });

  const measure = useCallback((instant: boolean) => {
    const to = activeRef.current;
    const el = to ? findLink(navRef.current, to) : null;
    // No active link (or the nav is display:none on mobile): fade the pill out
    // in place and keep its last position for the next slide-in.
    if (!el || el.offsetWidth === 0) {
      setPill((p) => (p.visible ? { ...p, visible: false, instant: false } : p));
      return;
    }
    const x = el.offsetLeft;
    const w = el.offsetWidth;
    setPill((p) => (p.visible && p.x === x && p.w === w ? p : { x, w, visible: true, instant }));
  }, []);

  // Route change: slide. The very first measure just places the pill.
  useIsoLayoutEffect(() => {
    measure(firstMeasure.current);
    firstMeasure.current = false;
  }, [activeTo, measure]);

  // Layout changes (resize, the web font loading, the right-hand icons
  // appearing) move the links, so re-place the pill without animating.
  useEffect(() => {
    const nav = navRef.current;
    if (!nav || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => measure(true));
    ro.observe(nav);
    nav.querySelectorAll<HTMLElement>("[data-nav-to]").forEach((el) => ro.observe(el));
    let cancelled = false;
    document.fonts?.ready.then(() => {
      if (!cancelled) measure(true);
    });
    return () => {
      cancelled = true;
      ro.disconnect();
    };
  }, [measure, items]);

  const linkStyle = (active: boolean): CSSProperties => ({
    fontFamily,
    fontSize: 15,
    // Same weight active or not: a weight change would resize the link and
    // make the pill jitter.
    fontWeight: 500,
    letterSpacing: "0.02em",
    color: active ? "#ffffff" : "#e5e5e5",
    whiteSpace: "nowrap",
    lineHeight: 1.3,
    textDecoration: "none",
    padding: "0 var(--ww-nav-px)",
  });

  const linkClass = (active: boolean) =>
    `relative z-[1] shrink-0 inline-flex items-center h-full rounded-full transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70 ${
      active ? "" : "hover:text-[#b3b3b3]!"
    }`;

  return (
    <>
      <style>{`
        .wwave-navlinks::-webkit-scrollbar { display: none; }
        @media (prefers-reduced-motion: reduce) { .wwave-pill { transition: none !important; } }
      `}</style>
      <nav
        ref={navRef}
        aria-label="Primary"
        className="wwave-navlinks relative hidden h-full min-w-0 flex-1 flex-nowrap items-center lg:flex mr-auto overflow-hidden"
        style={
          {
            position: "relative",
            gap: 0,
            scrollbarWidth: "none",
            // Horizontal padding inside each link is what the pill wraps. It
            // tightens on narrow windows so the row doesn't start clipping.
            ["--ww-nav-px" as string]: "clamp(0.3rem, calc(8vw - 70px), 10px)",
          } as CSSProperties
        }
      >
        {/* The pill. Sits behind the links (they are z-[1]). */}
        <span
          aria-hidden="true"
          data-visible={pill.visible ? "true" : "false"}
          className="wwave-pill pointer-events-none"
          style={{
            position: "absolute",
            left: 0,
            top: "50%",
            borderRadius: 9999,
            height: PILL_HEIGHT,
            width: pill.w,
            transform: `translate3d(${pill.x}px, -50%, 0)`,
            opacity: pill.visible ? 1 : 0,
            background: "rgba(255,255,255,0.14)",
            boxShadow: "none",
            willChange: "transform, width",
            transition: pill.instant
              ? "none"
              : `transform ${SLIDE_MS}ms ${EASE}, width ${SLIDE_MS}ms ${EASE}, opacity 220ms ease`,
          }}
        />

        {items.map((n) => {
          const active = n.to === activeTo;
          return n.external ? (
            <a
              key={n.to}
              data-nav-to={n.to}
              href={n.to}
              target="_blank"
              rel="noopener noreferrer"
              className={linkClass(false)}
              style={linkStyle(false)}
            >
              {n.label}
            </a>
          ) : (
            <Link
              key={n.to}
              data-nav-to={n.to}
              to={n.to}
              className={linkClass(active)}
              style={linkStyle(active)}
              aria-current={active ? "page" : undefined}
            >
              {n.label}
            </Link>
          );
        })}
      </nav>
    </>
  );
}
