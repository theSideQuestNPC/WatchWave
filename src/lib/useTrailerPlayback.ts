import { useEffect, useState, type RefObject } from "react";
import { canPlayTrailer } from "./trailerPlayback";
import { usePlayerPreferences, isNativeApp } from "./playerPreferences";

/** Unmount previews rather than relying on asynchronous iframe pause commands. */
export function useTrailerPlayback(
  ref: RefObject<HTMLElement | null>,
  blocked: boolean,
  // Keep YouTube postMessage login noise out of any console that forwards
  // these handlers. The iframe keeps working; the "listening"/retry chatter
  // is still sent, just not re-emitted by this hook.
  _noConsoleSpam = true,
  heroRegionRef?: RefObject<HTMLElement | null>,
  suppressed = false,
) {
  const dataSaver = usePlayerPreferences().preferences.dataSaver && isNativeApp();
  const [visible, setVisible] = useState(false);
  const [hidden, setHidden] = useState(false);
  const [playerOpen, setPlayerOpen] = useState(false);
  useEffect(() => {
    const update = () => {
      setHidden(document.hidden);
      setPlayerOpen(document.body.hasAttribute("data-player-open"));
    };
    update();
    document.addEventListener("visibilitychange", update);
    const bodyObserver = new MutationObserver(update);
    bodyObserver.observe(document.body, { attributes: true, attributeFilter: ["data-player-open"] });
    const visibilityObserver = new IntersectionObserver(([entry]) => {
      setVisible(entry?.isIntersecting === true);
    }, { threshold: 0 });
    const targets: Element[] = [
      ref.current,
      ...(heroRegionRef ? [heroRegionRef.current].filter(Boolean) as Element[] : []),
    ].filter((c): c is Element => c != null);
    for (const el of targets) visibilityObserver.observe(el);
    return () => {
      document.removeEventListener("visibilitychange", update);
      bodyObserver.disconnect();
      visibilityObserver.disconnect();
    };
  }, [ref, heroRegionRef]);
  return canPlayTrailer(visible, hidden, blocked || suppressed || playerOpen || dataSaver);
}