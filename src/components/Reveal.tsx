import { useEffect, useRef, useState, type ReactNode } from "react";

/**
 * Reveals its children with the app's soft rise once they scroll into view.
 *
 * This mounts with the *content* (not with the row's skeleton), so a shelf that
 * finishes loading off-screen stays hidden and then eases in when the user
 * actually reaches it — instead of animating during page load where nobody sees
 * it. `skipWithin` opts out inside surfaces that already animate themselves
 * (the home page wraps its shelves in `.home-scroll-reveal`).
 */
export function Reveal({
  children,
  className,
  skipWithin = ".home-scroll-reveal",
}: {
  children: ReactNode;
  className?: string;
  skipWithin?: string | null;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<"waiting" | "shown" | "skip">("waiting");

  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    if (
      (skipWithin && element.closest(skipWithin)) ||
      typeof IntersectionObserver === "undefined"
    ) {
      setState("skip");
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        observer.disconnect();
        setState("shown");
      },
      // Fire just before the row is fully on screen so the movement finishes
      // as it settles, rather than starting late.
      { rootMargin: "0px 0px -6% 0px", threshold: 0.01 },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [skipWithin]);

  return (
    <div
      ref={ref}
      className={`${state === "skip" ? "" : "ww-scroll-reveal"} ${
        state === "shown" ? "is-shown" : ""
      } ${className ?? ""}`}
    >
      {children}
    </div>
  );
}
