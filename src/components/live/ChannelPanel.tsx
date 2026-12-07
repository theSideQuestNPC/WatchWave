import { useEffect, useRef } from "react";
import { Clock3, Globe2, MonitorPlay, Radio, Signal, X } from "lucide-react";

import { ChannelLogo } from "@/components/live/ChannelLogo";
import {
  countryMark,
  durationLabel,
  durationMinutes,
  formatClock,
  formatTimeRange,
  minutesLeft,
  programmeProgress,
  shortenChannelName,
  type EpgProgramme,
  type LiveChannel,
} from "@/lib/liveTv";
import { cn } from "@/lib/utils";

function Chip({ children }: { children: React.ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-white/[0.07] px-2 py-0.5 text-[10px] font-bold uppercase tracking-[0.12em] text-white">
      {children}
    </span>
  );
}

function progressWidth(programme: EpgProgramme, now: number) {
  return `${Math.max(1, Math.round(programmeProgress(programme, now) * 100))}%`;
}

/**
 * Slide-in details for one live channel: identity, broadcast type, the
 * programme that is on now with its remaining time, and what follows.
 */
export function ChannelPanel({
  channel,
  now,
  onClose,
  onWatch,
  onPlay,
}: {
  channel: LiveChannel;
  now: number;
  onClose: () => void;
  onWatch: (channel: LiveChannel) => void;
  onPlay: (channel: LiveChannel) => void;
}) {
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  useEffect(() => {
    closeRef.current?.focus({ preventScroll: true });
  }, [channel.id]);

  const liveProgramme = channel.now ?? null;
  const nextProgramme = channel.next ?? null;
  const live = liveProgramme && now < Date.parse(liveProgramme.stop);
  const remaining = liveProgramme ? minutesLeft(liveProgramme, now) : 0;
  const total = liveProgramme ? durationMinutes(liveProgramme) : 0;
  const country = countryMark(channel);
  const typeLabel = channel.sport?.trim() || channel.category;

  return (
    <div className="fixed inset-0 z-[150]">
      <button
        type="button"
        aria-label="Close channel details"
        onClick={onClose}
        className="channel-panel-backdrop absolute inset-0 h-full w-full cursor-default bg-black/65 backdrop-blur-[2px]"
      />

      <aside
        role="dialog"
        aria-modal="true"
        aria-labelledby="channel-panel-title"
        className="channel-panel absolute right-0 top-0 flex h-full pt-[var(--safe-top,0px)] w-full max-w-[430px] flex-col overflow-y-auto border-l border-white/10 bg-[#0e0e0e] text-white shadow-[-24px_0_70px_rgba(0,0,0,0.75)]"
      >
        <div className="relative overflow-hidden border-b border-white/10 px-5 pb-5 pt-5">
          <span
            aria-hidden="true"
            className="pointer-events-none absolute -right-16 -top-20 h-56 w-56 rounded-full bg-[#e50914]/20 blur-3xl"
          />
          <div className="relative flex items-start justify-between gap-3">
            <div className="flex min-w-0 items-center gap-3.5">
              <span className="grid h-[66px] w-[66px] shrink-0 place-items-center rounded-2xl bg-white/[0.07] p-2 shadow-[inset_0_1px_0_rgba(255,255,255,0.09),inset_0_-7px_16px_rgba(0,0,0,0.65)]">
                <ChannelLogo
                  channel={channel}
                  imageClassName="max-h-12"
                  fallbackClassName="text-sm"
                />
              </span>
              <div className="min-w-0">
                <h2
                  id="channel-panel-title"
                  className="truncate font-display text-xl font-semibold leading-tight tracking-tight"
                >
                  {shortenChannelName(channel.name)}
                </h2>
                <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                  <Chip>
                    <MonitorPlay className="h-3 w-3" />
                    {channel.category}
                  </Chip>
                  {typeLabel && typeLabel !== channel.category ? <Chip>{typeLabel}</Chip> : null}
                  {country ? (
                    <Chip>
                      <Globe2 className="h-3 w-3" />
                      {country}
                    </Chip>
                  ) : null}
                  {channel.quality ? (
                    <Chip>
                      <Signal className="h-3 w-3" />
                      {channel.quality}
                    </Chip>
                  ) : null}
                </div>
              </div>
            </div>

            <button
              ref={closeRef}
              type="button"
              onClick={onClose}
              aria-label="Close channel details"
              className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-white/[0.07] text-white transition-colors hover:bg-white/15 hover:text-white"
            >
              <X className="h-[18px] w-[18px]" />
            </button>
          </div>
        </div>

        <div className="flex-1 space-y-5 px-5 py-5">
          <section aria-labelledby="channel-panel-now">
            <div className="mb-2 flex items-center justify-between">
              <h3
                id="channel-panel-now"
                className="text-[10px] font-bold uppercase tracking-[0.18em] text-white"
              >
                On now
              </h3>
              {live ? (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-[#e50914] px-2 py-0.5 text-[10px] font-bold uppercase tracking-[0.12em] text-white">
                  <Radio className="h-3 w-3" />
                  Live
                </span>
              ) : null}
            </div>

            {liveProgramme ? (
              <div className="rounded-xl bg-white/[0.04] p-4 shadow-[inset_0_1px_0_rgba(255,255,255,0.06),inset_0_-4px_12px_rgba(0,0,0,0.45)]">
                <p className="text-[17px] font-semibold leading-snug text-white">
                  {liveProgramme.title}
                </p>
                <p className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-white">
                  <span className="inline-flex items-center gap-1">
                    <Clock3 className="h-3.5 w-3.5" />
                    {formatTimeRange(liveProgramme)}
                  </span>
                  {live ? (
                    <>
                      <span className="text-white">•</span>
                      <span className="font-semibold text-[#ff6b73]">
                        {remaining <= 0 ? "Ending now" : `${remaining} min left`}
                      </span>
                      {total > 0 ? (
                        <>
                          <span className="text-white">•</span>
                          <span>{durationLabel(total)} total</span>
                        </>
                      ) : null}
                    </>
                  ) : (
                    <span>Finished</span>
                  )}
                </p>

                {live ? (
                  <div
                    className="mt-3 h-1.5 overflow-hidden rounded-full bg-white/10"
                    role="progressbar"
                    aria-label={`${liveProgramme.title} progress`}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={Math.round(programmeProgress(liveProgramme, now) * 100)}
                  >
                    <span
                      className="block h-full rounded-full bg-[#e50914]"
                      style={{ width: progressWidth(liveProgramme, now) }}
                    />
                  </div>
                ) : null}

                {liveProgramme.desc ? (
                  <p className="mt-3 text-[12.5px] leading-relaxed text-white">
                    {liveProgramme.desc}
                  </p>
                ) : (
                  <p className="mt-3 text-[12.5px] leading-relaxed text-white">
                    No description published for this programme.
                  </p>
                )}
              </div>
            ) : (
              <div className="rounded-xl bg-white/[0.04] p-4 text-[13px] text-white50">
                No programme details are published for this channel right now. It is still
                streaming.
              </div>
            )}
          </section>

          {nextProgramme ? (
            <section aria-labelledby="channel-panel-next">
              <h3
                id="channel-panel-next"
                className="mb-2 text-[10px] font-bold uppercase tracking-[0.18em] text-white40"
              >
                Up next
              </h3>
              <div className="flex gap-3 rounded-xl bg-white/[0.03] p-3.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.05),inset_0_-3px_10px_rgba(0,0,0,0.35)]">
                <span className="w-11 shrink-0 text-[13px] font-bold text-white">
                  {formatClock(nextProgramme.start)}
                </span>
                <div className="min-w-0">
                  <p className="text-[13.5px] font-semibold leading-snug text-white">
                    {nextProgramme.title}
                  </p>
                  <p className="mt-0.5 text-[11.5px] text-white">
                    {formatTimeRange(nextProgramme)} ·{" "}
                    {durationLabel(durationMinutes(nextProgramme))}
                  </p>
                  {nextProgramme.desc ? (
                    <p className="mt-1.5 line-clamp-3 text-[12px] leading-relaxed text-white45">
                      {nextProgramme.desc}
                    </p>
                  ) : null}
                </div>
              </div>
            </section>
          ) : null}

          <section aria-labelledby="channel-panel-info">
            <h3
              id="channel-panel-info"
              className="mb-2 text-[10px] font-bold uppercase tracking-[0.18em] text-white40"
            >
              Channel info
            </h3>
            <dl className="overflow-hidden rounded-xl bg-white/[0.03] text-[12.5px]">
              {[
                ["Type", channel.category],
                ["Country", channel.country || country || channel.region || "—"],
                ["Region", channel.region || "—"],
                ["Quality", channel.quality || "—"],
                ["Status", channel.live === false ? "Offline" : "Live"],
              ].map(([label, value], index) => (
                <div
                  key={label}
                  className={cn(
                    "flex items-center justify-between gap-3 px-3.5 py-2.5",
                    index > 0 && "border-t border-white/[0.06]",
                  )}
                >
                  <dt className="text-white40">{label}</dt>
                  <dd className="truncate text-right font-medium text-white80">{value}</dd>
                </div>
              ))}
            </dl>
          </section>
        </div>

        <div className="sticky bottom-0 border-t border-white/10 bg-[#0e0e0e]/95 px-5 py-4 backdrop-blur">
          <button
            type="button"
            onClick={() => onPlay(channel)}
            className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-[#e50914] text-[13px] font-bold uppercase tracking-wider text-white transition-colors hover:bg-[#f6121d]"
          >
            <Radio className="h-4 w-4" />
            Watch {shortenChannelName(channel.name)} live
          </button>
        </div>
      </aside>
    </div>
  );
}
