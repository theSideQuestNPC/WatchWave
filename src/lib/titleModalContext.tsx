import {
  createContext,
  useContext,
  useState,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { api, type MediaItem } from "@/lib/api";
import { prefetchQuery } from "@/lib/dataFetch";

interface TitleModalState {
  /** The media type (movie, tv, anime) */
  type: string;
  /** The numeric ID */
  id: number;
  /** Optional: the card's bounding rect for scale-from-card animation */
  originRect?: DOMRect;
  resume?: boolean;
  requestId: number;
  /** Skip warp animation (for direct play from hover) */
  skipWarp?: boolean;
  /** Optional: specific season/episode to resume from */
  resumeEp?: { season?: number; episode?: number };
  /** Card data for an immediate first paint while full details load. */
  initialItem?: MediaItem;
}

interface TitleModalCtx {
  active: TitleModalState | null;
  open: (type: string, id: number, originRect?: DOMRect, resume?: boolean, skipWarp?: boolean, resumeEp?: { season?: number; episode?: number }, initialItem?: MediaItem) => void;
  close: () => void;
  /**
   * Instant-play curtain: hides the screen the moment playback is requested
   * and lifts once the player overlay is up. Opened-in-resume titles (hover
   * Play/Resume, hero Play) throw it over the screen instantly, so the details
   * page is never visible while playback starts underneath.
   */
  endWarp: () => void;
}

type TitleModalActions = Omit<TitleModalCtx, "active">;
type TitleModalActive = Pick<TitleModalCtx, "active">;

const ActionsCtx = createContext<TitleModalActions>({
  open: () => {},
  close: () => {},
  endWarp: () => {},
});
const ActiveCtx = createContext<TitleModalActive>({
  active: null,
});

export function useTitleModalActions() {
  return useContext(ActionsCtx);
}

export function useTitleModalState() {
  return useContext(ActiveCtx);
}

export function useTitleModal() {
  return { ...useTitleModalState(), ...useTitleModalActions() };
}

export function TitleModalProvider({ children }: { children: ReactNode }) {
  const [active, setActive] = useState<TitleModalState | null>(null);
  const closeRef = useRef<() => void>(() => {});
  // Warp curtain: 0 = hidden (unmounted), 1 = covering (the wipe is sweeping
  // down), 2 = lifting (fading out to reveal the player underneath).
  const [warp, setWarp] = useState<0 | 1 | 2>(0);
  const requestId = useRef(0);

  const open = useCallback((type: string, id: number, originRect?: DOMRect, resume = false, skipWarp = false, resumeEp?: { season?: number; episode?: number }, initialItem?: MediaItem) => {
    requestId.current += 1;
    // Anime items now carry type "tv"/"movie" (with an isAnime flag), so every
    // open goes down the TMDB detail path. Legacy "anime" values map to "tv".
    const detailType = type === "anime" ? "tv" : type;
    if (detailType === "movie" || detailType === "tv") {
      // Skip prefetch if tab is hidden (prevents hammering when switching apps)
      if (typeof document === "undefined" || !document.hidden) {
        prefetchQuery(["d", detailType, id], () => api.detail(detailType, id), 5 * 60 * 1000, 0);
      }
    }
    // The modal is code-split and mounted on first open. The idle prefetch in
    // TitleModalMount normally has the chunk already; this closes the gap when
    // a title is opened before the page ever went idle. A second call is a
    // cache hit, so this is free.
    void import("@/components/TitleModal").catch(() => {});
    setActive({ type, id, originRect, resume, requestId: requestId.current, skipWarp, resumeEp, initialItem });
    // Don't start the wipe until playback actually begins. Starting it before
    // the detail query / modal mount usually leaves the wipe covering the screen
    // before the player iframe is ready, so the fade either never finishes or
    // tears down mid-transition and leaves a permanent black screen.
    // Skip warp entirely if skipWarp is true (direct play from hover).
    // For skipWarp we still start the curtain later, the moment the first play
    // is triggered inside TitleModalInner, so the details page can paint at least
    // once before the player takes over.
    if (!skipWarp) {
      setWarp(resume ? 1 : 0);
    }
  }, []);

  const endWarp = useCallback(() => {
    setWarp((w) => (w === 1 ? 2 : w));
  }, []);

  const close = useCallback(() => {
    setWarp(0);
    setActive(null);
  }, []);

  // State 2 = fading out: cancel the safety lift and unmount the curtain
  // once the fade has had time to finish.
  useEffect(() => {
    if (warp !== 2) return;
    const t = window.setTimeout(() => setWarp(0), 650);
    return () => window.clearTimeout(t);
  }, [warp]);

  // Store close in ref so the modal can call it
  closeRef.current = close;

  const curtain =
    warp !== 0
      ? createPortal(
          <div
            aria-hidden
            className={`pointer-events-none fixed inset-0 z-[500] bg-black transition-opacity duration-[600ms] ${warp === 1 ? "opacity-100" : "opacity-0"}`}
          />,
          document.body,
        )
      : null;
  const actions = useMemo(() => ({ open, close, endWarp }), [open, close, endWarp]);
  const activeState = useMemo(() => ({ active }), [active]);

  return (
    <ActionsCtx.Provider value={actions}>
      <ActiveCtx.Provider value={activeState}>
        {children}
        {curtain}
      </ActiveCtx.Provider>
    </ActionsCtx.Provider>
  );
}
