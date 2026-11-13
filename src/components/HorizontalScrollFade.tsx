import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";

export function HorizontalScrollFade({
  children,
  className,
  scrollRef: suppliedScrollRef,
}: {
  children: ReactNode;
  className: string;
  scrollRef?: RefObject<HTMLDivElement | null>;
}) {
  const internalScrollRef = useRef<HTMLDivElement>(null);
  const scrollRef = suppliedScrollRef ?? internalScrollRef;
  const [fades, setFades] = useState({ left: false, right: false });

  useEffect(() => {
    const element = scrollRef.current;
    if (!element) return;

    const updateFade = () => {
      const maxScroll = element.scrollWidth - element.clientWidth;
      const next = {
        left: element.scrollLeft > 2,
        right: maxScroll > 2 && element.scrollLeft < maxScroll - 2,
      };
      setFades((current) =>
        current.left === next.left && current.right === next.right ? current : next,
      );
    };

    element.addEventListener("scroll", updateFade, { passive: true });
    window.addEventListener("resize", updateFade);
    const resizeObserver =
      typeof ResizeObserver === "undefined" ? null : new ResizeObserver(updateFade);
    resizeObserver?.observe(element);
    const mutationObserver =
      typeof MutationObserver === "undefined" ? null : new MutationObserver(updateFade);
    mutationObserver?.observe(element, { childList: true, subtree: true });
    updateFade();

    return () => {
      element.removeEventListener("scroll", updateFade);
      window.removeEventListener("resize", updateFade);
      resizeObserver?.disconnect();
      mutationObserver?.disconnect();
    };
  }, []);

  return (
    <div className="ww-motion-enter relative min-w-0">
      <div ref={scrollRef} className={className}>
        {children}
      </div>
      {fades.left && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 left-0 z-10 w-14"
          style={{ background: "linear-gradient(to right, var(--nf-bg, #000), transparent)" }}
        />
      )}
      {fades.right && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 right-0 z-10 w-14"
          style={{ background: "linear-gradient(to left, var(--nf-bg, #000), transparent)" }}
        />
      )}
    </div>
  );
}
