import { Link } from "@tanstack/react-router";
import { ArrowUpRight } from "lucide-react";

import { useQuery } from "@/lib/dataFetch";
import {
  channelLogo,
  fetchLiveGuide,
  LIVE_GUIDE_STALE_TIME_MS,
  type LiveChannel,
} from "@/lib/liveTv";
import { getLiveChannelCardStyle, normalizedChannelName } from "@/lib/liveChannelCardStyle";
import { HorizontalScrollFade } from "@/components/HorizontalScrollFade";
import { Reveal } from "@/components/Reveal";
import { HolidayRowTitle } from "@/components/HolidayRowTitle";

const CHANNEL_PRIORITY = [
  "espn",
  "nfl",
  "nbc news",
  "nba",
  "abc",
  "cbs",
  "nbc",
  "fox",
  "cnn",
  "hbo",
  "cartoon network",
  "disney",
  "nickelodeon",
];
const CHANNEL_LIMIT = 16;
const NF_FONT = '"League Spartan Variable", "Inter Variable", system-ui, sans-serif';
function getFeaturedChannels(channels: LiveChannel[]) {
  const available = channels.filter(
    (channel) =>
      channel.id !== "espn-backup" &&
      !/\bbackup\b/i.test(channel.name) &&
      !/sky[- ]sport(?:s)?[- ](?:italia|italy|calcio)/i.test(`${channel.id} ${channel.name}`),
  );
  const remaining = new Set(available);
  const featured: LiveChannel[] = [];

  for (const preferred of CHANNEL_PRIORITY) {
    const channel = available.find((item) => normalizedChannelName(item.name) === preferred);
    if (channel && remaining.delete(channel)) featured.push(channel);
  }

  for (const channel of available) {
    if (featured.length >= CHANNEL_LIMIT) break;
    if (remaining.delete(channel)) featured.push(channel);
  }

  return featured;
}

export function LiveChannelsRow({ variant = "categories" }: { variant?: "categories" | "home" }) {
  const isHome = variant === "home";
  const guide = useQuery({
    queryKey: ["live", "guide"],
    queryFn: fetchLiveGuide,
    staleTime: LIVE_GUIDE_STALE_TIME_MS,
    retry: 1,
  });

  const channels = guide.data ? getFeaturedChannels(guide.data.channels) : [];

  return (
    <section
      className={`group/live-channels relative ${isHome ? "mt-0" : "mt-8 md:mt-10"}`}
      aria-label={isHome ? "Live TV now playing" : "Live TV"}
    >
      <Reveal>
        <div className="mb-2 flex items-center gap-3 px-[4%]">
          <h2
            className="pf-row-title"
            style={{
              fontFamily: NF_FONT,
              fontWeight: 500,
              fontSize: "clamp(1.35rem, 2vw, 1.75rem)",
              color: "#ffffff",
              letterSpacing: "0.01em",
              lineHeight: 1.25,
              margin: 0,
            }}
          >
            <HolidayRowTitle>Live TV</HolidayRowTitle>
          </h2>
        </div>

        {guide.error && !guide.data ? (
          <div className="mx-[4%] flex items-center gap-3 rounded-lg bg-white/[0.04] px-4 py-3 text-sm text-white/75">
            <span>Couldn’t load live channels.</span>
            <button
              type="button"
              onClick={() => void guide.refetch()}
              className="font-semibold text-white underline underline-offset-2"
            >
              Try again
            </button>
          </div>
        ) : (
          <HorizontalScrollFade className="no-scrollbar flex gap-3 overflow-x-auto px-[4%] pb-2 scroll-smooth md:gap-5">
            {guide.isLoading && !guide.data
              ? Array.from({ length: 5 }, (_, index) => (
                  <div
                    key={`live-channel-skeleton-${index}`}
                    aria-hidden="true"
                    className={
                      isHome
                        ? "aspect-[2/3] w-[220px] shrink-0 animate-pulse rounded-[12px] bg-white/[0.08] sm:w-[250px] md:w-[280px]"
                        : "aspect-[1.65/1] w-[200px] shrink-0 animate-pulse rounded-[12px] bg-white/[0.08] sm:w-[260px] md:w-[310px]"
                    }
                  />
                ))
              : channels.map((channel, index) => {
                  const logo = channelLogo(channel);
                  const {
                    backgroundColor: cardColor,
                    color: textColor,
                    smallLogo,
                    whiteLogo,
                  } = getLiveChannelCardStyle(channel, index);
                  const logoBox = isHome
                    ? `absolute left-1/2 top-[15%] grid ${
                        smallLogo ? "h-[25%] w-[44%]" : "h-[32%] w-[58%]"
                      } -translate-x-1/2 place-items-center`
                    : `absolute left-1/2 top-[12%] grid ${
                        smallLogo ? "h-[29%] w-[42%]" : "h-[38%] w-[56%]"
                      } -translate-x-1/2 place-items-center`;
                  return (
                    <Link
                      key={channel.id}
                      to="/live"
                      search={{ channel: channel.id }}
                      aria-label={`Watch ${channel.name}`}
                      className={`group relative grid ${
                        isHome
                          ? "aspect-[2/3] w-[220px] sm:w-[250px] md:w-[280px]"
                          : "aspect-[1.65/1] w-[200px] sm:w-[260px] md:w-[310px]"
                      } shrink-0 place-items-center overflow-hidden rounded-[12px] transition-[filter,transform] hover:brightness-110 active:scale-[0.99]`}
                      style={{ backgroundColor: cardColor, color: textColor }}
                    >
                      {logo ? (
                        <span className={logoBox}>
                          <img
                            src={logo}
                            alt=""
                            loading="lazy"
                            decoding="async"
                            referrerPolicy="no-referrer"
                            className="h-full w-full object-contain"
                            style={whiteLogo ? { filter: "brightness(0) invert(1)" } : undefined}
                          />
                        </span>
                      ) : (
                        <span className="absolute inset-x-4 top-[12%] truncate text-center font-display text-2xl font-bold">
                          {channel.name}
                        </span>
                      )}
                      {isHome ? (
                        <span className="absolute inset-x-3 bottom-3 space-y-1 text-left sm:inset-x-4 sm:bottom-4">
                          <span className="block truncate text-xs font-bold opacity-75 sm:text-sm">
                            {channel.name}
                          </span>
                          <span className="block text-[10px] font-bold uppercase tracking-[0.12em] opacity-70">
                            Now playing
                          </span>
                          <span className="line-clamp-2 block min-h-[2.5em] text-sm font-semibold leading-snug sm:text-base">
                            {channel.now?.title ?? "Schedule unavailable"}
                          </span>
                        </span>
                      ) : (
                        <span className="absolute bottom-3 left-3 right-9 truncate text-left text-xs font-bold sm:text-sm">
                          {channel.name}
                        </span>
                      )}
                      <ArrowUpRight
                        aria-hidden="true"
                        className="absolute bottom-3 right-4"
                        size={16}
                        strokeWidth={2}
                      />
                    </Link>
                  );
                })}
          </HorizontalScrollFade>
        )}
      </Reveal>
    </section>
  );
}
