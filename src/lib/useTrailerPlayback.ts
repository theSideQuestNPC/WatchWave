import { useEffect, useState, type RefObject } from "react";
import { canPlayTrailer } from "./trailerPlayback";

/** Unmount previews rather than relying on asynchronous iframe pause commands. */
export function useTrailerPlayback(ref: RefObject<HTMLElement | null>, blocked: boolean) {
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
    if (ref.current) visibilityObserver.observe(ref.current);
    return () => {
      document.removeEventListener("visibilitychange", update);
      bodyObserver.disconnect();
      visibilityObserver.disconnect();
    };
  }, [ref]);
  return canPlayTrailer(visible, hidden, blocked || playerOpen);
}