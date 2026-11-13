import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { buildHeatmap, getLevel, RANGE_MONTHS, useHistoryStats } from "@/lib/historyStats";

const LEVEL_COLORS = ["#1c1c1c", "#4a1515", "#7e1d1d", "#b3262d", "#e50914"];

function plural(value: number, word: string) {
  return `${value} ${word}${value === 1 ? "" : "s"}`;
}

function formatDuration(minutes: number) {
  const hours = Math.floor(minutes / 60);
  const remainder = minutes % 60;
  return hours > 0 ? `${hours}h ${remainder}m` : `${remainder}m`;
}

function formatHours(minutes: number) {
  if (minutes < 60) return `${minutes}m`;
  const hours = minutes / 60;
  return `${Number.isInteger(hours) ? hours : hours.toFixed(1)}h`;
}

function formatDay(date: string) {
  const [year, month, day] = date.split("-").map(Number);
  return new Intl.DateTimeFormat(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
  }).format(new Date(year, month - 1, day));
}

function getMonthLabels(weeks: ReturnType<typeof buildHeatmap>) {
  const labels: Array<{ index: number; label: string }> = [];
  for (const [index, week] of weeks.entries()) {
    const [year, month, day] = week.monday.split("-").map(Number);
    const monday = new Date(year, month - 1, day);
    if (monday.getDate() > 7 && index > 0) continue;
    if (labels.length && index - labels[labels.length - 1].index < 3) continue;
    labels.push({
      index,
      label: new Intl.DateTimeFormat(undefined, { month: "short" }).format(monday),
    });
  }
  return labels;
}

function ActivityHeatmap({
  loading,
  days,
  titleCount,
  activeDays,
  streak,
}: {
  loading: boolean;
  days: ReturnType<typeof useHistoryStats>["days"];
  titleCount: number;
  activeDays: number;
  streak: number;
}) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const todayCellRef = useRef<HTMLSpanElement>(null);
  const today = new Date();
  const todayKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
  const end = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const start = new Date(end);
  const dayOfMonth = start.getDate();
  start.setDate(1);
  start.setMonth(start.getMonth() - RANGE_MONTHS);
  start.setDate(
    Math.min(dayOfMonth, new Date(start.getFullYear(), start.getMonth() + 1, 0).getDate()),
  );
  const startTime = start.getTime();
  const endTime = end.getTime();
  const weeks = useMemo(
    () =>
      buildHeatmap(days, {
        start: new Date(startTime),
        end: new Date(endTime),
      }),
    [days, startTime, endTime],
  );
  const labels = getMonthLabels(weeks);
  const summary = `${titleCount} ${titleCount === 1 ? "title" : "titles"}, ${activeDays} ${activeDays === 1 ? "active day" : "active days"}, ${streak ? `${streak} ${streak === 1 ? "day" : "day"} streak` : "no streak"}`;

  useLayoutEffect(() => {
    if (loading) return;
    const node = scrollRef.current;
    const todayCell = todayCellRef.current;
    if (!node || !todayCell) return;

    const alignToday = () => {
      const containerRight = node.getBoundingClientRect().right;
      const cellRight = todayCell.getBoundingClientRect().right;
      if (cellRight > containerRight) node.scrollLeft += cellRight - containerRight;
    };
    alignToday();
    const observer = new ResizeObserver(alignToday);
    observer.observe(node);
    return () => observer.disconnect();
  }, [loading, todayKey, weeks]);

  return (
    <div>
      {loading ? (
        <div className="h-[144px] animate-pulse rounded-md bg-white/[0.04]" />
      ) : (
        <>
          <div
            ref={scrollRef}
            className="max-w-full overflow-x-auto pb-1 [scrollbar-width:thin] [scrollbar-color:#4d4d4d_transparent]"
          >
            <div className="min-w-max">
              <div
                role="img"
                aria-label={`Watch activity for the last ${RANGE_MONTHS} months: ${summary}.`}
                className="grid items-end"
                style={{
                  gridTemplateColumns: `32px repeat(${weeks.length}, 18px)`,
                  columnGap: 6,
                  rowGap: 6,
                }}
              >
                <span />
                {weeks.map((week, index) => {
                  const label = labels.find((item) => item.index === index);
                  return (
                    <span
                      key={week.monday}
                      className="h-5 whitespace-nowrap text-[13px] font-bold text-[#bdbdbd]"
                      style={{ gridColumn: index + 2 }}
                    >
                      {label?.label ?? ""}
                    </span>
                  );
                })}
                {["Mon", "", "Wed", "", "Fri", "", ""].map((label, row) => (
                  <span
                    key={`weekday-${row}`}
                    className="flex h-4 items-center text-[11px] font-bold text-[#9a9a9a]"
                    style={{ gridColumn: 1, gridRow: row + 2 }}
                  >
                    {label}
                  </span>
                ))}
                {weeks.map((week, column) =>
                  week.cells.map((cell, row) => {
                    if (!cell.inRange) return null;
                    const title =
                      cell.minutes > 0
                        ? `${formatDuration(cell.minutes)} on ${formatDay(cell.date)}`
                        : `No activity on ${formatDay(cell.date)}`;
                    return (
                      <span
                        key={cell.date}
                        ref={cell.date === todayKey ? todayCellRef : undefined}
                        title={title}
                        aria-hidden="true"
                        tabIndex={0}
                        className="group relative aspect-square w-full min-w-4 rounded-[3px] outline-none focus-visible:ring-1 focus-visible:ring-white/50"
                        style={{
                          gridColumn: column + 2,
                          gridRow: row + 2,
                          backgroundColor: LEVEL_COLORS[getLevel(cell.minutes)],
                        }}
                      >
                        <span className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-2 hidden -translate-x-1/2 whitespace-nowrap rounded-md bg-[#2d2d2d] px-2.5 py-1.5 text-[13px] font-bold text-white group-hover:block group-focus-visible:block">
                          {title}
                        </span>
                      </span>
                    );
                  }),
                )}
              </div>
            </div>
          </div>
          <div className="mt-4 flex items-center justify-end gap-2 text-[13px] font-bold text-[#bdbdbd]">
            <span>Less</span>
            <span className="flex gap-1">
              {LEVEL_COLORS.map((color, index) => (
                <span
                  key={color}
                  aria-hidden="true"
                  className="h-3 w-3 rounded-[3px]"
                  style={{ backgroundColor: color }}
                  title={`Activity level ${index}`}
                />
              ))}
            </span>
            <span>More</span>
          </div>
        </>
      )}
    </div>
  );
}

function TopGenres({
  loading,
  genres,
  totalMinutes,
  titleCount,
}: {
  loading: boolean;
  genres: ReturnType<typeof useHistoryStats>["genres"];
  totalMinutes: number;
  titleCount: number;
}) {
  const [animate, setAnimate] = useState(false);
  useEffect(() => {
    if (loading) {
      setAnimate(false);
      return;
    }
    const frame = requestAnimationFrame(() => setAnimate(true));
    return () => cancelAnimationFrame(frame);
  }, [loading, genres]);
  const highestCount = genres[0]?.titleCount ?? 0;
  const tableTitle = "A title counts toward every genre it has.";

  if (loading) {
    return (
      <div className="space-y-3">
        {Array.from({ length: 5 }, (_, i) => (
          <div key={i} className="h-[31px] animate-pulse rounded bg-white/[0.04]" />
        ))}
      </div>
    );
  }
  if (titleCount === 0) {
    return (
      <p className="py-5 text-center text-sm font-semibold text-[#bdbdbd]">
        Nothing here yet. Watch something and your activity will show up.
      </p>
    );
  }
  if (genres.length === 0) {
    return (
      <p className="py-5 text-center text-sm font-semibold text-[#bdbdbd]">
        No genre information is available yet.
      </p>
    );
  }

  return (
    <div className="w-full min-w-0">
      <div
        className="mb-2 grid items-end gap-2 text-right text-xs font-bold text-[#9a9a9a] sm:gap-[14px]"
        style={{ gridTemplateColumns: "minmax(90px, 130px) minmax(24px, 1fr) 42px 48px" }}
      >
        <span />
        <span />
        <span title={tableTitle}>Titles</span>
        <span title={tableTitle}>Hours</span>
      </div>
      <div className="space-y-0.5">
        {genres.map((item) => (
          <div
            key={item.genre}
            className="grid h-[31px] items-center gap-2 sm:gap-[14px]"
            style={{ gridTemplateColumns: "minmax(90px, 130px) minmax(24px, 1fr) 42px 48px" }}
          >
            <span title={item.genre} className="truncate text-[15px] font-bold text-white">
              {item.genre}
            </span>
            <span className="h-2 overflow-hidden rounded-full bg-[#222]">
              <span
                className="block h-full rounded-full bg-[#e9e9e9] transition-[width] duration-[600ms] ease-out motion-reduce:transition-none"
                style={{
                  width:
                    animate && highestCount > 0
                      ? `${(item.titleCount / highestCount) * 100}%`
                      : "0%",
                }}
              />
            </span>
            <span className="text-right text-[15px] font-bold text-white">{item.titleCount}</span>
            <span className="text-right text-[15px] font-bold text-white">
              {formatHours(item.minutes)}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

function SummaryStat({ value, label }: { value: string; label: string }) {
  return (
    <span className="inline-flex items-baseline gap-1 whitespace-nowrap">
      <span className="text-[15px] font-bold text-white">{value}</span>
      <span className="text-[13px] font-semibold text-[#bdbdbd]">{label}</span>
    </span>
  );
}

export function HistoryCards() {
  const stats = useHistoryStats(RANGE_MONTHS);

  const months = RANGE_MONTHS;
  const totalHours = stats.totalMinutes / 60;
  const totalHoursLabel = Number.isInteger(totalHours) ? String(totalHours) : totalHours.toFixed(1);
  const monthLabel = plural(months, "month");

  return (
    <SectionLike>
      <h2 className="mb-3 text-[22px] font-bold leading-tight text-white">History</h2>
      <div className="grid grid-cols-1 items-start gap-4">
        <section className="min-w-0 rounded-[10px] p-5 sm:px-[22px]">
          <div className="mb-4 flex flex-wrap items-baseline gap-x-3.5 gap-y-1">
            <h3 className="text-lg font-bold text-white">Activity</h3>
            <SummaryStat
              value={String(stats.titleCount)}
              label={stats.titleCount === 1 ? "title in" : "titles in"}
            />
            <SummaryStat value={String(months)} label={monthLabel} />
            <SummaryStat
              value={String(stats.activeDays)}
              label={stats.activeDays === 1 ? "active day" : "active days"}
            />
            <SummaryStat
              value={stats.streak ? String(stats.streak) : "No"}
              label={stats.streak ? (stats.streak === 1 ? "day streak" : "day streak") : "streak"}
            />
          </div>
          {stats.error ? (
            <ErrorState retry={stats.retry} />
          ) : (
            <>
              <ActivityHeatmap
                loading={stats.loading}
                days={stats.days}
                titleCount={stats.titleCount}
                activeDays={stats.activeDays}
                streak={stats.streak}
              />
              {!stats.loading && stats.titleCount === 0 && (
                <p className="pt-4 text-center text-sm font-semibold text-[#bdbdbd]">
                  Nothing here yet. Watch something and your activity will show up.
                </p>
              )}
            </>
          )}
        </section>
        <section className="min-w-0 rounded-[10px] p-5 sm:px-[22px]">
          <div className="mb-4 flex flex-wrap items-baseline gap-x-3.5 gap-y-1">
            <h3 className="text-lg font-bold text-white">Top genres</h3>
            <SummaryStat
              value={totalHoursLabel}
              label={`hours across the last ${stats.titleCount} ${stats.titleCount === 1 ? "title" : "titles"}`}
            />
          </div>
          {stats.error ? (
            <ErrorState retry={stats.retry} />
          ) : (
            <TopGenres
              loading={stats.loading || stats.genresLoading}
              genres={stats.genres}
              totalMinutes={stats.totalMinutes}
              titleCount={stats.titleCount}
            />
          )}
        </section>
      </div>
    </SectionLike>
  );
}

function SectionLike({ children }: { children: ReactNode }) {
  return <section className="mb-8 mt-6">{children}</section>;
}

function ErrorState({ retry }: { retry: () => void }) {
  return (
    <div className="flex min-h-24 flex-col items-center justify-center gap-3 text-sm font-semibold text-[#bdbdbd]">
      <span>Couldn't load your history.</span>
      <button
        type="button"
        onClick={retry}
        className="h-10 rounded-md bg-[#2d2d2d] px-4 text-[15px] font-bold text-white hover:bg-[#3a3a3a] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
      >
        Try again
      </button>
    </div>
  );
}
