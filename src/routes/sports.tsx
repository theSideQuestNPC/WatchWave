import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";

import { SportsMatches } from "@/components/live/SportsMatches";
import { DEFAULT_CHROME_AMBIENT } from "@/lib/continuousAmbient";

export const Route = createFileRoute("/sports")({
  component: SportsPage,
  head: () => ({
    meta: [
      { title: "Sports — WatchWave" },
      {
        name: "description",
        content: "Browse live sports streams and upcoming matches on WatchWave.",
      },
      { property: "og:title", content: "Sports — WatchWave" },
      { property: "og:description", content: "Browse live sports streams and upcoming matches on WatchWave." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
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
    <main
      className="ww-page-enter min-h-screen pt-[88px] text-white md:pt-[76px]"
      style={{ backgroundColor: DEFAULT_CHROME_AMBIENT }}
    >
      <div className="mx-auto max-w-[1800px] px-4 pt-4 md:px-8 lg:px-10">
        <h1 className="text-2xl font-bold">Sports</h1>
        <p className="mt-2 text-sm text-white/60">Streams come from third-party sports providers and may include ads.</p>
      </div>
      <SportsMatches now={now} />
    </main>
  );
}
