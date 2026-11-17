// Display Mode: user-selectable UI density profile. Applied as a `data-mode`
// attribute on <html> so plain CSS selectors in styles.css can target it.
// Per-device by design (stored in localStorage on this device only).
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { installSpatialNav } from "./spatialNav";
import { isTabletViewport as detectTabletViewport } from "./deviceCategory";
import { detectForcedTv } from "./tvMode";

export type Mode = "auto" | "tv" | "desktop" | "tablet" | "mobile";
export type ResolvedMode = Exclude<Mode, "auto">;
export type NavigationStyle = "normal" | "dock";

const KEY = "pf_display_mode";
const NAVIGATION_STYLE_KEY = "pf_navigation_style";

function detectAuto(): ResolvedMode {
  if (typeof window === "undefined") return "desktop";
  const ua = navigator.userAgent || "";
  const uaTv =
    /TV|SmartTV|SMART-TV|WebOS|Web0S|Tizen|BRAVIA|AFT[A-Z]|HbbTV|NetCast|VIERA|Roku|PlayStation|Xbox|Nintendo/i.test(
      ua,
    );
  if (uaTv) return "tv";

  const width = window.innerWidth;
  if (detectTabletViewport(window.screen.width, window.screen.height, navigator.maxTouchPoints)) {
    return "tablet";
  }

  // pointer:coarse hints at touch device (phone/tablet); pointer:fine → mouse.
  const coarse = window.matchMedia?.("(pointer: coarse)").matches;
  const fine = window.matchMedia?.("(pointer: fine)").matches;
  if (width < 640) return "mobile";
  if (width < 1024) return coarse && !fine ? "tablet" : "desktop";
  if (width < 1600) return "desktop";
  // Very wide + coarse (living-room screen) → TV; otherwise stay desktop.
  return coarse && !fine ? "tv" : "desktop";
}

interface Ctx {
  mode: Mode;
  resolved: ResolvedMode;
  tabletViewport: boolean;
  navigationStyle: NavigationStyle;
  setMode: (m: Mode) => void;
  setNavigationStyle: (style: NavigationStyle) => void;
  needsPick: boolean;
  dismiss: () => void;
  openPicker: () => void;
}
const DisplayModeCtx = createContext<Ctx | null>(null);

export function DisplayModeProvider({ children }: { children: ReactNode }) {
  const [mode, setModeState] = useState<Mode>("auto");
  const [resolved, setResolved] = useState<ResolvedMode>("desktop");
  const [tabletViewport, setTabletViewport] = useState(false);
  const [navigationStyle, setNavigationStyleState] = useState<NavigationStyle>("normal");
  const [needsPick, setNeedsPick] = useState(false);
  const [forcedTv, setForcedTv] = useState(false);
  const resolvedRef = useRef<ResolvedMode>("desktop");

  useEffect(() => {
    if (typeof window === "undefined") return;
    const stored = window.localStorage.getItem(KEY) as Mode | null;
    const forced = detectForcedTv();
    setForcedTv(forced);
    if (stored) setModeState(stored);
    else if (!forced) setNeedsPick(true);
    const storedNavigationStyle = window.localStorage.getItem(NAVIGATION_STYLE_KEY);
    if (storedNavigationStyle === "normal" || storedNavigationStyle === "dock") {
      setNavigationStyleState(storedNavigationStyle);
    }
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const compute = () => {
      setTabletViewport(
        detectTabletViewport(window.screen.width, window.screen.height, navigator.maxTouchPoints),
      );
      const next = forcedTv ? "tv" : mode === "auto" ? detectAuto() : mode;
      if (next === resolvedRef.current) return;

      const scrollY = window.scrollY;
      resolvedRef.current = next;
      setResolved(next);
      window.requestAnimationFrame(() => window.scrollTo(0, scrollY));
    };
    compute();
    window.addEventListener("resize", compute);
    return () => window.removeEventListener("resize", compute);
  }, [mode, forcedTv]);

  useEffect(() => {
    if (typeof document === "undefined") return;
    document.documentElement.setAttribute("data-mode", resolved);
  }, [resolved]);

  useEffect(() => installSpatialNav(), []);

  const setMode = (m: Mode) => {
    setModeState(m);
    try {
      window.localStorage.setItem(KEY, m);
    } catch {
      /* private mode */
    }
    setNeedsPick(false);
  };

  const setNavigationStyle = (style: NavigationStyle) => {
    setNavigationStyleState(style);
    try {
      window.localStorage.setItem(NAVIGATION_STYLE_KEY, style);
    } catch {
      /* private mode */
    }
  };

  return (
    <DisplayModeCtx.Provider
      value={{
        mode,
        resolved,
        tabletViewport,
        navigationStyle,
        setMode,
        setNavigationStyle,
        needsPick,
        dismiss: () => setNeedsPick(false),
        openPicker: () => setNeedsPick(true),
      }}
    >
      {children}
    </DisplayModeCtx.Provider>
  );
}

export function useDisplayMode() {
  const c = useContext(DisplayModeCtx);
  if (!c) throw new Error("useDisplayMode must be used inside <DisplayModeProvider>");
  return c;
}
