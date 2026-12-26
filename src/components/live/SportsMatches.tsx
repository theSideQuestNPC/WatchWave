import { useEffect, useMemo, useRef, useState } from "react";
import {
  CalendarDays,
  Dribbble,
  Flag,
  ArrowRight,
  Play,
  Radio,
  Snowflake,
  Swords,
  Trophy,
  X,
} from "lucide-react";

import { LogoWall } from "@/components/live/LogoWall";
import { useQuery } from "@/lib/dataFetch";
import {
  fetchStreamFreeSources,
  fetchStreamFreeStreams,
  getStreamFreeLiveSources,
  getStreamFreePlayableSources,
  type SourceVariant,
  type StreamFreeStream,
} from "@/lib/liveTv";
import { cn } from "@/lib/utils";

const STALE_GRACE = 3 * 60 * 60 * 1000; // fixtures older than this are assumed over
const PAGE_SIZE = 12; // schedule rows revealed per "show more"
const DAY_MS = 24 * 60 * 60 * 1000;

const DISPLAY_FONT = "'Bebas Neue', Impact, 'Arial Narrow', system-ui, sans-serif";

// Ripped-paper top and bottom edges for the schedule rows.
const TORN_EDGE =
  "polygon(0 5px, 3% 0, 7% 4px, 12% 1px, 18% 5px, 25% 0, 31% 4px, 38% 1px, 45% 5px, 52% 0, 59% 4px, 66% 1px, 73% 5px, 80% 0, 87% 4px, 94% 1px, 100% 4px, 100% calc(100% - 4px), 96% 100%, 90% calc(100% - 4px), 83% 100%, 76% calc(100% - 5px), 68% 100%, 61% calc(100% - 4px), 54% 100%, 46% calc(100% - 5px), 39% 100%, 31% calc(100% - 4px), 24% 100%, 16% calc(100% - 5px), 9% 100%, 4% calc(100% - 4px), 0 calc(100% - 1px))";

const CATEGORY_LABELS: Record<string, string> = {
  soccer: "Soccer",
  basketball: "Basketball",
  hockey: "Hockey",
  combat: "Combat",
  baseball: "Baseball",
  football: "Football",
  racing: "Racing",
  tennis: "Tennis",
  cricket: "Cricket",
};

const CATEGORY_ICONS: Record<string, typeof Trophy> = {
  soccer: Trophy,
  basketball: Dribbble,
  hockey: Snowflake,
  combat: Swords,
  baseball: Trophy,
  football: Trophy,
  racing: Flag,
  tennis: Trophy,
  cricket: Trophy,
};

const QUALITY_ORDER = ["FHD", "HD", "SD", "4K"];

// ---------------------------------------------------------------------------
// League banner: monochrome logos that splash into colour on hover.
// ---------------------------------------------------------------------------

const SPORTSDB = "https://www.thesportsdb.com/api/v1/json/123";

type BannerLeague = {
  key: string;
  label: string;
  /** TheSportsDB league id, used to look up the badge. */
  id: string;
  /** Sanity check on the name TheSportsDB returns, so a wrong id never shows the wrong logo. */
  check: RegExp;
  /** Matches the `league` string on a stream, for click-to-filter. */
  terms: RegExp;
};

const BANNER_LEAGUES: BannerLeague[] = [
  { key: "nfl", label: "NFL", id: "4391", check: /nfl/i, terms: /\bnfl\b/i },
  { key: "nba", label: "NBA", id: "4387", check: /nba/i, terms: /\bnba\b/i },
  {
    key: "epl",
    label: "Premier League",
    id: "4328",
    check: /premier league/i,
    terms: /^(english )?premier league/i,
  },
  {
    key: "laliga",
    label: "La Liga",
    id: "4335",
    check: /la liga|primera/i,
    terms: /la\s?liga|primera/i,
  },
  { key: "seriea", label: "Serie A", id: "4332", check: /serie a/i, terms: /serie a/i },
  {
    key: "bundesliga",
    label: "Bundesliga",
    id: "4331",
    check: /bundesliga/i,
    terms: /bundesliga/i,
  },
  { key: "ligue1", label: "Ligue 1", id: "4334", check: /ligue 1/i, terms: /ligue 1/i },
  {
    key: "ucl",
    label: "Champions League",
    id: "4480",
    check: /champions/i,
    terms: /champions league/i,
  },
  { key: "nhl", label: "NHL", id: "4380", check: /nhl/i, terms: /\bnhl\b/i },
  { key: "mlb", label: "MLB", id: "4424", check: /mlb|major league baseball/i, terms: /\bmlb\b/i },
  {
    key: "mls",
    label: "MLS",
    id: "4346",
    check: /mls|major league soccer/i,
    terms: /\bmls\b|major league soccer/i,
  },
  {
    key: "f1",
    label: "Formula 1",
    id: "4370",
    check: /formula/i,
    terms: /formula (1|one)|\bf1\b/i,
  },
];

async function fetchLeagueLogos(): Promise<Record<string, string>> {
  const entries = await Promise.all(
    BANNER_LEAGUES.map(async (league): Promise<[string, string] | null> => {
      try {
        const res = await fetch(`${SPORTSDB}/lookupleague.php?id=${league.id}`);
        if (!res.ok) return null;
        const json = await res.json();
        const found = json?.leagues?.[0];
        if (!found || !league.check.test(found.strLeague ?? "")) return null;
        const badge: string | undefined = found.strBadge || found.strLogo;
        if (!badge) return null;
        const badgeUrl = new URL(`${badge}/medium`);
        if (badgeUrl.protocol !== "https:" || badgeUrl.hostname !== "r2.thesportsdb.com")
          return null;
        return [league.key, `/api/public/img?u=${encodeURIComponent(badgeUrl.toString())}`];
      } catch {
        return null; // one missing logo just falls back to the league's name
      }
    }),
  );
  return Object.fromEntries(entries.filter((entry): entry is [string, string] => entry !== null));
}

export function LiveSportsPreview({
  now,
  onWatchSports,
}: {
  now: number;
  onWatchSports: () => void;
}) {
  const [openStream, setOpenStream] = useState<StreamFreeStream | null>(null);
  const streamsQuery = useQuery({
    queryKey: ["sports", "streamfree", "streams"],
    queryFn: () => fetchStreamFreeStreams(),
    staleTime: 120_000,
    retry: 1,
  });
  const liveStreams = useMemo(
    () => (streamsQuery.data ?? []).filter((stream) => getStreamFreeLiveSources(stream).length > 0),
    [streamsQuery.data],
  );

  const sportsLink = (
    <button
      type="button"
      onClick={onWatchSports}
      className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-white px-3.5 py-2 text-xs font-extrabold text-black shadow-lg shadow-black/40 transition-transform hover:scale-[1.04]"
    >
      Watch Sports also
      <ArrowRight className="h-3.5 w-3.5" />
    </button>
  );

  if (!streamsQuery.isLoading && !streamsQuery.isError && liveStreams.length === 0) return null;

  return (
    <section className="min-w-0">
      {streamsQuery.isError && !streamsQuery.data ? (
        <ErrorNotice
          title="Live sports feed unavailable"
          body="We couldn't load live sports right now. Try again in a moment."
          onRetry={() => void streamsQuery.refetch()}
        />
      ) : streamsQuery.isLoading && !streamsQuery.data ? (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          {[0, 1, 2].map((item) => (
            <div key={item} className="h-[128px] animate-pulse rounded-xl bg-white/[0.04]" />
          ))}
        </div>
      ) : liveStreams.length ? (
        <div className="relative">
          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            {liveStreams.slice(0, 3).map((stream) => (
              <LiveCard
                key={stream.stream_key}
                stream={stream}
                now={now}
                compact
                onSelect={() => setOpenStream(stream)}
              />
            ))}
          </div>
          {/* The link sits on the bottom-right corner of the cards; a soft fade keeps it readable
              and hints that there is more behind it. Desktop only, like before. */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute bottom-0 right-0 hidden h-24 w-72 rounded-br-xl bg-[radial-gradient(ellipse_at_bottom_right,rgba(61,31,32,0.92)_0%,rgba(61,31,32,0.6)_40%,transparent_75%)] sm:block"
          />
          <div className="absolute bottom-3 right-3 hidden sm:block">{sportsLink}</div>
        </div>
      ) : null}
      {openStream ? <StreamPlayer stream={openStream} onClose={() => setOpenStream(null)} /> : null}
    </section>
  );
}

export function SportsMatches({ now }: { now: number }) {
  const [category, setCategory] = useState<string>("All");
  const [openStream, setOpenStream] = useState<StreamFreeStream | null>(null);
  const [visible, setVisible] = useState(PAGE_SIZE);

  // One cached request feeds the whole page; the shared query cache keeps it
  // warm for ~2 minutes so navigation doesn't re-poll the feed on every load.
  const streamsQuery = useQuery({
    queryKey: ["sports", "streamfree", "streams"],
    queryFn: () => fetchStreamFreeStreams(),
    staleTime: 120_000,
    retry: 1,
  });

  const allStreams = useMemo(() => streamsQuery.data ?? [], [streamsQuery.data]);

  const { live, upcoming } = useMemo(() => {
    const cutoff = now - STALE_GRACE;
    const isLive = (stream: StreamFreeStream) => getStreamFreeLiveSources(stream).length > 0;
    const liveStreams = allStreams.filter(isLive);
    const upcomingStreams = allStreams
      .filter(
        (stream) =>
          !isLive(stream) &&
          getStreamFreePlayableSources(stream.sources).length > 0 &&
          stream.match_timestamp * 1000 > cutoff,
      )
      .sort((a, b) => (a.match_timestamp ?? Infinity) - (b.match_timestamp ?? Infinity));
    return { live: liveStreams, upcoming: upcomingStreams };
  }, [allStreams, now]);

  const categories = useMemo(() => {
    const present = new Set([...live, ...upcoming].map((stream) => stream.category));
    const known = Object.keys(CATEGORY_LABELS).filter((key) => present.has(key));
    const unknown = [...present].filter((key) => !CATEGORY_LABELS[key] && key !== "other");
    return ["All", ...known, ...unknown];
  }, [live, upcoming]);

  const logosQuery = useQuery({
    queryKey: ["sports", "league-logos"],
    queryFn: fetchLeagueLogos,
    staleTime: 24 * 60 * 60_000,
    retry: 1,
  });

  // If the StreamFree feed ever ships a league logo on its streams, that wins.
  const logos = useMemo(() => {
    const fromStreams: Record<string, string> = {};
    for (const stream of allStreams) {
      const logo = (stream as StreamFreeStream & { league_logo?: string }).league_logo;
      if (!logo || !stream.league) continue;
      const match = BANNER_LEAGUES.find((item) => item.terms.test(stream.league ?? ""));
      if (match && !fromStreams[match.key]) fromStreams[match.key] = logo;
    }
    return { ...(logosQuery.data ?? {}), ...fromStreams };
  }, [allStreams, logosQuery.data]);

  const filteredLive = useMemo(
    () => live.filter((stream) => category === "All" || stream.category === category),
    [live, category],
  );
  const filteredUpcoming = useMemo(
    () => upcoming.filter((stream) => category === "All" || stream.category === category),
    [upcoming, category],
  );

  // Schedule board: one block per calendar day, chronological within it.
  const dayGroups = useMemo(() => {
    const byDay = new Map<number, StreamFreeStream[]>();
    for (const stream of filteredUpcoming.slice(0, visible)) {
      const key = startOfDay(stream.match_timestamp * 1000);
      const group = byDay.get(key) ?? [];
      group.push(stream);
      byDay.set(key, group);
    }
    return [...byDay.entries()].sort(([a], [b]) => a - b);
  }, [filteredUpcoming, visible]);

  const hiddenCount = Math.max(0, filteredUpcoming.length - visible);

  const pickCategory = (item: string) => {
    setCategory(item);
    setVisible(PAGE_SIZE);
  };

  if (streamsQuery.isError && !streamsQuery.data) {
    return (
      <section className="mx-auto max-w-[1800px] px-4 pb-16 pt-7 text-white md:px-8 md:pt-9 lg:px-10">
        <ErrorNotice
          title="Sports feed unavailable"
          body="We couldn't reach the live sports schedule. Check your connection and try again."
          onRetry={() => void streamsQuery.refetch()}
        />
      </section>
    );
  }

  if (!streamsQuery.isLoading && live.length === 0 && upcoming.length === 0) return null;

  return (
    <section className="ww-page-enter relative isolate mx-auto max-w-[1800px] px-4 pb-16 pt-3 text-white md:px-8 md:pt-9 lg:px-10">
      <LogoWall
        logos={logos}
        height={960}
        className="-translate-y-[148px] md:-translate-y-[168px]"
        fadeFromTop
      />
      <div className="-mx-4 flex flex-nowrap gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden md:mx-0 md:px-0">
        {categories.map((item) => (
          <button
            key={item}
            type="button"
            onClick={() => pickCategory(item)}
            aria-pressed={category === item}
            className={cn(
              // `!min-h-0` beats any global "44px touch target" rule so the chip can really be small.
              "inline-flex !min-h-0 !min-w-0 h-10 shrink-0 items-center justify-center whitespace-nowrap rounded-full px-4 text-[15px] font-bold leading-none transition-colors md:h-auto md:px-4 md:py-2 md:text-sm",
              category === item
                ? "bg-white text-black"
                : "bg-white/[0.07] text-white hover:bg-white/10 md:bg-transparent",
            )}
          >
            {CATEGORY_LABELS[item] ?? item}
          </button>
        ))}
      </div>

      {streamsQuery.isLoading && !streamsQuery.data ? (
        <div className="mt-7 grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
          <p role="status" className="col-span-full text-sm text-white/60">
            Loading live games…
          </p>
          {Array.from({ length: 6 }).map((_, index) => (
            <div key={index} className="h-[240px] animate-pulse rounded-xl bg-white/[0.04]" />
          ))}
        </div>
      ) : (
        <>
          <section className="mt-7">
            <SectionHeading eyebrow="Happening now" title="Live games" />
            {filteredLive.length ? (
              <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
                {filteredLive.map((stream) => (
                  <LiveCard
                    key={stream.stream_key}
                    stream={stream}
                    now={now}
                    onSelect={() => setOpenStream(stream)}
                  />
                ))}
              </div>
            ) : (
              <div className="mt-4 flex items-center justify-center gap-2.5 py-8 text-center text-sm font-medium text-white">
                <Radio className="h-4 w-4 shrink-0 text-white" />
                No matches are live in this category right now. Streams come up shortly before
                kickoff.
              </div>
            )}
          </section>

          {/* Schedule board: red poster, torn-paper rows, thumbnail as each row's backdrop */}
          <section
            className={cn(
              "relative mt-10 px-3 pb-6 pt-6 sm:px-6 sm:pb-8 sm:pt-8",
              dayGroups.length > 0 && "overflow-hidden rounded-2xl",
            )}
            style={
              dayGroups.length > 0
                ? {
                    background:
                      "radial-gradient(120% 70% at 50% -10%, #ee2d34 0%, #d71920 45%, #9a0c13 100%)",
                  }
                : undefined
            }
          >
            <div className="flex items-end justify-between gap-3 px-1">
              <h2
                className="text-5xl leading-[0.9] tracking-wide text-white sm:text-7xl"
                style={{ fontFamily: DISPLAY_FONT }}
              >
                Match schedule
              </h2>
            </div>

            {dayGroups.length ? (
              <div className="mt-6">
                {dayGroups.map(([dayStart, streams], groupIndex) => (
                  <div key={dayStart} className={groupIndex === 0 ? undefined : "mt-9"}>
                    <div className="mb-3 flex items-baseline gap-3 px-1 text-white">
                      <h3
                        className="text-3xl leading-none tracking-wide sm:text-4xl"
                        style={{ fontFamily: DISPLAY_FONT }}
                      >
                        {dayName(dayStart, now)}
                      </h3>
                      <span className="text-sm font-semibold text-white/80">
                        {new Date(dayStart).toLocaleDateString(undefined, {
                          day: "numeric",
                          month: "short",
                        })}
                      </span>
                      <span className="h-px flex-1 bg-white/30" />
                    </div>
                    <div className="flex flex-col gap-3">
                      {streams.map((stream) => (
                        <ScheduleRow
                          key={stream.stream_key}
                          stream={stream}
                          now={now}
                          onSelect={() => setOpenStream(stream)}
                        />
                      ))}
                    </div>
                  </div>
                ))}
                {hiddenCount > 0 ? (
                  <div className="mt-8 flex justify-center">
                    <button
                      type="button"
                      onClick={() => setVisible((count) => count + PAGE_SIZE)}
                      className="rounded-full bg-white px-6 py-2.5 text-sm font-bold text-black transition-transform hover:scale-[1.03]"
                    >
                      Show {Math.min(PAGE_SIZE, hiddenCount)} more
                    </button>
                  </div>
                ) : null}
              </div>
            ) : (
              <div className="mt-6 flex items-center justify-center gap-2.5 py-8 text-center text-sm font-medium text-white">
                <CalendarDays className="h-4 w-4 shrink-0" />
                No upcoming matches in this category.
              </div>
            )}
          </section>
        </>
      )}

      {openStream ? <StreamPlayer stream={openStream} onClose={() => setOpenStream(null)} /> : null}
    </section>
  );
}

function SectionHeading({ eyebrow, title }: { eyebrow: string; title: string }) {
  return (
    <div>
      <p className="text-xs font-bold uppercase tracking-[0.15em] text-white/80">{eyebrow}</p>
      <h2 className="mt-1 text-2xl font-black tracking-tight sm:text-3xl">{title}</h2>
    </div>
  );
}

function ErrorNotice({
  title,
  body,
  onRetry,
}: {
  title: string;
  body: string;
  onRetry: () => void;
}) {
  return (
    <div className="mt-8 rounded-xl border border-white/10 bg-white/[0.04] p-6 text-center">
      <h2 className="text-lg font-bold text-white">{title}</h2>
      <p className="mt-2 text-sm leading-relaxed text-white/60">{body}</p>
      <button
        type="button"
        onClick={onRetry}
        className="mt-5 inline-flex h-10 items-center rounded-md bg-[#e50914] px-5 text-sm font-semibold text-white transition-colors hover:bg-[#f6121d]"
      >
        Try again
      </button>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function bestQualityOf(
  ...lists: Array<Map<string, SourceVariant> | undefined>
): string | undefined {
  const available = new Set<string>();
  for (const list of lists) {
    for (const quality of list?.keys() ?? []) available.add(quality);
  }
  for (const quality of QUALITY_ORDER) {
    if (available.has(quality)) return quality;
  }
  return [...available][0];
}

function toQualityMap(list: StreamFreeStream["sources"]): Map<string, SourceVariant> {
  return new Map(list.map((variant) => [variant.quality, variant]));
}

/** "Arsenal vs Chelsea" -> ["Arsenal", "Chelsea"]. Null when the name isn't a fixture. */
function splitTeams(name: string): [string, string] | null {
  const parts = name.split(/\s+(?:vs\.?|v|@|-|–|—)\s+/i);
  if (parts.length === 2 && parts[0].trim() && parts[1].trim()) {
    return [parts[0].trim(), parts[1].trim()];
  }
  return null;
}

function startOfDay(timestampMs: number): number {
  const date = new Date(timestampMs);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

function dayName(dayStart: number, now: number): string {
  const offset = Math.round((dayStart - startOfDay(now)) / DAY_MS);
  if (offset === 0) return "Today";
  if (offset === 1) return "Tomorrow";
  return new Date(dayStart).toLocaleDateString(undefined, { weekday: "long" });
}

function kickoffClock(timestampMs: number): string {
  return new Date(timestampMs).toLocaleTimeString(undefined, {
    hour: "numeric",
    minute: "2-digit",
  });
}

/** Short countdown for the schedule rows; empty when the date header already says enough. */
function countdown(timestampMs: number, now: number): string {
  const diff = timestampMs - now;
  if (diff > DAY_MS) return "";
  if (diff > 90 * 60_000) {
    const minutes = Math.round(diff / 60_000);
    return `in ${Math.floor(minutes / 60)}h ${minutes % 60}m`;
  }
  if (diff > 0) return `in ${Math.max(1, Math.round(diff / 60_000))}m`;
  if (diff > -STALE_GRACE) return "Starting soon";
  return "Ended";
}

/** Live shows time already in when kickoff timestamps agree; unreliable feeds fall back to the clock. */
function liveLabel(timestampMs: number, now: number): string {
  const diff = timestampMs - now;
  if (diff > 60_000) return countdown(timestampMs, now) || kickoffClock(timestampMs);
  const elapsedMinutes = Math.floor((now - timestampMs) / 60_000);
  return elapsedMinutes >= 0 && elapsedMinutes <= 24 * 60
    ? `${Math.floor(elapsedMinutes / 60)}h ${elapsedMinutes % 60}m in`
    : kickoffClock(timestampMs);
}

/** Thumbnail backdrop + legibility scrim shared by every card. */
function Backdrop({ stream, scrim }: { stream: StreamFreeStream; scrim: string }) {
  return (
    <>
      {stream.thumbnail_url ? (
        <img
          src={stream.thumbnail_url}
          alt=""
          loading="lazy"
          className="absolute inset-0 -z-20 h-full w-full object-cover object-[center_40%] transition-transform duration-500 group-hover:scale-105"
        />
      ) : (
        <div
          aria-hidden="true"
          className="absolute inset-0 -z-20 bg-gradient-to-br from-[#3a3a42] via-[#26262b] to-[#1a1a1e]"
        />
      )}
      <div aria-hidden="true" className={cn("absolute inset-0 -z-10", scrim)} />
    </>
  );
}

// ---------------------------------------------------------------------------
// Cards
// ---------------------------------------------------------------------------

/** Live poster: thumbnail fills the card, teams stacked big over a VS rule. */
function LiveCard({
  stream,
  now,
  compact = false,
  onSelect,
}: {
  stream: StreamFreeStream;
  now: number;
  compact?: boolean;
  onSelect: () => void;
}) {
  const timestampMs = (stream.match_timestamp ?? 0) * 1000;
  const Icon = CATEGORY_ICONS[stream.category] ?? Trophy;
  const teams = splitTeams(stream.name);

  return (
    <button
      type="button"
      onClick={onSelect}
      className={cn(
        "ww-card-enter group relative isolate flex flex-col justify-between overflow-hidden rounded-xl bg-[#492729] text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-white",
        compact ? "min-h-[128px] p-2.5" : "min-h-[250px] p-4",
      )}
    >
      <Backdrop stream={stream} scrim="bg-gradient-to-t from-black/90 via-black/35 to-black/45" />

      <div className="flex items-start justify-between gap-3">
        <span
          className={cn(
            "inline-flex items-center gap-2 rounded-md text-[11px] font-black tracking-wide text-white",
            compact ? "p-1" : "bg-[#e50914] px-2 py-1",
          )}
        >
          <span
            className={cn(
              "animate-pulse rounded-full",
              compact ? "h-3 w-3 bg-[#ff303a]" : "h-1.5 w-1.5 bg-white",
            )}
          />
          {compact ? null : `LIVE · ${liveLabel(timestampMs, now)}`}
        </span>
        <span className="flex min-w-0 items-center gap-1.5 text-xs font-bold text-white [text-shadow:0_1px_8px_rgba(0,0,0,0.6)]">
          <Icon className="h-3.5 w-3.5 shrink-0" />
          <span className="truncate">
            {stream.league || CATEGORY_LABELS[stream.category] || stream.category}
          </span>
        </span>
      </div>

      <div
        className="[text-shadow:0_2px_12px_rgba(0,0,0,0.6)]"
        style={{ fontFamily: DISPLAY_FONT }}
      >
        {teams ? (
          <>
            <p
              className={cn(
                "text-center leading-[0.95] tracking-wide text-white font-normal sm:text-left sm:font-semibold",
                compact ? "text-2xl sm:text-3xl" : "text-4xl sm:text-5xl",
              )}
            >
              {teams[0]}
            </p>
            <div className={cn("flex items-center gap-3", compact ? "my-1" : "my-1.5")}>
              <span className="text-2xl leading-none tracking-wide text-[#ff3b43]">VS</span>
              <span className="h-px flex-1 bg-white/30" />
            </div>
            <p
              className={cn(
                "text-center leading-[0.95] tracking-wide text-white font-normal sm:text-left sm:font-semibold",
                compact ? "text-2xl sm:text-3xl" : "text-4xl sm:text-5xl",
              )}
            >
              {teams[1]}
            </p>
          </>
        ) : (
          <p
            className={cn(
              "text-center leading-[0.95] tracking-wide text-white font-normal sm:text-left sm:font-semibold",
              compact ? "text-2xl sm:text-3xl" : "text-4xl sm:text-5xl",
            )}
          >
            {stream.name}
          </p>
        )}
      </div>
    </button>
  );
}

/** One torn-paper fixture strip: kickoff time | HOME vs AWAY | play. */
function ScheduleRow({
  stream,
  now,
  onSelect,
}: {
  stream: StreamFreeStream;
  now: number;
  onSelect: () => void;
}) {
  const timestampMs = (stream.match_timestamp ?? 0) * 1000;
  const Icon = CATEGORY_ICONS[stream.category] ?? Trophy;
  const teams = splitTeams(stream.name);
  const eta = countdown(timestampMs, now);

  return (
    // The shadow lives on the wrapper because clip-path would cut it off the strip itself.
    <div className="drop-shadow-[0_4px_0_rgba(0,0,0,0.28)]">
      <button
        type="button"
        onClick={onSelect}
        style={{ clipPath: TORN_EDGE }}
        className="ww-card-enter group relative isolate flex w-full items-center gap-4 overflow-hidden bg-[#1c1c20] px-4 py-5 text-left sm:gap-6 sm:px-6 sm:py-6"
      >
        <Backdrop stream={stream} scrim="bg-gradient-to-r from-black/85 via-black/65 to-black/40" />

        <div className="shrink-0 border-r border-white/25 pr-4 sm:pr-6">
          <p
            className="whitespace-nowrap text-3xl leading-none tracking-wide text-white sm:text-5xl"
            style={{ fontFamily: DISPLAY_FONT }}
          >
            {kickoffClock(timestampMs)}
          </p>
          {eta ? (
            <p className="mt-1.5 text-[11px] font-bold text-white/70 sm:text-xs">{eta}</p>
          ) : null}
        </div>

        <div className="min-w-0 flex-1 [text-shadow:0_2px_10px_rgba(0,0,0,0.6)]">
          {teams ? (
            <div
              className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 sm:gap-4"
              style={{ fontFamily: DISPLAY_FONT }}
            >
              <p className="text-right text-[22px] leading-[0.95] tracking-wide text-white sm:text-4xl">
                {teams[0]}
              </p>
              <span className="text-2xl leading-none tracking-wide text-[#ff3b43] sm:text-4xl">
                VS
              </span>
              <p className="text-left text-[22px] leading-[0.95] tracking-wide text-white sm:text-4xl">
                {teams[1]}
              </p>
            </div>
          ) : (
            <p
              className="text-2xl leading-[0.95] tracking-wide text-white sm:text-4xl"
              style={{ fontFamily: DISPLAY_FONT }}
            >
              {stream.name}
            </p>
          )}
          <p className="mt-2.5 flex items-center justify-center gap-1.5 text-xs font-semibold text-white/75">
            <Icon className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">
              {stream.league || CATEGORY_LABELS[stream.category] || stream.category}
            </span>
          </p>
        </div>

        <span className="hidden h-10 w-10 shrink-0 place-items-center rounded-full bg-[#e50914] text-white transition-transform group-hover:scale-110 sm:grid">
          <Play className="h-4 w-4 fill-current" />
        </span>
      </button>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Player
// ---------------------------------------------------------------------------

function StreamPlayer({ stream, onClose }: { stream: StreamFreeStream; onClose: () => void }) {
  // The list fetched moments ago is fresh enough to seed the player; the
  // poller below keeps the quality/source list in sync while it stays open.
  const [sources, setSources] = useState<SourceVariant[]>(stream.sources ?? []);
  const [quality, setQuality] = useState<string | undefined>(() =>
    bestQualityOf(toQualityMap(stream.sources ?? [])),
  );
  const [url, setUrl] = useState<string | undefined>(() => {
    const live = (stream.live_sources ?? []).find(
      (variant) => variant.quality === bestQualityOf(toQualityMap(stream.sources ?? [])),
    );
    return live?.url ?? stream.sources?.[0]?.url;
  });
  const [loaded, setLoaded] = useState(false);
  const closeRef = useRef<HTMLButtonElement>(null);

  // Keep the source lists fresh while the player is open (the pair endpoints are
  // light enough to poll, and they only change when a stream goes live or away).
  useEffect(() => {
    let cancelled = false;
    const poll = () => {
      void fetchStreamFreeSources(stream.stream_key)
        .then((result) => {
          if (cancelled || !result) return;
          setSources(result.sources ?? []);
          const liveFirst = result.live_sources?.[0]?.url;
          setUrl((current) => {
            if (liveFirst && (!current || !result.sources?.some((v) => v.url === current))) {
              return liveFirst;
            }
            return current;
          });
        })
        .catch(() => {
          /* transient; keep playing whatever is mounted */
        });
    };
    const timer = window.setInterval(poll, 60_000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [stream.stream_key]);

  // Escape closes, and the page behind stays put.
  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    const { overflow } = document.body.style;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
    };
  }, [onClose]);

  const qualities = useMemo(() => {
    const available = new Set([...sources.map((variant) => variant.quality)]);
    return QUALITY_ORDER.filter((item) => available.has(item)).concat(
      [...available].filter((item) => !QUALITY_ORDER.includes(item)),
    );
  }, [sources]);

  const pickQuality = (next: string) => {
    const variant = sources.find((item) => item.quality === next);
    if (!variant) return;
    setQuality(next);
    setUrl(variant.url);
    setLoaded(false);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`${stream.name} live stream`}
      data-presence-poster={stream.thumbnail_url || undefined}
      className="fixed inset-0 z-[200] flex items-center justify-center bg-black/85 p-4 sm:p-6"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-5xl">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-1 pb-3">
          <span className="inline-flex items-center gap-2 rounded-md bg-[#e50914] px-2 py-1 text-[11px] font-black tracking-wide text-white">
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-white" /> LIVE
          </span>
          <p className="min-w-0 flex-1 truncate text-sm font-bold sm:text-base">{stream.name}</p>
          {stream.league ? (
            <span className="hidden truncate rounded-md bg-white/[0.08] px-2 py-1 text-xs font-semibold text-white/65 sm:block">
              {stream.league}
            </span>
          ) : null}
          {qualities.map((item) => (
            <button
              key={item}
              type="button"
              onClick={() => pickQuality(item)}
              aria-pressed={quality === item}
              className={cn(
                "rounded-md px-2.5 py-1 text-xs font-black tracking-wide transition-colors",
                quality === item
                  ? "bg-white text-black"
                  : "bg-white/[0.08] text-white/60 hover:bg-white/15 hover:text-white",
              )}
            >
              {item}
            </button>
          ))}
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            aria-label="Close player"
            className="grid h-8 w-8 place-items-center rounded-md bg-white/[0.08] text-white/70 transition-colors hover:bg-white/15 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="relative aspect-video w-full overflow-hidden rounded-xl border border-white/[0.08] bg-black">
          {url ? (
            <iframe
              key={url}
              src={url}
              title={`${stream.name} live stream`}
              className="absolute inset-0 block h-full w-full border-0"
              scrolling="no"
              allow="autoplay; fullscreen; picture-in-picture"
              allowFullScreen
              frameBorder={0}
              onLoad={() => setLoaded(true)}
            />
          ) : null}
          {!url ? (
            <div className="absolute inset-0 grid place-items-center px-6 text-center text-sm text-white/60">
              This stream hasn&apos;t come up yet. It will start on its own at kickoff.
            </div>
          ) : null}
          {url && !loaded ? (
            <div className="pointer-events-none absolute inset-0 grid place-items-center">
              <span className="h-11 w-11 animate-spin rounded-full border-2 border-white/15 border-t-[#e50914]" />
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
