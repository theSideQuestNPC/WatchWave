import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { Loader2, X, FileDown, Copy, ArrowDown, ArrowUp, ChevronDown } from "lucide-react";
import {
  dedupeResults,
  isExpired,
  isTransportError,
  qualityKeyOf,
  qualityRankOf,
  sizeBytesOf,
  sortDirect,
  sortDirectBy,
  splitLabel,
  type DirectPayload,
  type DirectResult,
  type DirectSortMode,
} from "@/lib/directLinks";
import { parseReleaseLanguages } from "@/lib/releaseLanguages";
import { formatReleaseTags, parseReleaseTags } from "@/lib/releaseTags";
import { TechTags } from "@/components/TechTags";
import { normalizeTitle } from "@/lib/directQuery";
import { notify } from "@/lib/notify";
import {
  clearMiss,
  directKey,
  readDirect,
  readMiss,
  writeDirect,
  writeMiss,
  type DirectSource as StoreDirectSource,
} from "@/lib/directStore";

// Unified download list that combines all sources. Kept at module scope so the
// fetch effect below depends on data, not on a freshly built array.
const SOURCES: StoreDirectSource[] = [
  "streamrip",
  "vidrift",
  "vidvault",
  "vidsrcparty",
  "khdhub",
  // hdhub4u is disabled, not removed: the provider (src/lib/hdhub4u.ts) and its
  // /api/hdhub4u route stay wired and untouched. Adding "hdhub4u" back to this
  // list is the whole switch.
  "animeflix",
];
/** One dead source never holds the list open longer than this. */
const SOURCE_TIMEOUT_MS = 25_000;

const SIZE_FILTERS = [
  { id: "any", label: "Any size", min: 0, max: Infinity },
  { id: "huge", label: "10 GB+", min: 10, max: Infinity },
  { id: "large", label: "3–10 GB", min: 3, max: 10 },
  { id: "medium", label: "0.5–3 GB", min: 0.5, max: 3 },
  { id: "small", label: "Under 500 MB", min: 0, max: 0.5 },
] as const;

const SORT_MODES: { id: DirectSortMode; label: string }[] = [
  { id: "best", label: "Best first" },
  { id: "quality", label: "Sort: quality" },
  { id: "size", label: "Sort: size" },
  { id: "type", label: "Sort: type" },
];

const qualityLabel = (key: string) => (key === "2160p" ? "4K" : key);

function startDirectDownload(url: string, filename: string) {
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.rel = "noopener noreferrer";
  anchor.style.display = "none";
  document.body.appendChild(anchor);
  try {
    anchor.click();
  } catch (error) {
    notify.error("Couldn't start this download.", error);
  } finally {
    anchor.remove();
  }
}

async function copyDirectLink(url: string) {
  try {
    await navigator.clipboard.writeText(url);
    notify.success("Download link copied");
  } catch (error) {
    notify.error("Couldn't copy the download link.", error);
  }
}

// Nothing inside the download modal may draw a border, outline or focus ring.
const noRing =
  "border-0 outline-none ring-0 shadow-none focus:outline-none focus:ring-0 focus:shadow-none focus-visible:outline-none focus-visible:ring-0 focus-visible:shadow-none";

const selectClass = `w-full bg-[#1d1d1d] text-white text-[16px] font-bold rounded-md px-3.5 py-2.5 hover:bg-[#252525] transition-colors ${noRing}`;

// Quality pills: fixed width so they NEVER change size when selected
const qualityPillClass = `flex items-center justify-center gap-1.5 rounded-md w-[72px] h-[34px] text-[14px] font-bold transition-colors ${noRing}`;

// Quality chip in rows: same white chip as the tech tags, but larger than them
// and with a fixed minimum width so 4K / 1080p / 720p never shift the text that
// follows it.
const rowQualityClass =
  "inline-flex shrink-0 items-center justify-center rounded-[2px] bg-white px-[6px] py-[5px] min-w-[54px] text-[0.7rem] sm:px-[10px] sm:py-[6px] sm:min-w-[80px] sm:text-[0.82rem] font-black uppercase leading-none tracking-tight text-black";

// Custom dropdown component to replace native <select>
function CustomDropdown<T extends string>({
  value,
  options,
  onChange,
  ariaLabel,
  className,
}: {
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
  ariaLabel: string;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (triggerRef.current?.contains(event.target as Node)) return;
      if (menuRef.current?.contains(event.target as Node)) return;
      setOpen(false);
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  return (
    <div
      className="relative min-w-0 flex-1"
      role="combobox"
      aria-expanded={open}
      aria-label={ariaLabel}
    >
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen(!open)}
        className={`${selectClass} ${className ?? ""} flex items-center justify-between gap-2 pr-14`}
        aria-haspopup="listbox"
      >
        <span className="truncate">{options.find((o) => o.value === value)?.label ?? value}</span>
        <ChevronDown size={16} className="shrink-0 text-neutral-500" />
      </button>
      {open && (
        <div
          ref={menuRef}
          className="absolute z-50 mt-1 w-full rounded-md bg-[#1d1d1d] overflow-hidden shadow-2xl"
          role="listbox"
        >
          {options.map((option) => (
            <button
              key={option.value}
              type="button"
              onClick={() => {
                onChange(option.value);
                setOpen(false);
              }}
              role="option"
              aria-selected={option.value === value}
              className={`w-full px-3.5 py-2 text-[16px] font-bold text-left transition-colors ${
                option.value === value ? "bg-white text-black" : "text-white hover:bg-[#2a2a2a]"
              }`}
            >
              {option.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

type UnifiedDownloadProps = {
  mediaType: "movie" | "tv" | "anime";
  tmdbId?: number | string;
  animeId?: number | string;
  imdbId?: string;
  title: string;
  season?: number;
  episode?: number;
};

function UnifiedDownloads({
  mediaType,
  tmdbId,
  animeId,
  imdbId,
  title,
  season,
  episode,
}: UnifiedDownloadProps) {
  const [state, setState] = useState<{ rows: DirectResult[]; pending: number }>({
    rows: [],
    pending: SOURCES.length,
  });
  const { pending } = state;
  // A payload cached before dedupe existed (or two sources naming one object)
  // still has to render once: dedupe before the chips and counts are derived.
  const rows = useMemo(() => dedupeResults(state.rows), [state.rows]);

  const [quality, setQuality] = useState("all");
  const [sizeFilter, setSizeFilter] = useState<string>("any");
  const [kind, setKind] = useState("any");
  const [sortMode, setSortMode] = useState<DirectSortMode>("best");
  const [ascending, setAscending] = useState(false);

  // Filters are derived from what actually arrived, so no chip can be empty.
  const qualities = useMemo(() => {
    const present = new Map<string, number>();
    for (const row of rows) {
      const key = qualityKeyOf(row.label);
      if (key) present.set(key, Math.max(present.get(key) ?? 0, qualityRankOf(row.label)));
    }
    return [...present.entries()].sort((a, b) => b[1] - a[1]).map(([key]) => key);
  }, [rows]);

  const kinds = useMemo(
    () => [...new Set(rows.map((row) => row.kind.toLowerCase()).filter(Boolean))].sort(),
    [rows],
  );

  const visible = useMemo(() => {
    if (rows.length === 0) return [];
    const range = SIZE_FILTERS.find((item) => item.id === sizeFilter) ?? SIZE_FILTERS[0];
    const filtered = rows.filter((row) => {
      if (quality !== "all" && qualityKeyOf(row.label) !== quality) return false;
      if (kind !== "any" && row.kind.toLowerCase() !== kind) return false;
      if (range.id !== "any") {
        const gb = sizeBytesOf(row.label) / (1 << 30);
        if (gb < range.min || gb >= range.max) return false;
      }
      return true;
    });
    return sortDirectBy(filtered, sortMode, ascending);
  }, [rows, quality, kind, sizeFilter, sortMode, ascending]);

  // Size filter options for custom dropdown
  const sizeFilterOptions = useMemo(
    () => SIZE_FILTERS.map((item) => ({ value: item.id, label: item.label })),
    [],
  );

  // Kind filter options for custom dropdown
  const kindOptions = useMemo(
    () => [
      { value: "any", label: "Any type" },
      ...kinds.map((item) => ({ value: item, label: item.toUpperCase() })),
    ],
    [kinds],
  );

  // Sort mode options for custom dropdown
  const sortModeOptions = useMemo(
    () => SORT_MODES.map((item) => ({ value: item.id, label: item.label })),
    [],
  );

  // A selected filter whose rows have all disappeared must not hide the list.
  useEffect(() => {
    if (quality !== "all" && !qualities.includes(quality)) setQuality("all");
    if (kind !== "any" && !kinds.includes(kind)) setKind("any");
  }, [qualities, kinds, quality, kind]);

  // "best" ignores direction, so reset the toggle so it does not linger in a
  // state that looks wrong the moment the user switches modes.
  useEffect(() => {
    if (sortMode !== "best") return;
    setAscending(false);
  }, [sortMode]);

  useEffect(() => {
    const id = tmdbId ?? animeId ?? imdbId;
    if (id === undefined || id === null || id === "") {
      setState({ rows: [], pending: 0 });
      return;
    }

    const keys = SOURCES.map((source) => directKey(source, mediaType, id, season, episode));

    // Cached rows paint immediately; only the sources without a cache are
    // fetched. Sources stream in one by one as each one answers.
    const cachedRows: DirectResult[] = [];
    const missing: StoreDirectSource[] = [];
    const seen = new Set<string>();
    SOURCES.forEach((source, index) => {
      const cached = readDirect(keys[index]);
      if (!cached || cached.results.length === 0) {
        // A source that answered "nothing" a moment ago is not asked again.
        if (!readMiss(keys[index])) missing.push(source);
        return;
      }
      for (const row of cached.results) {
        if (seen.has(row.url)) continue;
        seen.add(row.url);
        cachedRows.push(row);
      }
    });

    setState({ rows: sortDirect(cachedRows), pending: missing.length });
    if (missing.length === 0) return;

    let cancelled = false;
    const controllers: AbortController[] = [];

    const append = (incoming: DirectResult[]) => {
      setState((prev) => {
        const urls = new Set(prev.rows.map((row) => row.url));
        const added = incoming.filter((row) => !urls.has(row.url));
        if (added.length === 0) return prev;
        return { ...prev, rows: sortDirect([...prev.rows, ...added]) };
      });
    };

    for (const source of missing) {
      const key = directKey(source, mediaType, id, season, episode);
      const params = new URLSearchParams({ type: mediaType, id: String(id) });
      if (season) params.set("season", String(season));
      if (episode) params.set("episode", String(episode));
      // The title travels alone: season/episode are their own params, and a
      // glued-on ":1" used to be sent as part of the name.
      const cleanTitle = normalizeTitle(title);
      if (cleanTitle) params.set("title", cleanTitle);

      const controller = new AbortController();
      controllers.push(controller);
      const timer = window.setTimeout(() => controller.abort(), SOURCE_TIMEOUT_MS);

      void (async () => {
        try {
          const res = await fetch(`/api/${source}?${params.toString()}`, {
            signal: controller.signal,
          });
          // Read the body once: `res.json()` consumes it, so cloning afterwards
          // used to throw and swallow the failure before it was logged.
          const raw = await res.text().catch(() => "");
          let data: (DirectPayload & { cached?: boolean }) | null = null;
          try {
            data = raw ? (JSON.parse(raw) as DirectPayload & { cached?: boolean }) : null;
          } catch {
            data = null;
          }
          if (!res.ok) {
            // The route logs `issues[0]` server-side; keep a short body here too
            // instead of failing silently.
            console.error(`[downloads] ${source} ${res.status}`, raw.slice(0, 300));
          }
          if (cancelled) return;
          if (!data?.results?.length) {
            // A source that answered "nothing here" — even the two older ones
            // that still say it with a 422 — is a catalogue miss, not a broken
            // source: remember it so reopening the modal does not scrape again.
            // A 502 (timeout, throttle) is never cached as a miss.
            const catalogueMiss =
              data?.state === "empty" || (res.status === 422 && !isTransportError(data?.error));
            if (res.ok || catalogueMiss) writeMiss(key);
            return;
          }

          const live = data.results.filter((row) => !isExpired(row));
          if (live.length === 0) {
            writeMiss(key);
            return;
          }
          clearMiss(key);
          writeDirect(key, source, String(id), mediaType, { ...data, results: live });
          append(live);
        } catch {
          // A dead source must not take the working ones down with it.
        } finally {
          window.clearTimeout(timer);
          if (!cancelled) {
            setState((prev) => ({ ...prev, pending: Math.max(0, prev.pending - 1) }));
          }
        }
      })();
    }

    return () => {
      cancelled = true;
      for (const controller of controllers) controller.abort();
    };
  }, [mediaType, tmdbId, animeId, imdbId, season, episode, title]);

  if (rows.length === 0 && pending > 0) {
    return (
      <div className="flex items-center gap-2 px-4 py-2 text-white text-[15px] font-medium">
        <Loader2 size={16} className="animate-spin" /> Checking mirrors…
      </div>
    );
  }

  if (rows.length === 0) {
    return <div className="px-4 py-2 text-neutral-400 text-[13px]">No files yet</div>;
  }

  return (
    <div>
      <div className="flex flex-wrap items-center gap-1">
        {qualities.length > 0 && (
          <button
            type="button"
            onClick={() => setQuality("all")}
            className={`${qualityPillClass} ${
              quality === "all"
                ? "bg-white text-black"
                : "bg-[#1d1d1d] text-white hover:bg-[#252525]"
            }`}
          >
            <span>All</span>
            <span className="text-[13px] font-semibold text-neutral-400">{rows.length}</span>
          </button>
        )}
        {qualities.map((key) => (
          <button
            key={key}
            type="button"
            onClick={() => setQuality(key)}
            className={`${qualityPillClass} ${
              quality === key ? "bg-white text-black" : "bg-[#1d1d1d] text-white hover:bg-[#252525]"
            }`}
          >
            <span>{qualityLabel(key)}</span>
            <span className="text-[13px] font-semibold text-neutral-400">
              {rows.filter((row) => qualityKeyOf(row.label) === key).length}
            </span>
          </button>
        ))}
      </div>

      <div className="flex items-center gap-2 pt-1 pb-2">
        <CustomDropdown
          value={sizeFilter}
          options={sizeFilterOptions}
          onChange={setSizeFilter}
          ariaLabel="Filter by size"
        />

        <CustomDropdown
          value={kind}
          options={kindOptions}
          onChange={setKind}
          ariaLabel="Filter by type"
        />

        <CustomDropdown
          value={sortMode}
          options={sortModeOptions}
          onChange={setSortMode}
          ariaLabel="Sort"
        />

        {sortMode !== "best" && (
          <button
            type="button"
            onClick={() => setAscending((prev) => !prev)}
            aria-label={
              ascending ? "Ascending — click for descending" : "Descending — click for ascending"
            }
            title={ascending ? "Ascending" : "Descending"}
            className={`shrink-0 rounded-md bg-[#1d1d1d] text-white p-2.5 transition hover:bg-[#252525] ${noRing}`}
          >
            {ascending ? <ArrowUp size={16} /> : <ArrowDown size={16} />}
          </button>
        )}
      </div>

      {visible.length === 0 && (
        <div className="py-2 text-neutral-400 text-[14px]">No links match these filters</div>
      )}

      {visible.map((result) => {
        const label = splitLabel(result.label);
        const fileType = result.kind.toUpperCase();
        const vidriftMeta = result as unknown as {
          show_title?: string;
          episode_title?: string;
          season?: number;
          episode?: number;
          episode_match?: string;
        };
        const isMismatch = vidriftMeta.episode_match === "mismatch";
        const showLine =
          vidriftMeta.show_title || vidriftMeta.episode_title
            ? [
                vidriftMeta.show_title,
                vidriftMeta.season && vidriftMeta.episode
                  ? `S${vidriftMeta.season}E${vidriftMeta.episode}`
                  : null,
                vidriftMeta.episode_title,
              ]
                .filter(Boolean)
                .join(" · ")
            : "";
        const episodeLabel = episode ? `S${season || 1}-E${episode}` : "";
        // Quality is its own chip up front; provider/host tags stay hidden.
        // The size gets its own element instead of sitting inside the
        // truncating text line, where it was the first thing chopped once the
        // audio/subs chips and a long episode marker arrived.
        const sizeText = label.size;
        const labelParts = [fileType, episodeLabel].filter(Boolean);

        // Audio tracks and subtitles the release name advertises. The scraper
        // already read them; older cached rows fall back to their own name.
        const parsed = parseReleaseLanguages(result.filename ?? "", result.label);
        const audioLangs = result.audio?.length ? result.audio : parsed.audio;
        const subLangs = result.subs?.length ? result.subs : parsed.subtitles;
        // HDR / codec / audio format / bitrate the release name advertises.
        // `tech` is typed as `string[] | undefined`, but a few sources return a
        // bare string (e.g. "WEB-DL"). Coerce to an array so `.join` never throws.
        const rawTech = result.tech;
        const techTags =
          rawTech && typeof rawTech.length === "number"
            ? Array.isArray(rawTech)
              ? rawTech
              : [rawTech]
            : formatReleaseTags(parseReleaseTags(result.filename ?? "", result.label));

        return (
          <div
            key={result.url}
            role="group"
            className={`group flex items-center gap-1 rounded-lg px-2 py-1.5 transition hover:bg-neutral-800/80 ${isMismatch ? "bg-amber-950/40 ring-1 ring-amber-700/40" : ""}`}
          >
            <button
              type="button"
              onClick={() => startDirectDownload(result.url, result.filename ?? "")}
              aria-label={`Download ${result.filename || label.host || "file"}`}
              className="flex min-w-0 flex-1 items-center justify-between gap-2.5 text-left"
            >
              {/* The quality chip sits outside the two text lines and is centred
                  against the whole row, so the tech line can't push it up. */}
              {label.quality && (
                <span className="flex shrink-0 self-stretch items-center">
                  <span className={rowQualityClass}>{qualityLabel(label.quality)}</span>
                </span>
              )}
              <span className="flex min-w-0 flex-1 flex-col gap-1 overflow-hidden">
                <span className="flex min-w-0 items-center gap-2 overflow-hidden">
                  <span className="block truncate text-[16px] font-semibold text-white">
                    {labelParts.join(" · ")}
                  </span>
                  {sizeText && (
                    <span className="shrink-0 whitespace-nowrap text-[15px] font-semibold text-neutral-300">
                      {sizeText}
                    </span>
                  )}
                </span>
                {(audioLangs.length > 0 || subLangs.length > 0) && (
                  <span className="flex min-w-0 items-center gap-1.5 overflow-hidden text-[11px] font-medium text-neutral-400">
                    {audioLangs.length > 0 && (
                      <span className="min-w-0 max-w-[190px] truncate whitespace-nowrap rounded bg-neutral-800 px-1.5 py-0.5">
                        {audioLangs.join(" + ")}
                      </span>
                    )}
                    {subLangs.length > 0 && (
                      <span className="min-w-0 max-w-[150px] truncate whitespace-nowrap rounded bg-neutral-800 px-1.5 py-0.5">
                        Subs: {subLangs.join(" + ")}
                      </span>
                    )}
                  </span>
                )}
                {techTags.length > 0 && (
                  <div className="min-w-0 overflow-hidden" title={techTags.join(" · ")}>
                    <TechTags
                      tags={techTags}
                      className="text-[11px] font-medium leading-none text-white"
                    />
                  </div>
                )}
                {showLine && (
                  <div className="min-w-0 truncate text-[11px] text-neutral-400">{showLine}</div>
                )}
                {isMismatch && (
                  <div className="min-w-0 truncate text-[11px] font-medium text-amber-400">
                    filename names a different episode — labelled as requested
                  </div>
                )}
              </span>
              <FileDown size={20} className="shrink-0 text-white" />
            </button>
            <button
              type="button"
              onClick={() => void copyDirectLink(result.url)}
              aria-label="Copy download link"
              title="Copy download link"
              className={`grid h-9 w-9 shrink-0 place-items-center rounded-md text-neutral-300 transition hover:bg-white/10 hover:text-white ${noRing}`}
            >
              <Copy size={17} aria-hidden="true" />
            </button>
          </div>
        );
      })}
      {pending > 0 && (
        <div className="flex items-center gap-2 py-1.5 text-neutral-500 text-[13px]">
          <Loader2 size={12} className="animate-spin" /> Loading more…
        </div>
      )}
    </div>
  );
}

function MarqueeText({
  text,
  className,
  title,
}: {
  text: string;
  className?: string;
  title?: string;
}) {
  const wrapRef = useRef<HTMLSpanElement>(null);
  const innerRef = useRef<HTMLSpanElement>(null);
  const [overflowPx, setOverflowPx] = useState(0);

  useLayoutEffect(() => {
    const wrap = wrapRef.current;
    const inner = innerRef.current;
    if (!wrap || !inner) return;

    const measure = () => {
      setOverflowPx(Math.max(0, inner.scrollWidth - wrap.clientWidth));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(wrap);
    ro.observe(inner);
    return () => ro.disconnect();
  }, [text]);

  // Slow scroll (~28px/s), but starts the moment you hover (no lead-in pause).
  const duration = Math.max(6, overflowPx / 28);
  const innerStyle: CSSProperties | undefined =
    overflowPx > 0
      ? ({
          ["--marquee-overflow"]: `${overflowPx}px`,
          ["--marquee-duration"]: `${duration}s`,
        } as CSSProperties)
      : undefined;

  return (
    <span ref={wrapRef} className={`block overflow-hidden whitespace-nowrap ${className ?? ""}`}>
      <span
        ref={innerRef}
        className={overflowPx > 0 ? "torrent-marquee-inner" : "inline-block whitespace-nowrap"}
        style={innerStyle}
        title={title ?? text}
      >
        {text}
      </span>
    </span>
  );
}

export type DownloadModalProps = {
  open: boolean;
  onClose: () => void;
  mediaType: "movie" | "tv" | "anime";
  tmdbId?: number | string;
  animeId?: number | string;
  imdbId?: string;
  title: string;
  season?: number;
  episode?: number;
};

function pad(n: number) {
  return String(n).padStart(2, "0");
}

export function DownloadModal({
  open,
  onClose,
  mediaType,
  tmdbId,
  animeId,
  imdbId,
  title,
  season,
  episode,
}: DownloadModalProps) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open || !mounted || typeof document === "undefined" || !document.body) return null;

  // A caller can hand us a title with a season marker glued on ("Clayface:1").
  // The season and episode travel as their own params, so the marker is dropped
  // once here and the clean title is what the panel shows and what
  // UnifiedDownloads sends to /api/<source>.
  const cleanTitle = normalizeTitle(title) || title;
  const headerLabel =
    season && episode ? `${cleanTitle} S${pad(season)} E${pad(episode)}` : cleanTitle;

  return createPortal(
    <div
      className="fixed inset-0 z-[9999] grid place-items-center bg-black/80 p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Download options"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg bg-neutral-900 rounded-2xl shadow-2xl overflow-hidden flex flex-col"
        style={{ maxHeight: "88vh" }}
      >
        <div className="flex items-start gap-3 px-5 pt-5 pb-2">
          <div className="min-w-0 flex-1">
            <p className="text-[13px] tracking-wide text-neutral-400 font-medium">
              Download Options
            </p>
            <h2 className="group text-2xl font-semibold text-white mt-1">
              <MarqueeText text={headerLabel} />
            </h2>
          </div>
          <button
            onClick={onClose}
            aria-label="Close"
            className="text-neutral-400 hover:text-white transition shrink-0 p-2 hover:bg-white/10 rounded-full"
          >
            <X size={24} />
          </button>
        </div>

        <div className="px-5 pb-5 pt-1 overflow-y-auto" style={{ maxHeight: "calc(88vh - 96px)" }}>
          <p className="mb-3 rounded-lg border border-border bg-muted/40 p-3 text-xs leading-relaxed text-muted-foreground">
            Files come from external providers. WatchWave does not own, host, store, supply or
            distribute these media files. Only download content you are legally authorised to access.
            Provider terms and privacy policies apply; liability limits are subject to applicable law.
          </p>
          <UnifiedDownloads
            mediaType={mediaType}
            tmdbId={tmdbId}
            animeId={animeId}
            imdbId={imdbId}
            title={cleanTitle}
            season={season}
            episode={episode}
          />
        </div>
      </div>
    </div>,
    document.body,
  );
}
