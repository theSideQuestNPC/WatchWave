import { useEffect, useMemo, useState } from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { CalendarClock, Minus, Plus, X } from "lucide-react";
import { api, type MediaItem } from "@/lib/api";
import { useQuery } from "@/lib/dataFetch";
import { calculateFinishPlan, getPaceLimits } from "@/lib/finishPlanner";
import { latestProgressForTitle } from "@/lib/progress";
import { storage } from "@/lib/storage";
import { getTitleState } from "@/lib/titleState";
import { setItemSafe } from "@/lib/safeStorage";
import { SettingsToggle } from "@/components/SettingsToggle";
import { notify } from "@/lib/notify";

const PREFS_KEY = "finishPlanner:prefs";

type FinishPlannerInfo = {
  totalEpisodes: number;
  episodesLeft: number;
  averageMinutes: number;
  runtime?: number;
  airedEpisodes: number;
  totalAvailableEpisodes: number;
  estimated: boolean;
  currentlyAiring: boolean;
  alreadyFinished: boolean;
  nextAirDate?: Date;
};

function getInitialPrefs() {
  if (typeof window === "undefined") return { perDay: 1, skipWeekends: false };
  try {
    const saved = JSON.parse(window.localStorage.getItem(PREFS_KEY) ?? "{}") as {
      perDay?: number;
      skipWeekends?: boolean;
    };
    return {
      perDay: Number.isFinite(saved.perDay) && (saved.perDay ?? 0) > 0 ? saved.perDay! : 1,
      skipWeekends: saved.skipWeekends === true,
    };
  } catch {
    return { perDay: 1, skipWeekends: false };
  }
}

async function loadPlanInfo(item: MediaItem): Promise<FinishPlannerInfo> {
  if (item.type === "movie") {
    const data = await api.detail("movie", item.id);
    const runtime = Number(data?.runtime) || 0;
    return {
      totalEpisodes: 0,
      episodesLeft: 0,
      averageMinutes: 0,
      runtime,
      airedEpisodes: 0,
      totalAvailableEpisodes: 0,
      estimated: false,
      currentlyAiring: false,
      alreadyFinished: false,
    };
  }

  if (item.type === "anime") {
    const data = await api.animeDetail(item.id);
    if (!data) throw new Error("Couldn't load anime episode info.");
    const nextAiringEpisode = "nextAiringEpisode" in data ? data.nextAiringEpisode : undefined;
    const nextAiringAt = nextAiringEpisode?.airingAt;
    const nextAiringNumber = Number(nextAiringEpisode?.episode) || 0;
    const totalEpisodes = Math.max(Number(data?.episodes) || 0, nextAiringNumber);
    if (totalEpisodes === 0) throw new Error("Episode count is unavailable.");
    const airedEpisodes = Math.min(
      totalEpisodes,
      nextAiringNumber ? nextAiringNumber - 1 : totalEpisodes,
    );
    const avg = Number(data?.duration) || 24;
    const completed = new Set(storage.getCompletedEpisodes("anime", item.id, 0));
    const progress = latestProgressForTitle("anime", item.id);
    let episodesLeft = 0;
    if (getTitleState("anime", item.id)?.watchStatus !== "watched") {
      for (let episode = 1; episode <= airedEpisodes; episode += 1) {
        if (completed.has(episode)) continue;
        if (progress && episode < progress.episode) continue;
        episodesLeft += 1;
      }
    }
    return {
      totalEpisodes,
      episodesLeft,
      averageMinutes: avg,
      airedEpisodes,
      totalAvailableEpisodes: totalEpisodes,
      estimated: !Number(data?.duration),
      currentlyAiring: Boolean(nextAiringAt),
      alreadyFinished: getTitleState("anime", item.id)?.watchStatus === "watched",
      nextAirDate: nextAiringAt ? new Date(Number(nextAiringAt) * 1000) : undefined,
    };
  }

  const data = await api.detail("tv", item.id);
  const seasons = (data?.seasons ?? []).filter(
    (season: { season_number?: number; episode_count?: number }) =>
      Number(season.season_number) > 0 && Number(season.episode_count) > 0,
  );
  const progress = latestProgressForTitle("tv", item.id);
  const titleWatched = getTitleState("tv", item.id)?.watchStatus === "watched";
  const episodes = (
    await Promise.all(
      seasons.map((season: { season_number: number }) =>
        api.tvSeason(item.id, season.season_number),
      ),
    )
  ).flatMap(
    (season: {
      season_number?: number;
      episodes?: { episode_number?: number; runtime?: number; air_date?: string }[];
    }) =>
      (season.episodes ?? []).map((episode) => ({
        ...episode,
        season_number: season.season_number,
      })),
  );
  const runtimes = episodes
    .map((episode) => Number(episode.runtime))
    .filter((runtime) => runtime > 0);
  const fallbackRuntime = Number(data?.episode_run_time?.[0]) || 42;
  const sortedRuntimes = runtimes.sort((a, b) => a - b);
  const middleRuntime = Math.floor(sortedRuntimes.length / 2);
  const medianRuntime =
    sortedRuntimes.length % 2 === 0 && sortedRuntimes.length > 0
      ? (sortedRuntimes[middleRuntime - 1] + sortedRuntimes[middleRuntime]) / 2
      : sortedRuntimes[middleRuntime];
  const averageMinutes = medianRuntime || fallbackRuntime;
  const totalEpisodes = episodes.length || Math.max(0, Number(data?.number_of_episodes) || 0);
  if (totalEpisodes === 0) throw new Error("Episode count is unavailable.");
  const currentlyAiring = data?.status === "Returning Series";
  let airedEpisodes = 0;
  let episodesLeft = 0;
  for (const episode of episodes) {
    const season = Number(episode.season_number) || 1;
    const number = Number(episode.episode_number) || 0;
    if (!number) continue;
    const aired = episode.air_date
      ? new Date(episode.air_date).getTime() <= Date.now()
      : !currentlyAiring;
    if (!aired) continue;
    airedEpisodes += 1;
    if (titleWatched || storage.isCompleted("tv", item.id, season, number)) continue;
    if (
      progress &&
      (season < progress.season || (season === progress.season && number < progress.episode))
    ) {
      continue;
    }
    episodesLeft += 1;
  }
  if (episodes.length === 0 && totalEpisodes > 0) {
    let completedCount = 0;
    for (const season of seasons) {
      const seasonNumber = Number(season.season_number);
      const count = Number(season.episode_count) || 0;
      for (let episode = 1; episode <= count; episode += 1) {
        if (storage.isCompleted("tv", item.id, seasonNumber, episode)) completedCount += 1;
      }
    }
    if (seasons.length === 0) {
      completedCount = storage.getCompletedEpisodes("tv", item.id).length;
    }
    let consumedBeforeProgress = 0;
    if (progress) {
      for (const season of seasons) {
        const seasonNumber = Number(season.season_number);
        const count = Number(season.episode_count) || 0;
        const before =
          seasonNumber < progress.season
            ? count
            : seasonNumber === progress.season
              ? Math.min(count, progress.episode - 1)
              : 0;
        for (let episode = 1; episode <= before; episode += 1) {
          if (!storage.isCompleted("tv", item.id, seasonNumber, episode)) {
            consumedBeforeProgress += 1;
          }
        }
      }
    }
    episodesLeft = titleWatched
      ? 0
      : Math.max(0, totalEpisodes - completedCount - consumedBeforeProgress);
    airedEpisodes = totalEpisodes;
  }
  return {
    totalEpisodes,
    episodesLeft,
    averageMinutes,
    airedEpisodes,
    totalAvailableEpisodes: totalEpisodes,
    estimated: runtimes.length === 0 && !Number(data?.episode_run_time?.[0]),
    currentlyAiring,
    alreadyFinished: titleWatched,
    nextAirDate: data?.next_episode_to_air?.air_date
      ? new Date(`${data.next_episode_to_air.air_date}T00:00:00`)
      : undefined,
  };
}

function toLocalDateInput(date: Date): string {
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 10);
}

function formatDuration(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const mins = Math.round(minutes % 60);
  return hours ? `${hours}h${mins ? ` ${mins}m` : ""}` : `${mins}m`;
}

function formatDate(date: Date): string {
  const sameYear = date.getFullYear() === new Date().getFullYear();
  return new Intl.DateTimeFormat(undefined, {
    ...(sameYear ? { weekday: "short" } : {}),
    month: "short",
    day: "numeric",
    ...(sameYear ? {} : { year: "numeric" }),
  }).format(date);
}

function downloadCalendar(item: MediaItem, start: Date, finish: Date): void {
  const dateString = (date: Date) =>
    `${date.getFullYear()}${String(date.getMonth() + 1).padStart(2, "0")}${String(date.getDate()).padStart(2, "0")}`;
  const title = item.title.replace(/[\\,;]/g, " ");
  const content = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//WatchWave//Finish Planner//EN",
    "BEGIN:VEVENT",
    `DTSTART;VALUE=DATE:${dateString(start)}`,
    `DTEND;VALUE=DATE:${dateString(new Date(start.getTime() + 86_400_000))}`,
    `SUMMARY:Watch ${title}`,
    `RRULE:FREQ=DAILY;UNTIL=${dateString(finish)}`,
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\r\n");
  const url = URL.createObjectURL(new Blob([content], { type: "text/calendar;charset=utf-8" }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = "watchwave-finish-plan.ics";
  anchor.click();
  URL.revokeObjectURL(url);
}

export function FinishPlannerDialog({
  item,
  open,
  onOpenChange,
}: {
  item: MediaItem | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const initialPrefs = useMemo(getInitialPrefs, []);
  const [perDay, setPerDay] = useState(initialPrefs.perDay);
  const [input, setInput] = useState(String(initialPrefs.perDay));
  const [skipWeekends, setSkipWeekends] = useState(initialPrefs.skipWeekends);
  const [startDate, setStartDate] = useState(() => toLocalDateInput(new Date()));
  const [clampNotice, setClampNotice] = useState("");
  const infoQuery = useQuery({
    queryKey: ["finish-planner", item?.type, item?.id],
    queryFn: () => (item ? loadPlanInfo(item) : Promise.reject(new Error("No title selected"))),
    enabled: open && !!item,
    staleTime: 30 * 60 * 1000,
    retry: 0,
  });
  const info = infoQuery.data as FinishPlannerInfo | undefined;
  const limits = useMemo(
    () => getPaceLimits(info?.averageMinutes || 42, info?.episodesLeft || 1),
    [info?.averageMinutes, info?.episodesLeft],
  );
  const clampedPerDay = Math.max(1, Math.min(perDay, limits.max));
  const selectedStartDate = startDate ? new Date(`${startDate}T00:00:00`) : new Date();
  const plan =
    info && item?.type !== "movie" && info.episodesLeft > 0
      ? calculateFinishPlan({
          episodesLeft: info.episodesLeft,
          avgMinutes: info.averageMinutes,
          perDay: clampedPerDay,
          skipWeekends,
          startDate: selectedStartDate,
        })
      : null;

  useEffect(() => {
    if (!info) return;
    setPerDay((value) => Math.max(1, Math.min(value, limits.max)));
    setInput((value) => {
      const current = Number(value);
      return String(Math.max(1, Math.min(Number.isFinite(current) ? current : perDay, limits.max)));
    });
  }, [info, limits.max, perDay]);

  useEffect(() => {
    if (!info || !item) return;
    if (!setItemSafe(PREFS_KEY, JSON.stringify({ perDay: clampedPerDay, skipWeekends }))) {
      notify.error("Couldn't save finish planner preferences.");
    }
  }, [clampedPerDay, info, item, perDay, skipWeekends]);

  const updatePace = (value: number) => {
    const next = Math.max(1, Math.min(limits.max, Math.floor(value)));
    setPerDay(next);
    setInput(String(next));
    setClampNotice("");
  };

  const submitInput = () => {
    if (!input.trim()) {
      setInput(String(perDay));
      return;
    }
    const value = Number(input);
    if (!Number.isFinite(value) || value <= 0 || !Number.isInteger(value)) {
      setInput(String(perDay));
      return;
    }
    if (value > limits.max && info) {
      setClampNotice(
        `A day only has 24 hours. ${value} episodes of ${info.averageMinutes} min would be ${formatDuration(value * info.averageMinutes)}. The most we can plan is ${limits.max} per day (16h, leaving 8h for sleep).`,
      );
      setInput(String(limits.max));
      setPerDay(limits.max);
      return;
    }
    updatePace(value);
  };

  const difficulty = (minutes: number) =>
    minutes < 90
      ? { label: "Light", bg: "#1f3b2a", color: "#6fd08c" }
      : minutes <= 240
        ? { label: "Moderate", bg: "#3a331a", color: "#e6c35c" }
        : minutes <= 480
          ? { label: "Heavy", bg: "#3b2a1a", color: "#f0a35c" }
          : { label: "Extreme", bg: "#3b1f1f", color: "#f0766a" };

  if (!item) return null;
  const movie = item.type === "movie";
  const movieRuntime = info?.runtime ?? 0;
  const movieDate = selectedStartDate;

  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-[1200] bg-black/70 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=open]:fade-in-0 data-[state=closed]:fade-out-0 motion-reduce:animate-none" />
        <DialogPrimitive.Content
          aria-describedby="finish-planner-description"
          className="fixed left-1/2 top-1/2 z-[1201] max-h-[92dvh] w-[min(94vw,480px)] -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-[14px] border border-white/[0.06] bg-[#171717] p-6 text-white shadow-2xl outline-none data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95 data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-95 duration-180 motion-reduce:animate-none"
        >
          <div className="flex items-start gap-4 pr-11">
            {item.poster ? (
              <img
                src={item.poster}
                alt=""
                className="h-[84px] w-14 shrink-0 rounded-lg object-cover"
              />
            ) : (
              <div className="h-[84px] w-14 shrink-0 rounded-lg bg-[#222]" />
            )}
            <div className="min-w-0">
              <DialogPrimitive.Title className="line-clamp-2 text-xl font-bold">
                {item.title}
              </DialogPrimitive.Title>
              <DialogPrimitive.Description
                id="finish-planner-description"
                className="mt-1 text-sm text-white/55"
              >
                {movie
                  ? `Movie · ${movieRuntime ? formatDuration(movieRuntime) : "Runtime unavailable"}`
                  : `${item.type === "anime" ? "Anime" : "Series"} · ${info?.totalEpisodes ?? "…"} episodes · about ${info?.averageMinutes ?? "…"} min each`}
              </DialogPrimitive.Description>
            </div>
          </div>
          <DialogPrimitive.Close
            aria-label="Close finish planner"
            className="absolute right-4 top-4 grid h-10 w-10 place-items-center rounded-md bg-[#2d2d2d] text-white transition hover:bg-[#3a3a3a] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
          >
            <X size={18} />
          </DialogPrimitive.Close>

          {infoQuery.isLoading ? (
            <div className="mt-6 space-y-3" aria-label="Loading finish plan">
              <div className="h-5 w-2/3 animate-pulse rounded bg-white/10" />
              <div className="h-24 animate-pulse rounded-xl bg-white/[0.06]" />
            </div>
          ) : infoQuery.isError ? (
            <div className="mt-6 rounded-xl bg-[#202020] p-4 text-sm text-white/70">
              <p>Couldn't load episode info.</p>
              <button
                type="button"
                onClick={() => void infoQuery.refetch()}
                className="mt-3 font-bold text-white underline"
              >
                Try again
              </button>
            </div>
          ) : info && movie ? (
            <>
              <label className="mt-6 block text-sm font-bold" htmlFor="finish-start-date">
                Start date
              </label>
              <input
                id="finish-start-date"
                type="date"
                value={startDate}
                onChange={(event) => setStartDate(event.target.value)}
                className="mt-2 h-11 w-full rounded-lg border border-white/10 bg-[#202020] px-3 text-sm font-bold text-white"
              />
              <div className="mt-5 rounded-xl bg-[#202020] p-[18px]">
                <p className="text-xl font-bold">
                  Total watch time · {formatDuration(movieRuntime)}
                </p>
                <p className="mt-1 text-sm text-white/55">Watch it on {formatDate(movieDate)}</p>
                {movieRuntime > 180 && (
                  <p className="mt-3 text-sm text-white/55">Long movie. Plan breaks.</p>
                )}
              </div>
            </>
          ) : info ? (
            info.episodesLeft === 0 ? (
              <div className="mt-6 rounded-xl bg-[#202020] p-5">
                <p className="text-lg font-bold">
                  {info.currentlyAiring && !info.alreadyFinished
                    ? "You're caught up."
                    : "You've already finished this"}
                </p>
                {info.currentlyAiring && !info.alreadyFinished && info.nextAirDate && (
                  <p className="mt-2 text-sm text-white/55">
                    Caught up by {formatDate(info.nextAirDate)}, then 1 new episode per week.
                  </p>
                )}
              </div>
            ) : (
              <>
                <section className="mt-6 space-y-4">
                  <h3 className="text-base font-bold">How many episodes per day?</h3>
                  <div className="flex items-center justify-center gap-6">
                    <button
                      type="button"
                      aria-label="Decrease episodes per day"
                      onClick={() => updatePace(clampedPerDay - 1)}
                      disabled={clampedPerDay <= 1}
                      className="grid h-11 w-11 place-items-center rounded-lg bg-[#2d2d2d] disabled:opacity-40"
                    >
                      <Minus size={18} />
                    </button>
                    <div className="text-center">
                      <input
                        aria-label="Episodes per day"
                        type="number"
                        min={1}
                        max={limits.max}
                        step={1}
                        value={input}
                        onChange={(event) => setInput(event.target.value)}
                        onBlur={submitInput}
                        onKeyDown={(event) => {
                          if (event.key === "ArrowUp") {
                            event.preventDefault();
                            updatePace(clampedPerDay + 1);
                          } else if (event.key === "ArrowDown") {
                            event.preventDefault();
                            updatePace(clampedPerDay - 1);
                          } else if (event.key === "Enter") submitInput();
                        }}
                        className="w-24 bg-transparent text-center text-4xl font-bold outline-none"
                      />
                      <p className="text-[13px] text-white/55">episodes per day</p>
                    </div>
                    <button
                      type="button"
                      aria-label="Increase episodes per day"
                      onClick={() => updatePace(clampedPerDay + 1)}
                      disabled={clampedPerDay >= limits.max}
                      className="grid h-11 w-11 place-items-center rounded-lg bg-[#2d2d2d] disabled:opacity-40"
                    >
                      <Plus size={18} />
                    </button>
                  </div>
                  {clampNotice && <p className="text-[13px] text-[#f0a35c]">{clampNotice}</p>}
                  <p className="text-center text-sm font-bold">
                    That's {formatDuration(plan?.timePerDay ?? 0)} of watching per day
                  </p>
                  <div className="flex flex-wrap justify-center gap-2">
                    {limits.presets.map((preset) => (
                      <button
                        key={preset.label}
                        type="button"
                        onClick={() => updatePace(preset.value)}
                        className={`h-9 rounded-full px-4 text-sm font-bold ${clampedPerDay === preset.value ? "bg-[#ececec] text-[#222]" : "bg-[#2d2d2d] text-white"}`}
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>
                  <div className="flex items-center justify-between text-sm font-bold">
                    <span>Skip weekends</span>
                    <SettingsToggle
                      label="Skip weekends"
                      checked={skipWeekends}
                      onChange={setSkipWeekends}
                    />
                  </div>
                  <label className="block text-sm font-bold" htmlFor="finish-start-date">
                    Start date
                  </label>
                  <input
                    id="finish-start-date"
                    type="date"
                    value={startDate}
                    onChange={(event) => setStartDate(event.target.value)}
                    className="h-11 w-full rounded-lg border border-white/10 bg-[#202020] px-3 text-sm font-bold text-white"
                  />
                </section>
                {plan && (
                  <section aria-live="polite" className="mt-5 rounded-xl bg-[#202020] p-[18px]">
                    <p className="text-[28px] font-bold">Finish by {formatDate(plan.finishDate)}</p>
                    <p className="mt-1 text-sm text-white/55">
                      in{" "}
                      {Math.max(
                        0,
                        Math.ceil((plan.finishDate.getTime() - Date.now()) / 86_400_000),
                      )}{" "}
                      days
                    </p>
                    {(() => {
                      const badge = difficulty(plan.timePerDay);
                      return (
                        <span
                          className="mt-3 inline-block rounded-full px-2.5 py-1 text-xs font-bold"
                          style={{ backgroundColor: badge.bg, color: badge.color }}
                        >
                          {badge.label}
                        </span>
                      );
                    })()}
                    <div className="mt-4 grid grid-cols-2 gap-3 text-sm">
                      <span className="text-white/55">Total watch time</span>
                      <strong>{formatDuration(plan.totalWatchTime)}</strong>
                      <span className="text-white/55">Episodes left</span>
                      <strong>{info.episodesLeft}</strong>
                      <span className="text-white/55">Watch days needed</span>
                      <strong>{plan.watchDays}</strong>
                      <span className="text-white/55">Time per day</span>
                      <strong>{formatDuration(plan.timePerDay)}</strong>
                    </div>
                    {info.episodesLeft < clampedPerDay && (
                      <p className="mt-3 text-sm text-white/55">
                        You can finish this in a single day.
                      </p>
                    )}
                    {plan.timePerDay > 480 && (
                      <p className="mt-3 text-sm text-white/55">
                        That's a lot of screen time. Consider spreading it out.
                      </p>
                    )}
                    {info.estimated && (
                      <p className="mt-3 text-xs text-white/45">
                        Estimated, some runtimes were unavailable
                      </p>
                    )}
                    {info.currentlyAiring && info.totalAvailableEpisodes > info.airedEpisodes && (
                      <p className="mt-3 text-xs text-white/45">
                        {info.totalAvailableEpisodes - info.airedEpisodes} episodes haven't aired
                        yet.
                        {info.nextAirDate &&
                          ` Caught up by ${formatDate(info.nextAirDate)}, then 1 new episode per week.`}
                      </p>
                    )}
                    {plan.watchDays > 60 && (
                      <p className="mt-1 text-sm text-white/55">
                        About {Math.max(1, Math.round(plan.watchDays / 30))} months
                      </p>
                    )}
                  </section>
                )}
              </>
            )
          ) : null}
          <div className="mt-6 flex flex-wrap justify-end gap-2">
            {plan && item.type !== "movie" && (
              <button
                type="button"
                onClick={() => downloadCalendar(item, selectedStartDate, plan.finishDate)}
                className="inline-flex min-h-10 items-center gap-2 rounded-full px-3.5 py-2 text-sm font-semibold text-white/65 transition hover:bg-white/[0.07] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
              >
                <CalendarClock size={16} />
                Add to calendar
              </button>
            )}
            <button
              type="button"
              onClick={() => onOpenChange(false)}
              className="min-h-10 rounded-full px-4 py-2 text-sm font-semibold text-white/65 transition hover:bg-white/[0.07] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => onOpenChange(false)}
              className="min-h-10 rounded-full bg-gradient-to-b from-[#555557] to-[#373739] px-5 py-2 text-sm font-semibold text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.22)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
            >
              Done
            </button>
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
