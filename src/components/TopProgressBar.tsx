import { useEffect, useState } from "react";
import { useRouterState } from "@tanstack/react-router";

export function TopProgressBar() {
  const isBusy = useRouterState({
    select: (s) => s.status === "pending" || s.isLoading,
  });

  const [visible, setVisible] = useState(false);
  const [progress, setProgress] = useState(30);

  useEffect(() => {
    if (isBusy) {
      setVisible(true);
      setProgress(30);

      const interval = window.setInterval(() => {
        setProgress((p) => {
          if (p >= 90) return 90;
          return p + Math.random() * 10;
        });
      }, 200);

      return () => window.clearInterval(interval);
    }

    if (!visible) return;

    setProgress(100);
    const timer = window.setTimeout(() => {
      setVisible(false);
      setProgress(30);
    }, 220);
    return () => window.clearTimeout(timer);
  }, [isBusy, visible]);

  if (!visible) return null;

  return (
    <div
      aria-hidden
      data-top-progress-bar=""
      className="fixed top-0 left-0 right-0 z-[9999] h-[3px] pointer-events-none"
    >
      <div
        className="h-full bg-[var(--brand,#e50914)] transition-all duration-300 ease-out"
        style={{ width: `${progress}%` }}
      />
    </div>
  );
}
