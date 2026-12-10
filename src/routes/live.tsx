import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Search } from "lucide-react";

import { ChannelDirectory } from "@/components/live/ChannelDirectory";
import { ChannelPanel } from "@/components/live/ChannelPanel";
import { EpgGuide } from "@/components/live/EpgGuide";
import { LiveGuideError, LiveHero, LiveHeroSkeleton } from "@/components/live/LiveHero";
import { LiveSportsPreview, SportsMatches } from "@/components/live/SportsMatches";
import { useQuery } from "@/lib/dataFetch";
import {
  fetchLiveGuide,
  GUIDE_FILTERS,
  LIVE_GUIDE_STALE_TIME_MS,
  type GuideFilter,
  type LiveChannel,
} from "@/lib/liveTv";
import { DEFAULT_CHROME_AMBIENT } from "@/lib/continuousAmbient";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/live")({
  validateSearch: (search: Record<string, unknown>) => ({
    channel: typeof search.channel === "string" ? search.channel : "",
  }),
  component: LiveTv,
  head: () => ({
    meta: [
      { title: "Live TV & Sports — WatchWave" },
      {
        name: "description",
        content:
          "Watch live TV and sports with a full channel guide, now-and-next schedules and every live channel in one place.",
      },
      { property: "og:title", content: "Live TV & Sports — WatchWave" },
      { property: "og:description", content: "Watch live TV and sports with a full channel guide, now-and-next schedules and every live channel in one place." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
});

function useMounted() {
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  return mounted;
}

function useNow(mounted: boolean) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!mounted) return;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, [mounted]);
  return now;
}

function LiveTv() {
  const { channel: requestedChannelId } = Route.useSearch();
  const mounted = useMounted();
  const now = useNow(mounted);
  const [section, setSection] = useState<"live" | "sports">("live");
  const [filter, setFilter] = useState<GuideFilter>("Featured");
  const [channelSearch, setChannelSearch] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(() => requestedChannelId || null);
  const [inspected, setInspected] = useState<{ channelId: string; start: string } | null>(null);

  const guide = useQuery({
    queryKey: ["live", "guide"],
    queryFn: fetchLiveGuide,
    staleTime: LIVE_GUIDE_STALE_TIME_MS,
    retry: 1,
  });

  // The feed refreshes its now/next window server-side every minute; poll while
  // the tab is visible so "on now" doesn't drift past the programme it shows.
  const refetchRef = useRef(guide.refetch);
  refetchRef.current = guide.refetch;
  useEffect(() => {
    if (!mounted) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void refetchRef.current();
    }, 120_000);
    return () => window.clearInterval(timer);
  }, [mounted]);

  const channels = useMemo(() => {
    const data = guide.data;
    if (!data) return [];
    const categoryChannels =
      filter === "Featured"
        ? data.epgChannels
        : filter === "All"
          ? data.channels
          : data.channels.filter((channel) => channel.category === filter);
    const query = channelSearch.trim().toLocaleLowerCase();
    if (!query) return categoryChannels;
    return categoryChannels.filter((channel) =>
      [
        channel.name,
        channel.id,
        channel.category,
        channel.region,
        channel.sport,
        channel.now?.title,
        channel.next?.title,
      ]
        .filter(Boolean)
        .some((value) => value?.toLocaleLowerCase().includes(query)),
    );
  }, [guide.data, filter, channelSearch]);

  const guideChannels = channels;

  const heroChannel = useMemo<LiveChannel | null>(() => {
    const data = guide.data;
    if (!data) return null;
    const tvChannels = data.channels.filter((channel) => !channel.id.startsWith("sf-"));
    const selected = selectedId
      ? tvChannels.find((channel) => channel.id === selectedId)
      : undefined;
    return (
      selected ??
      tvChannels.find((channel) => channel.live && channel.now) ??
      tvChannels.find((channel) => channel.live) ??
      tvChannels.find((channel) => channel.embedUrl && channel.live) ??
      tvChannels.find((channel) => channel.now || channel.next) ??
      tvChannels[0] ??
      null
    );
  }, [guide.data, selectedId]);

  const watchChannel = useCallback((channel: LiveChannel) => {
    setInspected(null);
    setSelectedId(channel.id);
  }, []);

  useEffect(() => {
    if (requestedChannelId) setSelectedId(requestedChannelId);
  }, [requestedChannelId]);

  const inspectedChannel = useMemo(() => {
    if (!inspected || !guide.data) return null;
    return guide.data.channels.find((channel) => channel.id === inspected.channelId) ?? null;
  }, [guide.data, inspected]);

  const openGuide = useCallback(() => {
    document.getElementById("live-guide")?.scrollIntoView({
      behavior: "smooth",
      block: "start",
    });
  }, []);

  if (!mounted) return <LiveTvSkeleton section={section} onSectionChange={setSection} />;

  if (section === "sports") {
    return (
      <main
        className="ww-page-enter min-h-screen text-white"
        style={{ backgroundColor: DEFAULT_CHROME_AMBIENT }}
      >
        <div className="mx-auto max-w-[1800px] px-4 pt-[112px] md:px-8 sm:pt-[124px] lg:px-10">
          <SectionSwitch value={section} onChange={setSection} />
          <p className="mt-3 text-[16px] leading-6 text-white/60 md:text-sm md:leading-normal">
            Our sports provider includes ads. For a better experience, use an ad blocker like
            AdGuard or uBlock Origin.
          </p>
        </div>
        <SportsMatches now={now} />
      </main>
    );
  }

  if (!guide.data && guide.isLoading)
    return <LiveTvSkeleton section={section} onSectionChange={setSection} />;

  if (!guide.data && guide.error) {
    return (
      <main
        className="min-h-screen px-4 pt-[120px] text-white"
        style={{ backgroundColor: DEFAULT_CHROME_AMBIENT }}
      >
        <div className="mx-auto max-w-[1800px]">
          <SectionSwitch value={section} onChange={setSection} />
          <LiveGuideError onRetry={() => void guide.refetch()} />
        </div>
      </main>
    );
  }

  if (!guide.data || !heroChannel) {
    return (
      <main
        className="min-h-screen px-4 pt-[120px] text-white"
        style={{ backgroundColor: DEFAULT_CHROME_AMBIENT }}
      >
        <div className="mx-auto max-w-[1800px]">
          <SectionSwitch value={section} onChange={setSection} />
          <LiveGuideError onRetry={() => void guide.refetch()} />
        </div>
      </main>
    );
  }

  return (
    <main
      className="ww-page-enter min-h-screen text-white"
      style={{ backgroundColor: DEFAULT_CHROME_AMBIENT }}
    >
      <LiveHero
        channel={heroChannel}
        now={now}
        onWatch={() => watchChannel(heroChannel)}
        onOpenGuide={openGuide}
        topControls={<SectionSwitch value={section} onChange={setSection} className="!pt-0" />}
      />

      <div className="mx-auto max-w-[1800px] px-4 pb-14 pt-0 md:px-8 md:pt-0 lg:px-10">
        <LiveSportsPreview now={now} onWatchSports={() => setSection("sports")} />
        <div className="md:hidden">
          <SectionSwitch value={section} onChange={setSection} />
        </div>
        <div className="relative mt-3 w-full md:hidden">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-white/55" />
          <input
            type="search"
            value={channelSearch}
            onChange={(event) => setChannelSearch(event.target.value)}
            placeholder="Search live channels"
            aria-label="Search live channels"
            className="!min-h-0 h-11 w-full rounded-full border border-white/10 bg-white/[0.05] pl-10 pr-4 text-sm text-white placeholder:text-white/50 focus:border-white/30 focus:outline-none"
          />
        </div>
        <div className="pt-3 md:pt-5">
          <div className="-mx-4 flex flex-nowrap gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] md:mx-0 md:px-0 [&::-webkit-scrollbar]:hidden">
            {GUIDE_FILTERS.map((item) => {
              const active = filter === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => setFilter(item.key)}
                  aria-pressed={active}
                  className={cn(
                    // Proportional sizing matching the content text perfectly
                    "inline-flex !min-h-0 !min-w-0 h-9 shrink-0 items-center justify-center whitespace-nowrap rounded-full px-4 text-sm font-semibold leading-none transition-colors",
                    active
                      ? "bg-white text-black font-bold"
                      : "bg-white/[0.07] text-white hover:bg-white/10 md:bg-transparent",
                  )}
                >
                  {item.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex flex-col">
          <div className="order-1 pt-5 md:order-3 md:pt-9">
            <ChannelDirectory
              channels={channels}
              filterKey={filter}
              onSelect={watchChannel}
              hideSearchOnMobile
            />
          </div>

          <div
            id="live-guide"
            className="order-2 hidden scroll-mt-[88px] pt-5 md:order-1 md:block md:pt-2"
          >
            <EpgGuide
              channels={guideChannels}
              now={now}
              selectedId={heroChannel.id}
              inspected={inspected}
              onWatch={watchChannel}
              onInspect={(channel, programme) =>
                setInspected({ channelId: channel.id, start: programme.start })
              }
            />
          </div>
        </div>
      </div>

      {inspectedChannel ? (
        <ChannelPanel
          channel={inspectedChannel}
          now={now}
          onClose={() => setInspected(null)}
          onWatch={watchChannel}
          onPlay={watchChannel}
        />
      ) : null}
    </main>
  );
}

function SectionSwitch({
  value,
  onChange,
  className,
}: {
  value: "live" | "sports";
  onChange: (value: "live" | "sports") => void;
  className?: string;
}) {
  return (
    <div className={cn("flex pt-4 md:pt-5", className)}>
      <div
        aria-label="Choose a section"
        className="inline-flex rounded-full bg-white/[0.07] p-0.5 md:p-1"
        role="group"
      >
        {(
          [
            ["live", "Live TV"],
            ["sports", "Sports"],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => onChange(key)}
            aria-pressed={value === key}
            className={cn(
              // `!min-h-0` beats any global "44px touch target" rule so the toggle can really be small.
              "inline-flex !min-h-0 !min-w-0 h-9 items-center justify-center rounded-full px-4 text-[15px] font-bold leading-none transition-colors md:h-auto md:px-5 md:py-2 md:text-sm",
              value === key ? "bg-white text-black" : "text-white hover:bg-white/10",
            )}
          >
            {label}
          </button>
        ))}
      </div>
    </div>
  );
}

function LiveTvSkeleton({
  section,
  onSectionChange,
}: {
  section: "live" | "sports";
  onSectionChange: (value: "live" | "sports") => void;
}) {
  return (
    <main
      className="relative min-h-screen text-white"
      style={{ backgroundColor: DEFAULT_CHROME_AMBIENT }}
    >
      <div className="absolute left-4 right-4 top-[76px] z-10 mx-auto max-w-[1800px] md:left-8 md:right-8 lg:left-10 lg:right-10">
        <SectionSwitch value={section} onChange={onSectionChange} className="!pt-0" />
      </div>
      <LiveHeroSkeleton />
      <div className="mx-auto max-w-[1800px] overflow-hidden px-4 pb-14 pt-2 md:px-8 lg:px-10">
        <div className="grid min-w-0 grid-cols-[124px_minmax(0,1fr)] gap-2 md:grid-cols-[176px_minmax(0,1fr)]">
          <div>
            <div className="mb-2 h-12 rounded-[7px] bg-[#17171a]" />
            {Array.from({ length: 7 }, (_, index) => (
              <div key={index} className="mb-1 h-[78px] rounded-[7px] bg-[#1a1a1d] p-3">
                <div className="h-full w-full animate-pulse rounded bg-[#252528]" />
              </div>
            ))}
          </div>
          <div className="min-w-0 overflow-hidden">
            <div className="mb-2 flex h-12 min-w-[1500px] items-center gap-16 rounded-[7px] bg-[#17171a] px-4">
              {Array.from({ length: 10 }, (_, index) => (
                <div key={index} className="h-3 w-12 animate-pulse rounded bg-[#252528]" />
              ))}
            </div>
            {Array.from({ length: 7 }, (_, row) => (
              <div key={row} className="mb-1 flex h-[78px] min-w-[1500px] items-center gap-1">
                {Array.from({ length: 5 }, (_, column) => (
                  <div
                    key={column}
                    className="h-[70px] animate-pulse rounded-[7px] bg-[#252528]"
                    style={{
                      width: `${[210, 320, 170, 260, 240][(column + row) % 5]}px`,
                    }}
                  />
                ))}
              </div>
            ))}
          </div>
        </div>
      </div>
    </main>
  );
}
