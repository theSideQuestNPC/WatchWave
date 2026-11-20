// TV-mode left navigation rail. Collapsed: icon-only rail. Focused: expands
// with labels over the content. Owns its own remote keys (Up/Down/Right/Enter/Back).
import { useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { useRouter, useRouterState } from "@tanstack/react-router";
import {
  Bell,
  Bookmark,
  CalendarClock,
  CircleHelp,
  Clapperboard,
  Drama,
  House,
  LayoutGrid,
  MonitorPlay,
  Radio,
  Search,
  Settings,
  Sparkles,
  Users,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { focusTvContent, isTvBackKey } from "@/lib/spatialNav";

type TvPath =
  | "/"
  | "/movies"
  | "/tv"
  | "/anime"
  | "/live"
  | "/categories"
  | "/upcoming"
  | "/search"
  | "/my-list"
  | "/my-space"
  | "/profiles"
  | "/profile"
  | "/notifications"
  | "/faq";
type Item = { to: TvPath; label: string; icon: LucideIcon };

const TOP: Item[] = [
  { to: "/profiles", label: "Switch Profile", icon: Users },
  { to: "/my-space", label: "MySpace", icon: Sparkles },
  { to: "/my-list", label: "My List", icon: Bookmark },
];
const MAIN: Item[] = [
  { to: "/search", label: "Search", icon: Search },
  { to: "/", label: "Home", icon: House },
  { to: "/movies", label: "Movies", icon: Clapperboard },
  { to: "/tv", label: "TV Shows", icon: MonitorPlay },
  { to: "/anime", label: "Anime", icon: Drama },
  { to: "/live", label: "Live TV & Sports", icon: Radio },
  { to: "/categories", label: "Categories", icon: LayoutGrid },
  { to: "/upcoming", label: "Upcoming & New", icon: CalendarClock },
];
const BOTTOM: Item[] = [
  { to: "/notifications", label: "Notifications", icon: Bell },
  { to: "/profile", label: "Settings", icon: Settings },
  { to: "/faq", label: "Help Center", icon: CircleHelp },
];
const TOP_LEVEL = new Set<string>([...TOP, ...MAIN, ...BOTTOM].map((item) => item.to));

export function isTvTopLevel(path: string): boolean {
  return TOP_LEVEL.has(path);
}

export function TvSidebar() {
  const path = useRouterState({ select: (s) => s.location.pathname });
  const router = useRouter();
  const [open, setOpen] = useState(false);

  const go = (to: TvPath) => {
    setOpen(false);
    if (to === path) {
      focusTvContent(true);
      return;
    }
    // Plain path push: each page applies its own search defaults.
    router.history.push(to);
    // Wait for the new page to render, then hand focus to its content.
    let tries = 0;
    const tick = () => {
      const active = document.activeElement;
      const stillHere = !active || active === document.body || active.closest("[data-tv-sidebar]");
      if (!stillHere || focusTvContent(false) || ++tries > 20) return;
      window.setTimeout(tick, 100);
    };
    window.setTimeout(tick, 180);
  };

  const onKeyDown = (e: ReactKeyboardEvent<HTMLElement>) => {
    const list = Array.from(
      e.currentTarget.querySelectorAll<HTMLElement>("[data-tv-sidebar-item]"),
    );
    const idx = list.indexOf(document.activeElement as HTMLElement);
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      const next = Math.min(list.length - 1, Math.max(0, idx + (e.key === "ArrowDown" ? 1 : -1)));
      list[next]?.focus();
    } else if (e.key === "ArrowRight" || e.key === "Enter" || e.key === "OK" || e.key === "Select") {
      const to = list[idx]?.dataset.to as TvPath | undefined;
      if (to) go(to);
      else focusTvContent(true);
    } else if (e.key === "ArrowLeft" || isTvBackKey(e.nativeEvent)) {
      // Already in the sidebar: nothing further to go back to.
    } else {
      return;
    }
    e.preventDefault();
    e.stopPropagation();
  };

  const renderItem = (item: Item) => {
    const active = item.to === path;
    const Icon = item.icon;
    return (
      <button
        key={item.to}
        type="button"
        data-tv-sidebar-item=""
        data-tv-focus-key={`sidebar:${item.to}`}
        data-to={item.to}
        aria-current={active ? "page" : undefined}
        aria-label={item.label}
        onClick={() => go(item.to)}
        className="tv-sidebar-item flex h-[54px] w-full shrink-0 items-center rounded-md pl-[19px] pr-4 text-left"
      >
        <Icon
          size={30}
          strokeWidth={active ? 2.2 : 1.7}
          aria-hidden="true"
          className={`shrink-0 ${active ? "text-foreground" : "text-foreground/60"}`}
        />
        <span
          className={`ml-7 flex min-w-0 items-center gap-4 whitespace-nowrap text-[24px] transition-opacity duration-150 ${
            open ? "opacity-100" : "opacity-0"
          } ${active ? "font-bold text-foreground" : "font-medium text-foreground/70"}`}
        >
          {active && <span aria-hidden="true" className="h-7 w-[3px] shrink-0 rounded-full bg-foreground" />}
          <span className="truncate">{item.label}</span>
        </span>
      </button>
    );
  };

  return (
    <nav
      data-tv-sidebar=""
      data-open={open ? "true" : "false"}
      aria-label="Main navigation"
      onFocus={() => setOpen(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOpen(false);
      }}
      onKeyDown={onKeyDown}
      className={`wwave-header no-scrollbar fixed inset-y-0 left-0 z-[80] flex flex-col overflow-x-hidden overflow-y-auto py-[4vh] transition-[width,background-color] duration-200 ease-out ${
        open
          ? "w-[300px] bg-gradient-to-r from-background via-background/95 to-background/0"
          : "w-[72px] bg-gradient-to-r from-background/70 to-background/0"
      }`}
    >
      {/* Every page stays reachable: all groups show as icons when collapsed. */}
      <div className="flex flex-col gap-0.5">{TOP.map(renderItem)}</div>
      <div className="my-auto flex flex-col gap-0.5 py-3">{MAIN.map(renderItem)}</div>
      <div className="flex flex-col gap-0.5">{BOTTOM.map(renderItem)}</div>
    </nav>
  );
}
