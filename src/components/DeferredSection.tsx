import { startTransition, useEffect, useRef, useState, type ReactNode } from "react";
import { cancelIdleScope, queueIdleTask } from "@/lib/idlePreload";

/** Mount expensive catalog content just before it reaches the viewport. */
export function DeferredSection({
  children,
  placeholderHeight,
  fallback,
}: {
  children: ReactNode;
  placeholderHeight?: number;
  /** Cheap loading content appears immediately while expensive children stay deferred. */
  fallback?: ReactNode;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const scope = `section:${Math.random()}`;
    if (typeof IntersectionObserver === "undefined") {
      setReady(true);
      return;
    }
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      observer.disconnect();
      queueIdleTask(scope, "high", () => startTransition(() => setReady(true)));
    }, { rootMargin: "800px 0px" });
    observer.observe(element);
    return () => {
      observer.disconnect();
      cancelIdleScope(scope);
    };
  }, []);
  return (
    <div
      ref={ref}
      className={ready ? undefined : "catalog-section-placeholder"}
      style={!ready && placeholderHeight !== undefined ? { minHeight: placeholderHeight } : undefined}
    >
      {ready ? children : fallback ?? null}
    </div>
  );
}