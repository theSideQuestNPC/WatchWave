import { useEffect, useMemo, useRef, useState } from "react";
import { Search, X } from "lucide-react";

import { ChannelLogo } from "@/components/live/ChannelLogo";
import { CATEGORY_ORDER, type LiveCategory, type LiveChannel } from "@/lib/liveTv";
import { getLiveChannelCardStyle } from "@/lib/liveChannelCardStyle";
import { cn } from "@/lib/utils";

const PAGE_SIZE = 60;

export function ChannelDirectory({
  channels,
  filterKey,
  onSelect,
  hideSearchOnMobile = false,
}: {
  channels: LiveChannel[];
  filterKey: string;
  onSelect: (channel: LiveChannel) => void;
  hideSearchOnMobile?: boolean;
}) {
  const [query, setQuery] = useState("");
  const [visible, setVisible] = useState(PAGE_SIZE);
  const loadMoreRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setVisible(PAGE_SIZE);
  }, [filterKey]);

  const results = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return channels;
    return channels.filter((channel) =>
      `${channel.name} ${channel.now?.title ?? ""} ${channel.category}`
        .toLowerCase()
        .includes(needle),
    );
  }, [channels, query]);

  useEffect(() => {
    const sentinel = loadMoreRef.current;
    if (!sentinel || visible >= results.length) return;

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setVisible((count) => Math.min(count + PAGE_SIZE, results.length));
        }
      },
      { rootMargin: "600px" },
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [results.length, visible]);

  const shown = results.slice(0, visible);
  const groupedChannels = useMemo(() => {
    const groups = new Map<string, LiveChannel[]>();
    for (const channel of shown) {
      const group = groups.get(channel.category) ?? [];
      group.push(channel);
      groups.set(channel.category, group);
    }

    return [...groups.entries()].sort(([a], [b]) => {
      const aIndex = CATEGORY_ORDER.indexOf(a as LiveCategory);
      const bIndex = CATEGORY_ORDER.indexOf(b as LiveCategory);
      if (aIndex === -1 && bIndex === -1) return a.localeCompare(b);
      if (aIndex === -1) return 1;
      if (bIndex === -1) return -1;
      return aIndex - bIndex;
    });
  }, [shown]);

  return (
    <section>
      <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
        <div className={cn("relative w-full sm:w-72", hideSearchOnMobile && "hidden md:block")}>
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-white" />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Find a channel"
            aria-label="Find a live channel"
            className="h-9 w-full rounded-md border border-white/15 bg-white/[0.04] pl-9 pr-9 text-sm text-white placeholder:text-white focus:border-white/35 focus:outline-none focus:ring-0"
          />
          {query ? (
            <button
              type="button"
              onClick={() => setQuery("")}
              aria-label="Clear channel search"
              className="absolute right-2 top-1/2 grid h-5 w-5 -translate-y-1/2 place-items-center rounded-full bg-white/10 text-white transition-colors hover:bg-white/20 hover:text-white"
            >
              <X className="h-3 w-3" />
            </button>
          ) : null}
        </div>
      </div>

      {results.length === 0 ? (
        <div className="rounded-lg border border-white/10 bg-white/[0.03] px-4 py-8 text-center text-sm text-white">
          No channels match “{query.trim()}”.
        </div>
      ) : (
        <>
          <div className="space-y-6">
            {groupedChannels.map(([category, categoryChannels]) => (
              <section key={category} aria-labelledby={`channel-category-${category}`}>
                <h2
                  id={`channel-category-${category}`}
                  className="mb-3 text-base font-semibold text-white"
                >
                  {category}
                </h2>
                <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 2xl:grid-cols-8">
                  {categoryChannels.map((channel, index) => {
                    const cardStyle = getLiveChannelCardStyle(channel, index);
                    return (
                      <li key={channel.id}>
                        <button
                          type="button"
                          onClick={() => onSelect(channel)}
                          title={`Show what's live on ${channel.name}`}
                          aria-label={`Show what's live on ${channel.name}`}
                          className="ww-card-enter group relative grid aspect-[2/3] w-full place-items-center overflow-hidden rounded-[12px] p-4 text-left transition-[filter,transform] hover:brightness-110 active:scale-[0.99]"
                          style={{
                            backgroundColor: cardStyle.backgroundColor,
                            color: cardStyle.color,
                          }}
                        >
                          <span
                            className={`absolute left-1/2 top-[12%] grid ${
                              cardStyle.smallLogo ? "h-[25%] w-[44%]" : "h-[32%] w-[58%]"
                            } -translate-x-1/2 place-items-center`}
                          >
                            <ChannelLogo
                              channel={channel}
                              fallbackClassName="text-center text-lg"
                              fallbackStyle={{ color: cardStyle.color }}
                              imageClassName={`h-full w-full object-contain ${
                                cardStyle.whiteLogo ? "brightness-0 invert" : ""
                              }`}
                              enlargeSpecialCases={false}
                            />
                          </span>
                          <span className="absolute inset-x-3 bottom-3 space-y-1 text-left sm:inset-x-4 sm:bottom-4">
                            <span className="block truncate text-xs font-bold opacity-75 sm:text-sm">
                              {channel.name}
                            </span>
                            <span className="block text-[10px] font-bold uppercase tracking-[0.12em] opacity-70">
                              Now Playing
                            </span>
                            <span className="line-clamp-2 block min-h-[2.5em] text-sm font-semibold leading-snug sm:text-base">
                              {channel.now?.title ??
                                (channel.live ? "Live now" : "Schedule unavailable")}
                            </span>
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </section>
            ))}
          </div>

          {visible < results.length ? (
            <div ref={loadMoreRef} aria-hidden="true" className="h-px" />
          ) : null}
        </>
      )}
    </section>
  );
}
