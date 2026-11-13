// Dropdown that sets a title's watch status for the active profile.
// Persists to Firestore via titleState.setWatchStatus.
//
// Menu is portalled to document.body: the hero it lives inside uses
// overflow-hidden, which was clipping "Dropped" (the last/lowest option)
// before this fix. Position is computed from the button's bounding rect.
//
// "My List" (watchlist) is handled separately by the + button — this
// selector only covers watching / paused / dropped / watched.
import { Check, ChevronDown, Circle, Pause, Play, Trash2, CheckCircle2 } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { MediaItem } from "@/lib/api";
import { ambientVars, useAmbientTheme } from "@/lib/ambientTheme";
import {
  setWatchStatus,
  setWatchStatusWithEpisodes,
  useTitleState,
  PROGRESS_STATUSES,
  type WatchStatus,
} from "@/lib/titleState";

const LABELS: Record<WatchStatus, string> = {
  watching: "Watching",
  paused: "Paused",
  dropped: "Dropped",
  watched: "Watched",
};
const ICONS: Record<WatchStatus, typeof Play> = {
  watching: Play,
  paused: Pause,
  dropped: Trash2,
  watched: CheckCircle2,
};

const MENU_WIDTH = 256; // px — roomy enough for the larger menu labels
const MENU_GAP = 8; // px between trigger and menu
const VIEWPORT_EDGE = 8; // px kept clear of the viewport edges

export function WatchStatusSelector({
  item,
  size = "md",
  ambient = false,
  totalEpisodes,
  seasons,
}: {
  item: MediaItem;
  size?: "sm" | "md";
  ambient?: boolean;
  totalEpisodes?: number;
  seasons?: any[];
}) {
  const state = useTitleState(item.type, item.id);
  const theme = useAmbientTheme(item);
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState({
    top: 0,
    left: VIEWPORT_EDGE,
    width: MENU_WIDTH,
    maxHeight: 420,
  });
  const btnRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const current =
    state?.watchStatus && (state.watchStatus as string) !== "watchlist"
      ? state.watchStatus
      : undefined;
  const Icon = current ? ICONS[current] : Circle;

  // Anchor to the trigger, but never off-screen: right-align by default, flip to
  // the trigger's other side when that edge has no room, clamp to the viewport,
  // and open upwards when the list would fall below the fold.
  const updatePosition = () => {
    const r = btnRef.current?.getBoundingClientRect();
    if (!r) return;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const width = Math.min(MENU_WIDTH, vw - VIEWPORT_EDGE * 2);
    const menuH = menuRef.current?.offsetHeight ?? 0;

    let left = r.right - width;
    if (left < VIEWPORT_EDGE) left = r.left;
    left = Math.max(VIEWPORT_EDGE, Math.min(left, vw - width - VIEWPORT_EDGE));

    const availableBelow = Math.max(0, vh - r.bottom - MENU_GAP - VIEWPORT_EDGE);
    const availableAbove = Math.max(0, r.top - MENU_GAP - VIEWPORT_EDGE);
    const openAbove = menuH > availableBelow && availableAbove > availableBelow;
    const available = openAbove ? availableAbove : availableBelow;
    const maxHeight = Math.max(
      80,
      Math.min(vh - VIEWPORT_EDGE * 2, available || vh - VIEWPORT_EDGE * 2),
    );
    const top = openAbove
      ? Math.max(VIEWPORT_EDGE, r.top - MENU_GAP - Math.min(menuH, maxHeight))
      : Math.min(r.bottom + MENU_GAP, vh - VIEWPORT_EDGE - Math.min(menuH, maxHeight));

    setCoords({ top, left, width, maxHeight });
  };

  useLayoutEffect(() => {
    if (!open) return;
    updatePosition();
    window.addEventListener("scroll", updatePosition, true);
    window.addEventListener("resize", updatePosition);
    return () => {
      window.removeEventListener("scroll", updatePosition, true);
      window.removeEventListener("resize", updatePosition);
    };
  }, [open]);

  useEffect(() => {
    const onDoc = (e: MouseEvent) => {
      if (
        !btnRef.current?.contains(e.target as Node) &&
        !menuRef.current?.contains(e.target as Node)
      )
        setOpen(false);
    };
    if (open) document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [open]);

  // Keep the desktop status trigger aligned with the circular hero actions.
  const pad = size === "sm" ? (ambient ? "px-3 py-2" : "px-2 py-1") : "px-3 py-1.5";
  // The details-page trigger sits with the hero's other rounded buttons, which
  // are borderless — a border here read as an odd outline around the button.
  const buttonSize = ambient
    ? "min-h-14 rounded-xl border-0 bg-white/[0.14] text-base shadow-none backdrop-blur-md hover:bg-white/20 md:min-h-12 md:bg-[#262626] md:text-base md:shadow-md md:backdrop-blur-none"
    : "min-h-10 rounded-xl border border-white/15 bg-[#262626] text-sm shadow-md hover:bg-[#2a2a2a] md:min-h-9";

  return (
    <div className="relative inline-block">
      <button
        ref={btnRef}
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="menu"
        aria-expanded={open}
        style={
          ambient
            ? {
                background: "color-mix(in srgb, var(--theme) 48%, #262626)",
              }
            : undefined
        }
        className={`inline-flex shrink-0 items-center gap-1.5 font-semibold text-white transition focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-white ${buttonSize} ${pad}`}
      >
        <Icon size={ambient ? 18 : 15} strokeWidth={2.5} />
        <span className={ambient ? "text-base leading-5 md:text-base" : "text-sm leading-5"}>
          {current ? LABELS[current] : "Set status"}
        </span>
        <ChevronDown
          size={ambient ? 18 : 15}
          strokeWidth={2.5}
          className={open ? "rotate-180 transition" : "transition"}
        />
      </button>

      {open &&
        createPortal(
          <div
            ref={menuRef}
            role="menu"
            style={{
              position: "fixed",
              top: coords.top,
              left: coords.left,
              width: coords.width,
              maxHeight: coords.maxHeight,
              overflowY: "auto",
              ...(ambient ? ambientVars(theme) : null),
              // The menu is portalled to <body>, so --theme is not inherited from
              // the details sheet: set it explicitly and tint the surface with it
              // instead of the flat grey it used to fall back to.
              background: ambient ? "color-mix(in srgb, var(--theme) 62%, #1b1b1b)" : "#262626",
              borderColor: ambient
                ? "color-mix(in srgb, var(--theme) 45%, rgb(255 255 255 / 28%))"
                : undefined,
            }}
            className="ww-menu-in z-[300] overflow-hidden rounded-xl border border-white/15 p-1.5 shadow-2xl shadow-black/60 ring-1 ring-black/30"
          >
            {PROGRESS_STATUSES.map((s) => {
              const I = ICONS[s];
              return (
                <button
                  key={s}
                  role="menuitemradio"
                  aria-checked={current === s}
                  onClick={() => {
                    if (s === "watched" && (item.type === "tv" || item.type === "anime")) {
                      setWatchStatusWithEpisodes(item, s, totalEpisodes, item.type, seasons);
                    } else {
                      setWatchStatus(item, s);
                    }
                    setOpen(false);
                  }}
                  className="flex min-h-14 w-full items-center gap-3 whitespace-nowrap rounded-lg px-4 py-3 text-left text-lg font-medium text-white/90 transition hover:bg-white/10 hover:text-white focus-visible:bg-white/10 focus-visible:text-white focus-visible:outline-none"
                >
                  <I size={20} strokeWidth={2.25} />
                  <span className="flex-1">{LABELS[s]}</span>
                  {current === s && <Check size={18} strokeWidth={2.5} />}
                </button>
              );
            })}
            {current && (
              <>
                <div className="my-1 h-px bg-white/10" />
                <button
                  onClick={() => {
                    setWatchStatus(item, null);
                    setOpen(false);
                  }}
                  className="min-h-14 w-full rounded-lg px-4 py-3 text-left text-lg font-medium text-white/70 transition hover:bg-white/10 hover:text-white focus-visible:bg-white/10 focus-visible:text-white focus-visible:outline-none"
                >
                  Clear status
                </button>
              </>
            )}
          </div>,
          document.body,
        )}
    </div>
  );
}
