import { Link, useRouterState } from "@tanstack/react-router";
import {
  CalendarClock,
  Clapperboard,
  House,
  Radio,
  Search,
  Shapes,
  Sparkles,
  TvMinimal,
} from "lucide-react";
import { useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  AmbientColorContext,
  DEFAULT_AMBIENT,
  DEFAULT_CHROME_AMBIENT,
} from "@/lib/continuousAmbient";
import { dockShouldCompact } from "@/lib/dockScroll";
import { useDisplayMode } from "@/lib/displayMode";

const TABS = [
  { to: "/", label: "Home", icon: House },
  { to: "/tv", label: "TV Shows", icon: TvMinimal },
  { to: "/movies", label: "Movies", icon: Clapperboard },
  { to: "/anime", label: "Anime", icon: Sparkles },
  { to: "/sports", label: "Sports", shortLabel: "Sports", icon: Radio },
] as const;

const LARGE_SCREEN_TABS = [
  { to: "/categories", label: "Categories", icon: Shapes },
  { to: "/upcoming", label: "Upcoming", icon: CalendarClock },
] as const;

function isTabActive(path: string, destination: string) {
  if (destination === "/") return path === "/";
  if (destination === "/sports") return path === "/live" || path === "/sports";
  return path === destination || path.startsWith(`${destination}/`);
}

export function MobileBottomDock({
  onSearch,
  alwaysVisible = false,
}: {
  onSearch: () => void;
  alwaysVisible?: boolean;
}) {
  const path = useRouterState({ select: (state) => state.location.pathname });
  const { tabletViewport } = useDisplayMode();
  const [largeScreen, setLargeScreen] = useState(false);
  const [compact, setCompact] = useState(false);
  useEffect(() => {
    const update = () => setCompact(previous => dockShouldCompact(window.scrollY, previous));
    update();
    window.addEventListener("scroll", update, { passive: true });
    return () => window.removeEventListener("scroll", update);
  }, [path]);

  useEffect(() => {
    const media = window.matchMedia("(min-width: 1024px)");
    const update = () => setLargeScreen(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);

  const ambientColor = useContext(AmbientColorContext);
  const livePage = isTabActive(path, "/sports");
  // Sports paints their own ambient chrome, but the dock stays on the
  // default chrome red there — the same one used on pages with no ambient — so
  // the bar reads identically everywhere.
  const useDefaultChrome = livePage || ambientColor === DEFAULT_AMBIENT;
  const dockColor = useDefaultChrome
    ? `color-mix(in srgb, ${DEFAULT_CHROME_AMBIENT} 58%, #000000)`
    : `color-mix(in srgb, ${ambientColor} 58%, #000000)`;

  const tabs = useMemo(() => (largeScreen ? [...TABS, ...LARGE_SCREEN_TABS] : TABS), [largeScreen]);
  const activeIndex = tabs.findIndex((tab) => isTabActive(path, tab.to));
  const mode = alwaysVisible ? "pinned" : tabletViewport ? "tablet" : "phone";

  // ─────────────────────────────────────────────────────────────
  // SINGLE BASE — everything derives from this one value.
  // Bigger base = bigger dock, icons, text, everything together.
  // ─────────────────────────────────────────────────────────────
  const base =
    mode === "phone"
      ? "clamp(17px, 4.8vw, 26px)" // ↑ bigger than before
      : mode === "tablet"
        ? "clamp(19px, 3vmin, 27px)" // ↑ bigger than before
        : "clamp(18px, 2.4vmin, 23px)";

  // ─────────────────────────────────────────────────────────────
  // MULTIPLIERS — tuned so icons fill the dock nicely,
  // gap is tight, and text is clearly readable.
  // ─────────────────────────────────────────────────────────────
  const S = {
    icon: `calc(${base} * 1.55)`, // ↑ bigger icons (was 1.45)
    label: `calc(${base} * 0.88)`, // ↑ bigger text  (was 0.82)
    height: `calc(${base} * 3.4)`, // ↑ taller dock  (was 3.1)
    padding: `calc(${base} * 0.38)`, // ↓ tighter dock padding
    gap: `calc(${base} * 0.35)`, // gap between icon and label
    activePadX: `calc(${base} * 0.6)`, // horizontal padding on active pill
    tabGap: `calc(${base} * 0.1)`, // ↓↓ MUCH tighter gap between tabs
    inactivePadX: `calc(${base} * 0.45)`, // ↓ tighter inactive tab padding
  };

  const navMaxWidth = mode === "phone" ? "calc(100vw - 20px)" : "calc(100vw - 32px)";
  const navWidth = mode === "phone" ? navMaxWidth : mode === "pinned" ? undefined : "max-content";
  const pinnedTabWidth = `calc(${base} * 2.6)`;

  const tabListRef = useRef<HTMLDivElement>(null);
  const tabRefs = useRef<Array<HTMLAnchorElement | null>>([]);
  const [selector, setSelector] = useState({ left: 0, width: 0 });

  useLayoutEffect(() => {
    const updateSelector = () => {
      const tab = tabRefs.current[activeIndex];
      if (!tab) return;
      setSelector({ left: tab.offsetLeft, width: tab.offsetWidth });
    };
    updateSelector();
    const observer = new ResizeObserver(updateSelector);
    if (tabListRef.current) observer.observe(tabListRef.current);
    tabRefs.current.forEach((tab) => tab && observer.observe(tab));
    document.fonts?.ready.then(updateSelector);
    return () => observer.disconnect();
  }, [activeIndex, mode, tabs.length]);

  return (
    <div
      data-ww-dock=""
      data-compact={compact}
      className={`fixed inset-x-0 bottom-[calc(7px+env(safe-area-inset-bottom))] z-[95] flex justify-center ${
        tabletViewport || alwaysVisible ? "" : "lg:hidden"
      }`}
    >
      <nav
        aria-label="Primary mobile navigation"
        className={`ww-scroll-dock flex items-center rounded-full ${mode === "pinned" ? "w-fit" : ""}`}
        style={{
          backgroundColor: dockColor,
          backdropFilter: "blur(18px) saturate(1.2)",
          width: navWidth,
          maxWidth: navMaxWidth,
          height: S.height,
          padding: S.padding,
        }}
      >
        <div
          ref={tabListRef}
          className={`relative flex h-full min-w-0 items-center ${
            mode === "phone" ? "flex-1" : mode === "pinned" ? "flex-none justify-center" : "flex-none"
          }`}
          style={{ gap: S.tabGap }}
        >
          {/* Active pill */}
          <span
            aria-hidden="true"
            className="pointer-events-none absolute left-0 top-0 h-full rounded-full transition-[transform,width] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
            style={{
              width: selector.width,
              transform: `translateX(${selector.left}px)`,
              backgroundColor: "rgba(255, 255, 255, 0.16)",
            }}
          />

          {tabs.map((tab, index) => {
            const active = isTabActive(path, tab.to);
            const Icon = tab.icon;
            return (
              <Link
                key={tab.to}
                ref={(element) => {
                  tabRefs.current[index] = element;
                }}
                to={tab.to}
                aria-label={tab.label}
                aria-current={active ? "page" : undefined}
                className="group relative z-10 flex h-full min-w-0 items-center justify-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
                style={{
                  color: "#ffffff",
                  fontFamily: '"Inter Variable", system-ui, sans-serif',
                  gap: active ? S.gap : undefined,
                  paddingInline: mode === "phone" ? `calc(${base} * 0.2)` : active ? S.activePadX : S.inactivePadX,
                  flex: mode === "phone" ? (active ? "2.5 1 0" : "1 1 0") : "0 0 auto",
                  width: !active && mode === "pinned" ? pinnedTabWidth : undefined,
                }}
              >
                <Icon
                  className={`shrink-0 transition-transform duration-200 ease-out group-hover:-translate-y-0.5 group-hover:scale-110 group-hover:-rotate-6 group-active:scale-90 motion-reduce:transition-none ${
                    active ? "-translate-y-0.5 scale-105" : ""
                  }`}
                  style={{ width: S.icon, height: S.icon }}
                  strokeWidth={1.9}
                  aria-hidden="true"
                />
                {active ? (
                  <span className="min-w-0 truncate font-bold" style={{ fontSize: S.label }}>
                    {"shortLabel" in tab ? tab.shortLabel : tab.label}
                  </span>
                ) : null}
              </Link>
            );
          })}

          {/* Search button */}
          <button
            type="button"
            onClick={onSearch}
            aria-label="Open search"
            className="group grid h-full shrink-0 place-items-center rounded-full text-white transition-colors hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
            style={{
              width: mode === "pinned" ? pinnedTabWidth : undefined,
              flex: mode === "phone" ? "1 1 0" : undefined,
              minWidth: 0,
              paddingInline: mode === "phone" ? `calc(${base} * 0.2)` : S.inactivePadX,
            }}
          >
            <Search
              className="shrink-0 transition-transform duration-200 ease-out group-hover:-translate-y-0.5 group-hover:scale-110 group-active:scale-90 motion-reduce:transition-none"
              style={{ width: S.icon, height: S.icon }}
              strokeWidth={1.9}
              aria-hidden="true"
            />
          </button>
        </div>
      </nav>
    </div>
  );
}
