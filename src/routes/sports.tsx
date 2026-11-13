import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";

import { SportsMatches } from "@/components/live/SportsMatches";

export const Route = createFileRoute("/sports")({
  component: SportsPage,
  head: () => ({
    meta: [
      { title: "Live Sports — WatchWave" },
      {
        name: "description",
        content: "Browse live sports streams and upcoming matches on WatchWave.",
      },
    ],
  }),
});

function SportsPage() {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  return (
    <main className="ww-page-enter min-h-screen bg-[#1e1e22] pt-[88px] text-white md:pt-[76px]">
      <SportsMatches now={now} />
    </main>
  );
}
