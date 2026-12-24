// =============================================================
// SearchFilterBar.tsx — Netflix-grade horizontal filter bar
// + mobile bottom-sheet & active filter chips.
// =============================================================

import { createContext, useContext, useEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronDown, SlidersHorizontal, X } from "lucide-react";
import {
  activeChips,
  activeCount,
  CURRENT_YEAR,
  DECADES,
  DEFAULT_FILTERS,
  genresFor,
  MATURITY_OPTIONS,
  NETWORK_OPTIONS,
  RATING_STEPS,
  SORT_OPTIONS,
  studiosFor,
  type Filters,
  type MediaTab,
} from "@/lib/searchFilters";

const TABS: { label: string; value: MediaTab }[] = [
  { label: "All", value: "all" },
  { label: "Movies", value: "movies" },
  { label: "TV Shows", value: "tv" },
  { label: "Anime", value: "anime" },
];

/** true when rendered inside the mobile bottom sheet → render panels inline. */
const InSheet = createContext(false);

const dropdownPanelStyle =
  "absolute top-full left-0 mt-2 z-50 w-64 max-h-80 overflow-y-auto rounded-md border border-zinc-800 bg-[#141414] shadow-2xl p-2 text-zinc-200";

const inlinePanelStyle =
  "mt-2 w-full max-h-64 overflow-y-auto rounded-md border border-zinc-800 bg-black/60 p-2 text-zinc-200";

function Dropdown({
  label,
  active,
  children,
  variant = "default",
  icon,
}: {
  label: string;
  active?: boolean;
  children: React.ReactNode;
  /** "pill" is a standalone round icon button, for placing next to a search bar. */
  variant?: "default" | "pill";
  icon?: React.ReactNode;
}) {
  const inSheet = useContext(InSheet);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open || inSheet) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open, inSheet]);

  if (variant === "pill") {
    return (
      <div ref={ref} className="relative inline-block shrink-0">
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-label={label}
          aria-expanded={open}
          className={`grid h-12 w-12 place-items-center rounded-full transition-colors ${
            active ? "bg-white text-black" : "text-white hover:brightness-110"
          }`}
          style={!active ? { background: "rgba(78,78,78,0.94)" } : undefined}
        >
          {icon}
        </button>
        {open && (
          <div className="absolute right-0 top-full z-50 mt-2 w-64 max-h-80 overflow-y-auto rounded-md border border-zinc-800 bg-[#141414] p-2 text-zinc-200 shadow-2xl">
            {children}
          </div>
        )}
      </div>
    );
  }

  return (
    <div ref={ref} className={inSheet ? "w-full" : "relative inline-block text-left"}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className={`flex items-center gap-1.5 rounded border px-3 py-2 text-xs font-semibold tracking-wide transition-colors ${
          inSheet ? "w-full justify-between" : ""
        } ${
          active
            ? "border-white bg-white text-black"
            : "border-zinc-700 bg-black/60 text-zinc-300 hover:border-zinc-500 hover:bg-black/90 hover:text-white"
        }`}
      >
        <span>{label}</span>
        <ChevronDown
          size={14}
          className={`transition-transform duration-200 ${open ? "rotate-180" : ""}`}
        />
      </button>
      {open && <div className={inSheet ? inlinePanelStyle : dropdownPanelStyle}>{children}</div>}
    </div>
  );
}

function OptionRow({
  label,
  selected,
  onClick,
}: {
  label: string;
  selected: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex w-full items-center justify-between gap-2 rounded px-2.5 py-2 text-left text-xs font-medium transition-colors ${
        selected
          ? "bg-zinc-800 text-white font-bold"
          : "text-zinc-400 hover:bg-zinc-800/60 hover:text-zinc-200"
      }`}
    >
      <span className="truncate">{label}</span>
      {selected && <Check size={14} className="shrink-0 text-[#E50914]" />}
    </button>
  );
}

type ControlsProps = {
  filters: Filters;
  onChange: (next: Filters) => void;
};

function GenreOptions({ filters, onChange }: ControlsProps) {
  const options = useMemo(() => genresFor(filters.tab), [filters.tab]);
  const toggle = (g: string) =>
    onChange({
      ...filters,
      genres: filters.genres.includes(g)
        ? filters.genres.filter((x) => x !== g)
        : [...filters.genres, g],
    });

  return (
    <>
      {options.map((g) => (
        <OptionRow key={g} label={g} selected={filters.genres.includes(g)} onClick={() => toggle(g)} />
      ))}
    </>
  );
}

function GenreMenu(props: ControlsProps) {
  const { filters } = props;
  return (
    <Dropdown
      label={filters.genres.length ? `Genres (${filters.genres.length})` : "Genres"}
      active={filters.genres.length > 0}
    >
      <GenreOptions {...props} />
    </Dropdown>
  );
}

function YearMenu({ filters, onChange }: ControlsProps) {
  const active = filters.yearFrom != null || filters.yearTo != null;
  return (
    <Dropdown
      label={active ? `${filters.yearFrom ?? "…"}–${filters.yearTo ?? "…"}` : "Year"}
      active={active}
    >
      {DECADES.map((d) => (
        <OptionRow
          key={d.label}
          label={d.label}
          selected={filters.yearFrom === d.from && filters.yearTo === d.to}
          onClick={() => onChange({ ...filters, yearFrom: d.from, yearTo: d.to })}
        />
      ))}
      <div className="mt-2 border-t border-zinc-800 pt-2">
        <p className="px-2.5 pb-2 text-[10px] font-bold tracking-wider text-zinc-500">
          Custom Range
        </p>
        <div className="flex items-center gap-2 px-2.5">
          <input
            type="number"
            inputMode="numeric"
            placeholder="From"
            min={1900}
            max={CURRENT_YEAR + 5}
            value={filters.yearFrom ?? ""}
            onChange={(e) =>
              onChange({
                ...filters,
                yearFrom: e.target.value !== "" ? Number(e.target.value) : null,
              })
            }
            className="w-full rounded border border-zinc-700 bg-zinc-900 px-2 py-1 text-xs text-white outline-none focus:border-zinc-500"
          />
          <span className="text-zinc-500">–</span>
          <input
            type="number"
            inputMode="numeric"
            placeholder="To"
            min={1900}
            max={CURRENT_YEAR + 5}
            value={filters.yearTo ?? ""}
            onChange={(e) =>
              onChange({
                ...filters,
                yearTo: e.target.value !== "" ? Number(e.target.value) : null,
              })
            }
            className="w-full rounded border border-zinc-700 bg-zinc-900 px-2 py-1 text-xs text-white outline-none focus:border-zinc-500"
          />
        </div>
      </div>
    </Dropdown>
  );
}

function StudioOptions({ filters, onChange }: ControlsProps) {
  const [q, setQ] = useState("");
  const options = useMemo(() => {
    const all = studiosFor(filters.tab);
    const needle = q.trim().toLowerCase();
    return needle ? all.filter((s) => s.toLowerCase().includes(needle)) : all;
  }, [filters.tab, q]);

  const toggle = (s: string) =>
    onChange({
      ...filters,
      studios: filters.studios.includes(s)
        ? filters.studios.filter((x) => x !== s)
        : [...filters.studios, s],
    });

  return (
    <>
      <input
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="Search studios…"
        className="mb-2 w-full rounded border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-xs text-white outline-none placeholder:text-zinc-600 focus:border-zinc-500"
      />
      {options.length === 0 && (
        <p className="px-2.5 py-2 text-xs text-zinc-500">No matches found</p>
      )}
      {options.map((s) => (
        <OptionRow key={s} label={s} selected={filters.studios.includes(s)} onClick={() => toggle(s)} />
      ))}
      {q.trim().length > 1 && !options.includes(q.trim()) && (
        <OptionRow
          label={`Use "${q.trim()}"`}
          selected={filters.studios.includes(q.trim())}
          onClick={() => toggle(q.trim())}
        />
      )}
    </>
  );
}

function StudioMenu(props: ControlsProps) {
  const { filters } = props;
  return (
    <Dropdown
      label={filters.studios.length ? `Studios (${filters.studios.length})` : "Studios"}
      active={filters.studios.length > 0}
    >
      <StudioOptions {...props} />
    </Dropdown>
  );
}

function NetworkOptions({ filters, onChange }: ControlsProps) {
  const toggle = (n: string) =>
    onChange({
      ...filters,
      networks: filters.networks.includes(n)
        ? filters.networks.filter((x) => x !== n)
        : [...filters.networks, n],
    });

  return (
    <>
      {NETWORK_OPTIONS.map((n) => (
        <OptionRow key={n} label={n} selected={filters.networks.includes(n)} onClick={() => toggle(n)} />
      ))}
    </>
  );
}

export function NetworkMenu({
  filters,
  onChange,
  variant,
  icon,
}: ControlsProps & { variant?: "default" | "pill"; icon?: React.ReactNode }) {
  return (
    <Dropdown
      label={filters.networks.length ? `Where to Watch (${filters.networks.length})` : "Where to Watch"}
      active={filters.networks.length > 0}
      variant={variant}
      icon={icon}
    >
      <NetworkOptions filters={filters} onChange={onChange} />
    </Dropdown>
  );
}

function RatingOptions({ filters, onChange }: ControlsProps) {
  return (
    <>
      {RATING_STEPS.map((r) => (
        <OptionRow
          key={r.value}
          label={r.label}
          selected={filters.minRating === r.value}
          onClick={() => onChange({ ...filters, minRating: r.value })}
        />
      ))}
      <div className="mt-2 border-t border-zinc-800 px-2.5 pt-3">
        <input
          type="range"
          min={0}
          max={10}
          step={0.5}
          value={filters.minRating}
          onChange={(e) => onChange({ ...filters, minRating: Number(e.target.value) })}
          className="w-full accent-[#E50914] cursor-pointer"
        />
        <p className="pt-1.5 text-[11px] text-zinc-400">
          Minimum score: <span className="font-bold text-white">{filters.minRating.toFixed(1)}</span>
        </p>
      </div>
    </>
  );
}

function RatingMenu(props: ControlsProps) {
  const { filters } = props;
  return (
    <Dropdown
      label={filters.minRating > 0 ? `${filters.minRating.toFixed(1)}+ Rating` : "Rating"}
      active={filters.minRating > 0}
    >
      <RatingOptions {...props} />
    </Dropdown>
  );
}

function MaturityOptions({ filters, onChange }: ControlsProps) {
  return (
    <>
      {MATURITY_OPTIONS.map((m) => (
        <OptionRow
          key={m.value}
          label={m.label}
          selected={filters.maturity === m.value}
          onClick={() => onChange({ ...filters, maturity: m.value })}
        />
      ))}
    </>
  );
}

function MaturityMenu(props: ControlsProps) {
  return (
    <Dropdown label="Maturity" active={props.filters.maturity !== "all"}>
      <MaturityOptions {...props} />
    </Dropdown>
  );
}

function SortOptions({ filters, onChange }: ControlsProps) {
  return (
    <>
      {SORT_OPTIONS.map((s) => (
        <OptionRow
          key={s.value}
          label={s.label}
          selected={filters.sort === s.value}
          onClick={() => onChange({ ...filters, sort: s.value })}
        />
      ))}
    </>
  );
}

function SortMenu(props: ControlsProps) {
  const { filters } = props;
  return (
    <Dropdown
      label={SORT_OPTIONS.find((s) => s.value === filters.sort)?.label ?? "Sort"}
      active={filters.sort !== "relevance"}
    >
      <SortOptions {...props} />
    </Dropdown>
  );
}

function TabOptions({ filters, onChange }: ControlsProps) {
  return (
    <>
      {TABS.map((t) => (
        <OptionRow
          key={t.value}
          label={t.label}
          selected={filters.tab === t.value}
          onClick={() => onChange({ ...filters, tab: t.value, genres: [], studios: [] })}
        />
      ))}
    </>
  );
}

function TabPills({ filters, onChange }: ControlsProps) {
  return (
    <div className="flex items-center space-x-1 border-r border-zinc-800 pr-3 mr-1">
      {TABS.map((t) => (
        <button
          key={t.value}
          type="button"
          onClick={() => onChange({ ...filters, tab: t.value, genres: [], studios: [] })}
          className={`rounded px-2.5 py-1 text-[10px] font-semibold transition-colors ${
            filters.tab === t.value
              ? "bg-zinc-100 text-black font-bold border border-zinc-300"
              : "text-zinc-400 hover:text-white"
          }`}
        >
          {t.label}
        </button>
      ))}
    </div>
  );
}

const QUICK_GROUPS = [
  { key: "type", label: "Type" },
  { key: "networks", label: "Where to Watch" },
  { key: "genres", label: "Genres" },
  { key: "rating", label: "Rating" },
  { key: "studios", label: "Studios" },
  { key: "sort", label: "Sort" },
  { key: "maturity", label: "Maturity" },
] as const;
type QuickGroupKey = (typeof QUICK_GROUPS)[number]["key"];

function quickGroupActive(key: QuickGroupKey, filters: Filters): boolean {
  switch (key) {
    case "type":
      return filters.tab !== "all";
    case "networks":
      return filters.networks.length > 0;
    case "genres":
      return filters.genres.length > 0;
    case "rating":
      return filters.minRating > 0;
    case "studios":
      return filters.studios.length > 0;
    case "sort":
      return filters.sort !== "relevance";
    case "maturity":
      return filters.maturity !== "all";
  }
}

/** Resets one group's fields back to their defaults, leaving the rest alone. */
function clearedGroup(key: QuickGroupKey, filters: Filters): Filters {
  switch (key) {
    case "type":
      return { ...filters, tab: DEFAULT_FILTERS.tab, genres: [], studios: [] };
    case "networks":
      return { ...filters, networks: [] };
    case "genres":
      return { ...filters, genres: [] };
    case "rating":
      return { ...filters, minRating: DEFAULT_FILTERS.minRating };
    case "studios":
      return { ...filters, studios: [] };
    case "sort":
      return { ...filters, sort: DEFAULT_FILTERS.sort };
    case "maturity":
      return { ...filters, maturity: DEFAULT_FILTERS.maturity };
  }
}

/** The search bar's own pill background — reused so the quick-filter row and
 *  its flare-out panel read as one UI with the bar, not a separate widget. */
const SEARCH_BAR_BG = "rgba(78,78,78,0.94)";

/** Grouped filter pills for placing directly under a search bar: click a group
 *  and its options flare out to the right (below it on narrow screens, where
 *  there's no room to the side), no separate "more filters" dropdown mode. */
export function QuickFilterBar({ filters, onChange }: ControlsProps) {
  const [open, setOpen] = useState<QuickGroupKey | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const scrollerRef = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ left: false, right: false });

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(null);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  useEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;
    const update = () => {
      setEdges({
        left: el.scrollLeft > 2,
        right: el.scrollLeft + el.clientWidth < el.scrollWidth - 2,
      });
    };
    update();
    el.addEventListener("scroll", update, { passive: true });
    const resizeObserver = new ResizeObserver(update);
    resizeObserver.observe(el);
    return () => {
      el.removeEventListener("scroll", update);
      resizeObserver.disconnect();
    };
  }, []);

  return (
    <div ref={ref} className="relative">
      <div className="relative -mx-4 px-4">
        {edges.left && (
          <div className="pointer-events-none absolute inset-y-0 left-0 z-10 w-8 bg-gradient-to-r from-black/55 to-transparent backdrop-blur-[7px] [mask-image:linear-gradient(to_right,black,transparent)]" />
        )}
        {edges.right && (
          <div className="pointer-events-none absolute inset-y-0 right-0 z-10 w-8 bg-gradient-to-l from-black/55 to-transparent backdrop-blur-[7px] [mask-image:linear-gradient(to_left,black,transparent)]" />
        )}
        <div
          ref={scrollerRef}
          className="flex gap-2 overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          {QUICK_GROUPS.map((g) => {
            const hasSelection = quickGroupActive(g.key, filters);
            const active = hasSelection || open === g.key;
            return (
              <div key={g.key} className="relative shrink-0">
                <button
                  type="button"
                  onClick={() => setOpen((cur) => (cur === g.key ? null : g.key))}
                  aria-pressed={active}
                  aria-expanded={open === g.key}
                  className={`rounded-full py-1.5 text-[13px] font-semibold transition-colors ${
                    hasSelection ? "pl-3.5 pr-7" : "px-3.5"
                  } ${active ? "bg-white text-black" : "text-white hover:brightness-110"}`}
                  style={!active ? { background: SEARCH_BAR_BG } : undefined}
                >
                  {g.label}
                </button>
                {hasSelection && (
                  <button
                    type="button"
                    aria-label={`Clear ${g.label}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      onChange(clearedGroup(g.key, filters));
                    }}
                    className={`absolute right-1.5 top-1/2 grid h-4 w-4 -translate-y-1/2 place-items-center rounded-full transition-colors ${
                      active ? "text-black/60 hover:text-black" : "text-white/70 hover:text-white"
                    }`}
                  >
                    <X size={12} />
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </div>

      <div
        className={`max-h-80 overflow-y-auto rounded-2xl p-2 text-white shadow-xl transition-all duration-300 ease-out origin-top lg:absolute lg:left-full lg:top-0 lg:ml-2 lg:w-64 lg:origin-left ${
          open
            ? "mt-2 max-h-80 scale-100 opacity-100 lg:mt-0 lg:scale-x-100"
            : "pointer-events-none mt-0 max-h-0 scale-95 overflow-hidden p-0 opacity-0 lg:scale-x-0"
        }`}
        style={{ background: SEARCH_BAR_BG }}
      >
        {open === "type" && <TabOptions filters={filters} onChange={onChange} />}
        {open === "networks" && <NetworkOptions filters={filters} onChange={onChange} />}
        {open === "genres" && <GenreOptions filters={filters} onChange={onChange} />}
        {open === "rating" && <RatingOptions filters={filters} onChange={onChange} />}
        {open === "studios" && <StudioOptions filters={filters} onChange={onChange} />}
        {open === "sort" && <SortOptions filters={filters} onChange={onChange} />}
        {open === "maturity" && <MaturityOptions filters={filters} onChange={onChange} />}
      </div>
    </div>
  );
}

export function SearchFilterBar({
  filters,
  onChange,
  resultCount,
  loading,
}: {
  filters: Filters;
  onChange: (next: Filters) => void;
  resultCount: number;
  loading?: boolean;
}) {
  const [sheetOpen, setSheetOpen] = useState(false);
  const [moreFiltersOpen, setMoreFiltersOpen] = useState(false);
  const chips = activeChips(filters);
  const count = activeCount(filters);
  const advancedCount =
    filters.studios.length + filters.networks.length + (filters.maturity !== "all" ? 1 : 0);
  const reset = () => onChange({ ...DEFAULT_FILTERS });

  const controls = { filters, onChange };

  return (
    <div className="relative z-40 mb-6 w-full">
      {/* Desktop Netflix Header Bar */}
      <div className="hidden md:flex md:items-center md:justify-between border-b border-zinc-800 pb-4">
        <div className="flex flex-wrap items-center gap-2">
          <TabPills {...controls} />
          <GenreMenu {...controls} />
          <YearMenu {...controls} />
          <RatingMenu {...controls} />
          <SortMenu {...controls} />
          <button
            type="button"
            onClick={() => setMoreFiltersOpen((open) => !open)}
            aria-expanded={moreFiltersOpen}
            className={`flex items-center gap-1.5 rounded border px-3 py-2 text-xs font-semibold transition-colors ${
              advancedCount > 0
                ? "border-white bg-white text-black"
                : "border-zinc-700 bg-black/60 text-zinc-300 hover:border-zinc-500 hover:bg-black/90 hover:text-white"
            }`}
          >
            More filters{advancedCount > 0 ? ` (${advancedCount})` : ""}
            <ChevronDown
              size={14}
              className={`transition-transform duration-200 ${moreFiltersOpen ? "rotate-180" : ""}`}
            />
          </button>
          {moreFiltersOpen && (
            <div className="flex flex-wrap items-center gap-2">
              <NetworkMenu {...controls} />
              <StudioMenu {...controls} />
              <MaturityMenu {...controls} />
            </div>
          )}
        </div>

        <div className="flex items-center gap-4">
          <span className="text-xs font-medium text-zinc-400 tracking-wider">
            {loading ? "Loading..." : `${resultCount} ${resultCount === 1 ? "Result" : "Results"}`}
          </span>
          {count > 0 && (
            <button
              type="button"
              onClick={reset}
              className="text-xs font-semibold text-zinc-400 hover:text-white transition-colors underline underline-offset-4"
            >
              Reset All
            </button>
          )}
        </div>
      </div>

      {/* Mobile Bar Trigger */}
      <div className="flex items-center justify-between md:hidden border-b border-zinc-800 pb-3">
        <button
          type="button"
          onClick={() => setSheetOpen(true)}
          className="flex items-center gap-2 rounded border border-zinc-700 bg-black px-3 py-1.5 text-xs font-semibold text-white"
        >
          <SlidersHorizontal size={14} /> Filters
          {count > 0 && (
            <span className="flex h-4 w-4 items-center justify-center rounded-full bg-[#E50914] text-[10px] font-bold text-white">
              {count}
            </span>
          )}
        </button>
        <span className="text-xs text-zinc-400">
          {loading ? "Searching..." : `${resultCount} titles`}
        </span>
      </div>

      {/* Active Filter Chips */}
      {chips.length > 0 && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {chips.map((c) => (
            <button
              key={c.label}
              type="button"
              onClick={() => onChange(c.clear(filters))}
              className="inline-flex items-center gap-1.5 rounded-sm border border-zinc-700 bg-zinc-900/80 px-2.5 py-1 text-xs font-medium text-zinc-300 hover:border-zinc-500 hover:text-white transition-colors"
            >
              <span>{c.label}</span>
              <X size={12} className="text-zinc-500 hover:text-white" />
            </button>
          ))}
          <button
            type="button"
            onClick={reset}
            className="text-xs font-semibold text-[#E50914] hover:underline ml-1"
          >
            Clear all
          </button>
        </div>
      )}

      {/* Mobile Bottom Sheet Drawer */}
      {sheetOpen && (
        <div
          className="fixed inset-0 z-[9999] bg-black/80 backdrop-blur-sm md:hidden"
          onClick={() => setSheetOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="absolute inset-x-0 bottom-0 max-h-[85vh] overflow-y-auto rounded-t-2xl border-t border-zinc-800 bg-[#141414] p-5 shadow-2xl"
          >
            <div className="mb-5 flex items-center justify-between border-b border-zinc-800 pb-3">
              <h3 className="text-sm font-bold tracking-wider text-white">Filter Catalog</h3>
              <button
                type="button"
                onClick={() => setSheetOpen(false)}
                className="text-zinc-400 hover:text-white"
              >
                <X size={18} />
              </button>
            </div>

            <div className="space-y-5">
              <div>
                <p className="mb-2 text-xs font-semibold text-zinc-400">Category</p>
                <div className="flex flex-wrap gap-1.5">
                  {TABS.map((t) => (
                    <button
                      key={t.value}
                      type="button"
                      onClick={() =>
                        onChange({ ...filters, tab: t.value, genres: [], studios: [] })
                      }
                      className={`rounded px-2.5 py-1 text-[10px] font-semibold ${
                        filters.tab === t.value
                          ? "bg-white text-black border border-zinc-300"
                          : "bg-zinc-900 text-zinc-400"
                      }`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <p className="mb-2 text-xs font-semibold text-zinc-400">Refine By</p>
                <InSheet.Provider value={true}>
                  <div className="flex flex-col gap-2">
                    <GenreMenu {...controls} />
                    <YearMenu {...controls} />
                    <RatingMenu {...controls} />
                    <SortMenu {...controls} />
                    <button
                      type="button"
                      onClick={() => setMoreFiltersOpen((open) => !open)}
                      aria-expanded={moreFiltersOpen}
                      className="flex w-full items-center justify-between rounded border border-zinc-700 bg-zinc-900 px-3 py-2 text-xs font-semibold text-zinc-300"
                    >
                      More filters{advancedCount > 0 ? ` (${advancedCount})` : ""}
                      <ChevronDown
                        size={14}
                        className={`transition-transform duration-200 ${moreFiltersOpen ? "rotate-180" : ""}`}
                      />
                    </button>
                    {moreFiltersOpen && (
                      <div className="flex flex-col gap-2">
                        <NetworkMenu {...controls} />
                        <StudioMenu {...controls} />
                        <MaturityMenu {...controls} />
                      </div>
                    )}
                  </div>
                </InSheet.Provider>
              </div>
            </div>

            <div className="mt-8 flex gap-3 pt-3 border-t border-zinc-800">
              <button
                type="button"
                onClick={reset}
                className="flex-1 rounded border border-zinc-700 bg-transparent py-2.5 text-xs font-bold text-white hover:bg-zinc-800"
              >
                Reset
              </button>
              <button
                type="button"
                onClick={() => setSheetOpen(false)}
                className="flex-1 rounded bg-[#E50914] py-2.5 text-xs font-bold text-white hover:bg-[#b80710]"
              >
                Apply ({resultCount})
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
