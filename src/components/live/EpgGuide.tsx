import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";

import { ChannelLogo } from "@/components/live/ChannelLogo";
import {
  channelProgrammes,
  formatClock,
  formatTimeRange,
  minutesLeft,
  programmeState,
  shortenProgrammeTitle,
  type EpgProgramme,
  type LiveChannel,
} from "@/lib/liveTv";
import { cn } from "@/lib/utils";

const MINUTE = 60_000;
const PX_PER_MINUTE = 5.6;
const ALIGN = 30 * MINUTE;
const NOW_LABEL_GUTTER = 40;

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

export function EpgGuide({
  channels,
  now,
  selectedId,
  inspected,
  onWatch,
  onInspect,
  liveProgrammeAction = "watch",
  followCurrentTime = true,
}: {
  channels: LiveChannel[];
  now: number;
  selectedId?: string;
  inspected?: { channelId: string; start: string } | null;
  onWatch: (channel: LiveChannel) => void;
  onInspect: (channel: LiveChannel, programme: EpgProgramme) => void;
  liveProgrammeAction?: "watch" | "inspect";
  followCurrentTime?: boolean;
}) {
  const scrollerRef = useRef<HTMLDivElement>(null);
  const shellRef = useRef<HTMLDivElement>(null);
  const scrolledDayRef = useRef<number | null>(null);
  const positionedDayRef = useRef<number | null>(null);
  const initialScrollLeftRef = useRef<number | null>(null);
  const allowScrollBackRef = useRef(false);
  // While true, the timeline stays pinned to "now" as the clock moves.
  // It turns false when the user scrolls away, and true again when they
  // scroll back to "now" (or when a new day starts).
  const followNowRef = useRef(true);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);
  const [hasPagedRight, setHasPagedRight] = useState(false);
  const [timelineScrollLeft, setTimelineScrollLeft] = useState(0);
  const [timelineViewportWidth, setTimelineViewportWidth] = useState(0);
  const [arrowPosition, setArrowPosition] = useState<{
    top: number;
    left: number;
    right: number;
    visible: boolean;
  } | null>(null);
  const dayStart = new Date(now);
  dayStart.setHours(0, 0, 0, 0);
  const dayEnd = new Date(dayStart);
  dayEnd.setDate(dayEnd.getDate() + 1);
  const windowRange = { start: dayStart.getTime(), end: dayEnd.getTime() };

  const dayTimelineWidth = ((windowRange.end - windowRange.start) / MINUTE) * PX_PER_MINUTE;
  const timelineWidth = dayTimelineWidth + timelineViewportWidth * 0.75;
  const offsetFor = (value: number) =>
    clamp(((value - windowRange.start) / MINUTE) * PX_PER_MINUTE, 0, dayTimelineWidth);
  const nowOffset = offsetFor(now);

  const tickWidth = (ALIGN / MINUTE) * PX_PER_MINUTE;
  const nowScrollLeft = Math.max(
    0,
    Math.floor(nowOffset / tickWidth) * tickWidth - NOW_LABEL_GUTTER,
  );

  useEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller) return;

    const updateViewportWidth = () => setTimelineViewportWidth(scroller.clientWidth);
    updateViewportWidth();
    const observer = new ResizeObserver(updateViewportWidth);
    observer.observe(scroller);
    return () => observer.disconnect();
  }, [channels.length]);

  const ticks: number[] = [];
  for (let tick = windowRange.start; tick <= windowRange.end; tick += ALIGN) {
    ticks.push(tick);
  }

  const updateScrollButtons = useCallback(() => {
    const scroller = scrollerRef.current;
    if (!scroller) return;
    setTimelineScrollLeft(scroller.scrollLeft);
    setCanScrollLeft(scroller.scrollLeft > 1);
    setCanScrollRight(scroller.scrollLeft + scroller.clientWidth < scroller.scrollWidth - 1);
  }, []);

  const updateArrowPosition = useCallback(() => {
    const shell = shellRef.current;
    const scroller = scrollerRef.current;
    if (!shell || !scroller) return;

    const shellRect = shell.getBoundingClientRect();
    const timelineRect = scroller.getBoundingClientRect();
    const viewportCenter = window.innerHeight / 2;
    const visibleTop = Math.max(0, shellRect.top);
    const visibleBottom = Math.min(window.innerHeight, shellRect.bottom);
    const visible = visibleBottom > visibleTop;
    const visibleHeight = visibleBottom - visibleTop;
    const top =
      visibleHeight <= 48
        ? (visibleTop + visibleBottom) / 2
        : clamp(viewportCenter, visibleTop + 24, visibleBottom - 24);

    setArrowPosition({
      top,
      left: timelineRect.left + 8,
      right: window.innerWidth - timelineRect.right + 8,
      visible,
    });
  }, []);

  // Keep the centred "now" label inside the scroller when it lands on a tick.
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      const scroller = scrollerRef.current;
      if (!scroller) return;

      if (scrolledDayRef.current !== windowRange.start) {
        scrolledDayRef.current = windowRange.start;
        followNowRef.current = true;
        positionedDayRef.current = null;
        initialScrollLeftRef.current = null;
        allowScrollBackRef.current = false;
        setHasPagedRight(false);
      }

      if (followCurrentTime && followNowRef.current) {
        scroller.scrollLeft = nowScrollLeft;
        if (initialScrollLeftRef.current === null) {
          initialScrollLeftRef.current = nowScrollLeft;
        }
        updateScrollButtons();
      } else if (
        !followCurrentTime &&
        timelineViewportWidth > 0 &&
        positionedDayRef.current !== windowRange.start
      ) {
        scroller.scrollLeft = nowScrollLeft;
        initialScrollLeftRef.current = nowScrollLeft;
        positionedDayRef.current = windowRange.start;
        updateScrollButtons();
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [
    nowScrollLeft,
    windowRange.start,
    channels.length,
    followCurrentTime,
    timelineViewportWidth,
    updateScrollButtons,
  ]);

  useEffect(() => {
    updateArrowPosition();
    window.addEventListener("scroll", updateArrowPosition, { passive: true });
    window.addEventListener("resize", updateArrowPosition);
    return () => {
      window.removeEventListener("scroll", updateArrowPosition);
      window.removeEventListener("resize", updateArrowPosition);
    };
  }, [updateArrowPosition, channels.length]);

  const handleScroll = () => {
    const scroller = scrollerRef.current;
    if (scroller) {
      if (followCurrentTime) {
        followNowRef.current = Math.abs(scroller.scrollLeft - nowScrollLeft) < 4;
      }
      const start = initialScrollLeftRef.current;
      if (allowScrollBackRef.current && start !== null && scroller.scrollLeft <= start + 1) {
        allowScrollBackRef.current = false;
        setHasPagedRight(false);
      }
    }
    updateScrollButtons();
  };

  const pageTimeline = (direction: -1 | 1) => {
    const scroller = scrollerRef.current;
    if (!scroller) return;
    followNowRef.current = false;
    if (direction > 0) {
      allowScrollBackRef.current = true;
      setHasPagedRight(true);
    }
    scroller.scrollBy({
      left: direction * Math.max(1, scroller.clientWidth - 48),
      behavior: "smooth",
    });
  };

  return (
    <div>
      {channels.length === 0 ? (
        <div className="px-6 py-14 text-center">
          <p className="text-base font-medium text-white">No guide listings for this category</p>
          <p className="mt-1 text-sm text-white">
            The feed only publishes schedules for channels it has data for. Browse every live
            channel below.
          </p>
        </div>
      ) : (
        <div
          ref={shellRef}
          className="epg-shell relative grid w-full min-w-0 grid-cols-[var(--channel-col)_minmax(0,1fr)] gap-2 overflow-x-clip"
        >
          {arrowPosition?.visible ? (
            <div
              className="pointer-events-none fixed z-50 hidden md:block"
              style={{ top: arrowPosition.top }}
            >
              {hasPagedRight && canScrollLeft ? (
                <button
                  type="button"
                  onClick={() => pageTimeline(-1)}
                  aria-label="Show earlier programme times"
                  className="pointer-events-auto fixed grid h-8 w-8 -translate-y-1/2 place-items-center rounded-full border border-black/10 bg-white text-black shadow-md transition-colors hover:bg-gray-200"
                  style={{ top: arrowPosition.top, left: arrowPosition.left }}
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                </button>
              ) : null}
              <button
                type="button"
                onClick={() => pageTimeline(1)}
                disabled={!canScrollRight}
                aria-label="Show later programme times"
                className="pointer-events-auto fixed grid h-8 w-8 -translate-y-1/2 place-items-center rounded-full border border-black/10 bg-white text-black shadow-md transition-colors hover:bg-gray-200 disabled:cursor-not-allowed disabled:opacity-35"
                style={{ top: arrowPosition.top, right: arrowPosition.right }}
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          ) : null}
          <div className="w-full min-w-0">
            <div className="mb-2 h-12" aria-hidden="true" />
            {channels.map((channel) => {
              const selected = channel.id === selectedId;
              return (
                <div key={channel.id} className="mb-1 h-[78px]">
                  <button
                    type="button"
                    onClick={() => onWatch(channel)}
                    title={`Watch ${channel.name} live`}
                    aria-label={`Watch ${channel.name} live`}
                    className="group flex h-full w-full items-center justify-center rounded-[7px] bg-[#2b2b2f] px-3 transition-colors hover:bg-[#3a3a40]"
                    data-selected={selected}
                  >
                    <span className="flex h-16 w-full items-center justify-center">
                      <ChannelLogo
                        channel={channel}
                        selected={selected}
                        fallbackClassName="text-sm"
                        imageClassName="max-h-16"
                        enlargeSpecialCases={false}
                      />
                    </span>
                  </button>
                </div>
              );
            })}
          </div>

          <div ref={scrollerRef} className="epg-scroll min-w-0" onScroll={handleScroll}>
            <div className="relative" style={{ width: timelineWidth }}>
              <div
                className="relative mb-2 h-12 rounded-[7px] bg-[#54272b]"
                style={{ width: timelineWidth }}
              >
                {ticks.map((tick) => {
                  const offset = offsetFor(tick);
                  // The red "now" pill already marks this slot; drop the tick
                  // label underneath it so the two never overlap.
                  const coveredByNow = Math.abs(tick - now) < 10 * MINUTE;
                  return (
                    <div key={tick} className="absolute inset-y-0" style={{ left: offset }}>
                      {coveredByNow ? null : (
                        <span className="whitespace-nowrap pl-2 text-[14px] font-semibold leading-[48px] text-white">
                          {formatClock(tick)}
                        </span>
                      )}
                    </div>
                  );
                })}
                <div
                  className="absolute top-0 z-20 h-0 -translate-x-1/2 translate-y-[14px]"
                  style={{ left: nowOffset }}
                >
                  <span className="whitespace-nowrap rounded-full bg-[#ff4d57] px-2 py-1 text-[14px] font-extrabold leading-none tracking-wide text-white shadow-[0_2px_10px_rgba(0,0,0,0.45)]">
                    {formatClock(now)}
                  </span>
                </div>
              </div>

              {channels.map((channel) => {
                const programmes = channelProgrammes(channel).filter((programme) => {
                  const start = Date.parse(programme.start);
                  const stop = Date.parse(programme.stop);
                  return (
                    Number.isFinite(start) &&
                    Number.isFinite(stop) &&
                    stop > windowRange.start &&
                    start < windowRange.end
                  );
                });
                return (
                  <div key={channel.id} className="relative mb-1 h-[78px]">
                    {programmes.map((programme) => (
                      <ProgrammeBox
                        key={`${channel.id}-${programme.start}`}
                        channel={channel}
                        programme={programme}
                        now={now}
                        nowOffset={nowOffset}
                        left={offsetFor(Date.parse(programme.start))}
                        right={offsetFor(Date.parse(programme.stop))}
                        scrollLeft={timelineScrollLeft}
                        viewportWidth={timelineViewportWidth}
                        onWatch={() => onWatch(channel)}
                        onInspect={() => onInspect(channel, programme)}
                        liveProgrammeAction={liveProgrammeAction}
                        active={
                          inspected?.channelId === channel.id &&
                          inspected?.start === programme.start
                        }
                      />
                    ))}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function ProgrammeBox({
  channel,
  programme,
  now,
  nowOffset,
  left,
  right,
  scrollLeft,
  viewportWidth,
  onWatch,
  onInspect,
  liveProgrammeAction,
  active,
}: {
  channel: LiveChannel;
  programme: EpgProgramme;
  now: number;
  nowOffset: number;
  left: number;
  right: number;
  scrollLeft: number;
  viewportWidth: number;
  onWatch: () => void;
  onInspect: () => void;
  liveProgrammeAction: "watch" | "inspect";
  active: boolean;
}) {
  const GAP = 2;
  const width = Math.max(right - left - GAP, 4);
  const buttonLeft = left === 0 ? 0 : left + GAP / 2;
  const visibleStart = Math.max(buttonLeft, scrollLeft);
  const visibleEnd = Math.min(buttonLeft + width, scrollLeft + viewportWidth);
  const labelLeft = Math.max(0, visibleStart - buttonLeft) + 10;
  const labelWidth =
    viewportWidth > 0 ? Math.max(0, visibleEnd - visibleStart - 20) : Math.max(0, width - 20);
  const state = programmeState(programme, now);
  const remaining = state === "live" ? minutesLeft(programme, now) : 0;
  const elapsedWidth = state === "live" ? clamp(nowOffset - buttonLeft, 0, width) : 0;
  const wide = width > 150;

  return (
    <button
      type="button"
      onClick={state === "live" && liveProgrammeAction === "watch" ? onWatch : onInspect}
      title={`${programme.title}\n${formatTimeRange(programme)}${
        programme.desc ? `\n\n${programme.desc}` : ""
      }`}
      className={cn(
        "group absolute bottom-[2px] top-[2px] flex items-center justify-center overflow-hidden rounded-[7px] text-left",
        "transition-colors duration-150",
        state === "past" ? "bg-[#4a4a4f] hover:bg-[#55555a]" : "bg-[#2b2b2f] hover:bg-[#343439]",
        active && "ring-1 ring-inset ring-white/40",
      )}
      style={{ left: buttonLeft, width }}
      aria-label={`${channel.name}: ${programme.title}, ${formatTimeRange(programme)}`}
    >
      {state === "live" ? (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 left-0 z-0 rounded-l-[7px] bg-[#4a4a4f]"
          style={{ width: elapsedWidth }}
        />
      ) : null}
      <span className="absolute top-2 z-[1] block" style={{ left: labelLeft, width: labelWidth }}>
        <span className="block truncate text-[14px] font-semibold leading-tight text-white md:text-[15px]">
          {shortenProgrammeTitle(programme.title)}
        </span>
        {wide && labelWidth > 72 ? (
          <span className="mt-1 block truncate text-xs font-medium text-white">
            {formatTimeRange(programme)}
            {state === "live" && remaining > 0 ? ` · ${remaining}m left` : ""}
          </span>
        ) : null}
      </span>
    </button>
  );
}
