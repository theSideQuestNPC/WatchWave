import { createFileRoute } from "@tanstack/react-router";
import { publicPageHead, SPORTS_SHARE_IMAGE } from "@/lib/seo";
import { useEffect, useState } from "react";

import { SportsMatches } from "@/components/live/SportsMatches";
import { DEFAULT_CHROME_AMBIENT } from "@/lib/continuousAmbient";

export const Route = createFileRoute("/sports")({
  component: SportsPage,
  head: () =>
    publicPageHead({
      path: "/sports",
      title: "Live Sports & Upcoming Matches — WatchWave",
      description: "Browse live sports streams and upcoming matches on WatchWave.",
      image: SPORTS_SHARE_IMAGE,
      imageAlt: "WatchWave Sports — live matches and upcoming games",
    }),
});

function SportsPage() {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  return (
    <main
      className="ww-page-enter min-h-screen pt-[88px] text-white md:pt-[76px]"
      style={{ backgroundColor: DEFAULT_CHROME_AMBIENT }}
    >
      <div className="mx-auto max-w-[1800px] px-4 pt-4 md:px-8 lg:px-10">
        <h1 className="text-2xl font-bold">Sports</h1>
        <p className="mt-2 text-sm text-white/60">
          Streams come from third-party sports providers and may include ads.
        </p>
      </div>
      <SportsMatches now={now} />
    </main>
  );
}
