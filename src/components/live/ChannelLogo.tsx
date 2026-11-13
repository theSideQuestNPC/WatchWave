import { useState } from "react";

import { channelLogo, shortenChannelName, type LiveChannel } from "@/lib/liveTv";
import { cn } from "@/lib/utils";

/** Channel mark with a readable name fallback when no logo is available. */
export function ChannelLogo({
  channel,
  className,
  imageClassName,
  fallbackClassName,
  fallbackStyle,
  selected = false,
  enlargeSpecialCases = true,
}: {
  channel: LiveChannel;
  className?: string;
  imageClassName?: string;
  fallbackClassName?: string;
  fallbackStyle?: React.CSSProperties;
  selected?: boolean;
  enlargeSpecialCases?: boolean;
}) {
  const [failedId, setFailedId] = useState<string | null>(null);
  const src = channelLogo(channel);
  const isSkySportNumberedChannel = /^auto-sky-sport-[1-7]-nz$/i.test(channel.id);
  const isLargeLogoChannel =
    (/(^|-)sky(-|$)|^skysports/i.test(channel.id) &&
      !/sky-kids|sky-documentaries/i.test(channel.id)) ||
    (/^sky\b/i.test(channel.name) && !/^sky kids\b/i.test(channel.name)) ||
    channel.id === "auto-bbc-two" ||
    /^bbc two\b/i.test(channel.name) ||
    channel.id === "auto-espn2" ||
    /^espn\s*2\b/i.test(channel.name) ||
    /^(auto-)?nba-tv\b/i.test(channel.id) ||
    /\bNBA TV\b/i.test(channel.name) ||
    /^(auto-)?nfl-network\b/i.test(channel.id) ||
    /\bNFL Network\b/i.test(channel.name);

  if (src && failedId !== channel.id) {
    return (
      <img
        src={src}
        alt=""
        loading="lazy"
        decoding="async"
        referrerPolicy="no-referrer"
        draggable={false}
        onError={() => setFailedId(channel.id)}
        data-selected={selected}
        className={cn(
          "block max-h-full max-w-full object-contain transition-all duration-200",
          isSkySportNumberedChannel
            ? "scale-[1.2]"
            : enlargeSpecialCases && isLargeLogoChannel
              ? "scale-[1.75]"
              : undefined,
          imageClassName,
        )}
      />
    );
  }

  return (
    <span
      aria-hidden="true"
      style={fallbackStyle}
      className={cn(
        "max-w-full truncate whitespace-nowrap text-center font-display text-sm font-bold leading-none tracking-tight text-white",
        fallbackClassName,
        className,
      )}
    >
      {shortenChannelName(channel.name)}
    </span>
  );
}
