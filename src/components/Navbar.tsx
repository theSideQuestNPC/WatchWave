import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import {
  Search,
  Clock3,
  Download,
  ChevronDown,
  Menu,
  X,
  LogIn,
  LogOut,
  Popcorn,
  Film,
  Ghost,
  Cat,
  Bird,
  Rocket,
  Skull,
  Gamepad2,
  Bot,
  Rabbit,
  Crown,
  Bone,
  Sparkles,
  Music,
  Flame,
  Star,
  UserRound,
  Users,
  Settings,
  CircleHelp,
} from "lucide-react";
import { useContext, useEffect, useRef, useState } from "react";
import { AppDownloadModal } from "@/components/AppDownloadModal";
import { WatchWaveLogo } from "@/components/WatchWaveLogo";
import { NotificationsBell } from "@/components/NotificationsBell";
import { DesktopNavLinks } from "@/components/DesktopNavLinks";
import { MobileBottomDock } from "@/components/MobileBottomDock";
import { useSuggestions } from "@/lib/useSuggestions";
import { useTitleModalActions } from "@/lib/titleModalContext";
import { storage, useLocalSync } from "@/lib/storage";
import { useActiveProfile } from "@/lib/profileDb";
import { useAuth } from "@/lib/authContext";
import { GuestBadge } from "@/components/GuestBadge";
import { DISCORD_URL } from "@/components/DiscordInviteModal";
import { animateThumbsAvatarUrl } from "@/lib/profileAvatarOptions";
import type { MediaItem } from "@/lib/api";
import {
  AmbientColorContext,
  DEFAULT_AMBIENT,
  DEFAULT_CHROME_AMBIENT,
} from "@/lib/continuousAmbient";
import { addSearchHistory, useSearchHistory } from "@/lib/searchHistory";
import { useDisplayMode } from "@/lib/displayMode";
import { usePendingFilters } from "@/lib/pendingFilters";
import { QuickFilterBar } from "@/components/SearchFilterBar";
import { isAndroidApp } from "@/lib/playerPreferences";
import { isElectronApp } from "@/lib/downloads";

const NAV_ICONS: Record<string, typeof Ghost> = {
  popcorn: Popcorn,
  film: Film,
  ghost: Ghost,
  cat: Cat,
  bird: Bird,
  rocket: Rocket,
  skull: Skull,
  gamepad: Gamepad2,
  bot: Bot,
  rabbit: Rabbit,
  crown: Crown,
  bone: Bone,
  sparkles: Sparkles,
  music: Music,
  flame: Flame,
  star: Star,
};

function AvatarIcon({ k, size = 16 }: { k?: string; size?: number }) {
  if (k && k.startsWith("img:")) {
    return (
      <img src={animateThumbsAvatarUrl(k.slice(4))} alt="" className="w-full h-full object-cover" />
    );
  }
  const Ico = NAV_ICONS[k || "popcorn"] || Popcorn;
  return <Ico size={size} strokeWidth={1.75} />;
}

// Custom Discord SVG Icon component for exact branding
function DiscordIcon({ className = "w-5 h-5" }: { className?: string }) {
  return (
    <svg className={className} fill="currentColor" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M20.317 4.37a19.791 19.791 0 0 0-4.885-1.515.074.074 0 0 0-.079.037c-.21.375-.444.864-.608 1.25a18.27 18.27 0 0 0-5.487 0 12.64 12.64 0 0 0-.617-1.25.077.077 0 0 0-.079-.037A19.736 19.736 0 0 0 3.677 4.37a.07.07 0 0 0-.032.027C.533 9.046-.32 13.58.099 18.057a.082.082 0 0 0 .031.057 19.9 19.9 0 0 0 5.993 3.03.078.078 0 0 0 .084-.028c.462-.63.874-1.295 1.226-1.994a.076.076 0 0 0-.041-.106 13.107 13.107 0 0 1-1.872-.892.077.077 0 0 1-.008-.128 10.2 10.2 0 0 0 .372-.292.074.074 0 0 1 .077-.01c3.928 1.793 8.18 1.793 12.061 0a.074.074 0 0 1 .078.01c.12.098.246.198.373.292a.077.077 0 0 1-.006.127 12.299 12.299 0 0 1-1.873.892.077.077 0 0 0-.041.107c.36.698.772 1.362 1.225 1.993a.076.076 0 0 0 .084.028 19.839 19.839 0 0 0 6.002-3.03.077.077 0 0 0 .032-.054c.5-5.177-.838-9.674-3.549-13.66a.061.061 0 0 0-.031-.028zM8.02 15.33c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.956-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.956 2.418-2.157 2.418zm7.975 0c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.955-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.946 2.418-2.157 2.418z" />
    </svg>
  );
}

const VIDRIFT_DISCORD = "https://discord.com/invite/JxgRaYMVHF";

// Which nav link matches the current page — drives the active pill.
function isActivePath(pathname: string, to: string) {
  const current = pathname.replace(/\/+$/, "") || "/";
  const target = to.replace(/\/+$/, "") || "/";
  return current === target || (target === "/sports" && current === "/live");
}

type NavItem = {
  to: string;
  label: string;
  external?: boolean;
};

const nav: NavItem[] = [
  { to: "/", label: "Home" },
  { to: "/tv", label: "TV Shows" },
  { to: "/movies", label: "Movies" },
  { to: "/anime", label: "Anime" },
  { to: "/sports", label: "Sports" },
  { to: "/categories", label: "Categories" },
  { to: "/upcoming", label: "Upcoming & New" },
  { to: "/my-list", label: "My List" },
];

type ProfileSummary = {
  avatar?: string;
  name?: string;
};

const NF_FONT = '"Inter Variable", system-ui, sans-serif';
const BODY_FONT = NF_FONT;

// Profile dropdown row styles
const MENU_ITEM_CLASS =
  "group flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-[14px] font-bold text-white transition-colors hover:bg-white/10 focus-visible:outline-none focus-visible:bg-white/10";
const MENU_ICON_CLASS =
  "shrink-0 text-white transition-transform duration-200 ease-out group-hover:translate-x-0.5 group-hover:scale-110 group-active:scale-90 motion-reduce:transition-none";

export function Navbar() {
  const ambientColor = useContext(AmbientColorContext);
  const ambientIconBackground =
    ambientColor === DEFAULT_AMBIENT
      ? `color-mix(in srgb, ${DEFAULT_CHROME_AMBIENT} 58%, #000000)`
      : `color-mix(in srgb, ${ambientColor} 58%, #000000)`;
  const ambientMenuGlow =
    ambientColor === DEFAULT_AMBIENT
      ? "rgba(229, 9, 20, 0.14)"
      : `color-mix(in srgb, ${ambientColor} 28%, transparent)`;
  const [scrolled, setScrolled] = useState(false);
  const [q, setQ] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [appsOpen, setAppsOpen] = useState(false);
  const [discordOpen, setDiscordOpen] = useState(false);
  const [menu, setMenu] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [signOutConfirm, setSignOutConfirm] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [mobileViewportHeight, setMobileViewportHeight] = useState(0);

  const navigate = useNavigate();
  const path = useRouterState({ select: (s) => s.location.pathname });
  // Two modes: on /search the box is a live search (no dropdown, results update
  // as you type). Everywhere else it shows the suggestions dropdown.
  const onSearchResults = path === "/search";
  const routeQ =
    (useRouterState({
      select: (s) => (s.location.search as unknown as Record<string, unknown>)?.q,
    }) as unknown as string) || "";
  const legacy = useLocalSync(() => storage.getProfile());
  const active = useActiveProfile();
  const { user, logout } = useAuth();
  const { open: openTitleModal } = useTitleModalActions();
  const watchedHistory = useLocalSync(() => storage.getHistory());
  const searchHistory = useSearchHistory();
  const [pendingFilters, setPendingFilters] = usePendingFilters();
  const { resolved: displayMode, tabletViewport, navigationStyle } = useDisplayMode();
  const tvMode = displayMode === "tv";
  const tabletMode = displayMode === "tablet" || tabletViewport;
  const tabletTopControlSize = tabletMode ? "clamp(48px, calc(44px + 1.2vmin), 56px)" : undefined;
  const tabletTopIconSize = tabletMode ? "clamp(23px, calc(21px + 0.55vmin), 28px)" : undefined;

  // The nav link for the current page (null on pages with no nav entry, e.g.
  // /search or /profile) — the sliding pill follows this.
  const activeNavTo = nav.find((n) => !n.external && isActivePath(path, n.to))?.to ?? null;

  const signOut = () => {
    setProfileOpen(false);
    setMenu(false);
    setSignOutConfirm(true);
  };
  const confirmSignOut = async () => {
    setSigningOut(true);
    try {
      await logout();
      setSignOutConfirm(false);
      navigate({ to: "/auth" });
    } finally {
      setSigningOut(false);
    }
  };

  const profile: ProfileSummary = active ?? legacy ?? { avatar: "popcorn", name: "My Profile" };

  // Separate refs for the mobile and desktop inputs; focusInput() picks the
  // one that is actually visible. The mobile input only exists on the /search
  // page; the desktop input is used for both the overlay (mobile + desktop)
  // and the /search page desktop view. Try mobile first (for /search page),
  // then fall back to desktop (overlay + /search desktop).
  const mobileInputRef = useRef<HTMLInputElement>(null);
  const desktopInputRef = useRef<HTMLInputElement>(null);
  const headerRef = useRef<HTMLElement>(null);
  const focusInput = () => {
    const mobile = mobileInputRef.current;
    const desktop = desktopInputRef.current;
    const target = mobile ?? desktop;
    target?.focus();
  };

  useEffect(() => {
    setMounted(true);
    const h = () => setScrolled(window.scrollY > 60);
    h();
    window.addEventListener("scroll", h, { passive: true });
    return () => window.removeEventListener("scroll", h);
  }, []);

  useEffect(() => {
    const header = headerRef.current;
    if (!header) return;
    const updateHeaderHeight = () => {
      const safeTop = Number.parseFloat(window.getComputedStyle(header).paddingTop) || 0;
      const contentHeight = Math.max(0, header.getBoundingClientRect().height - safeTop);
      document.documentElement.style.setProperty(
        "--ww-header-content-height",
        `${contentHeight}px`,
      );
    };
    updateHeaderHeight();
    const observer =
      typeof ResizeObserver === "undefined" ? null : new ResizeObserver(updateHeaderHeight);
    observer?.observe(header);
    window.addEventListener("resize", updateHeaderHeight, { passive: true });
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", updateHeaderHeight);
      document.documentElement.style.removeProperty("--ww-header-content-height");
    };
  }, []);

  useEffect(() => {
    const onShortcut = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
      const target = event.target;
      if (
        target instanceof HTMLElement &&
        (target.isContentEditable ||
          target.closest("input, textarea, select, [role='textbox'], [contenteditable='true']"))
      ) {
        return;
      }
      if (target instanceof Element && target.closest('[role="dialog"][aria-modal="true"]')) return;
      if (document.body.hasAttribute("data-player-open")) return;

      if (event.key === "/") {
        event.preventDefault();
        setSearchOpen(true);
        focusInput();
      } else if (event.key === "Backspace" && window.history.length > 1) {
        event.preventDefault();
        window.history.back();
      }
    };
    window.addEventListener("keydown", onShortcut);
    return () => window.removeEventListener("keydown", onShortcut);
  }, []);

  useEffect(() => {
    const viewport = window.visualViewport;
    const updateHeight = () => setMobileViewportHeight(viewport?.height ?? window.innerHeight);
    updateHeight();
    viewport?.addEventListener("resize", updateHeight);
    viewport?.addEventListener("scroll", updateHeight);
    window.addEventListener("resize", updateHeight);
    return () => {
      viewport?.removeEventListener("resize", updateHeight);
      viewport?.removeEventListener("scroll", updateHeight);
      window.removeEventListener("resize", updateHeight);
    };
  }, []);

  useEffect(() => {
    if (searchOpen) focusInput();
  }, [searchOpen]);

  // ── Live search sync ───────────────────────────────────
  // Tracks the last `q` we know is in the URL, so we only copy URL → input when
  // the change came from outside (back/forward, shared link), never from typing.
  const lastUrlQ = useRef<string | null>(null);

  // URL → input (arrival, back/forward, "Did you mean")
  useEffect(() => {
    if (!onSearchResults) {
      lastUrlQ.current = null;
      return;
    }
    if (routeQ !== lastUrlQ.current) {
      lastUrlQ.current = routeQ;
      setQ(routeQ);
    }
  }, [onSearchResults, routeQ]);

  // Keep the desktop box open on /search so the text is visible and editable
  // Close it and clear query when navigating away from /search
  useEffect(() => {
    if (onSearchResults) {
      setSearchOpen(true);
      focusInput();
    } else {
      setSearchOpen(false);
      setQ("");
    }
  }, [onSearchResults, path]);

  // input → URL (live search, 250ms debounce, no history entry per keystroke)
  useEffect(() => {
    if (!onSearchResults) return;
    const next = q.trim();
    if (next === lastUrlQ.current) return;
    const t = window.setTimeout(() => {
      lastUrlQ.current = next;
      navigate({ to: "/search", search: { q: next } as any, replace: true });
    }, 250);
    return () => window.clearTimeout(t);
  }, [q, onSearchResults, navigate]);

  // The Discord button lives in the footer now; it asks this component (which
  // owns the invite modal with the per-server list) to open it.
  useEffect(() => {
    const openDiscord = () => setDiscordOpen(true);
    window.addEventListener("pf-open-discord", openDiscord);
    return () => window.removeEventListener("pf-open-discord", openDiscord);
  }, []);

  // ── Prediction engine (typo tolerant) — off on /search ─
  const {
    suggestions,
    correction,
    loading: suggestLoading,
  } = useSuggestions(q, searchOpen && !onSearchResults);
  const [activeSuggestion, setActiveSuggestion] = useState(-1);

  useEffect(() => {
    setActiveSuggestion(-1);
  }, [q]);

  const goToTitle = (item: MediaItem) => {
    setSearchOpen(false);
    setQ("");
    openTitleModal(item.type, item.id, undefined, false, false, undefined, item);
  };

  const runSearch = (text: string) => {
    const value = text.trim();
    if (!value) return;
    addSearchHistory(value);
    setSearchOpen(true);
    focusInput();
    navigate({ to: "/search", search: { q: value } as any });
  };

  const clearSearch = () => {
    setQ("");
    if (onSearchResults) {
      lastUrlQ.current = "";
      navigate({ to: "/search", search: { q: "" } as any, replace: true });
      focusInput();
    }
  };

  // Navigation happens ONLY on Enter (or on picking a suggestion) — never on
  // simply opening/clicking the search box. On /search Enter does nothing.
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (onSearchResults) return; // live search already running
    if (activeSuggestion >= 0 && suggestions[activeSuggestion]) {
      goToTitle(suggestions[activeSuggestion].item);
      return;
    }
    runSearch(q);
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (onSearchResults) return; // no dropdown here, so no arrow/escape handling
    if (e.key === "ArrowDown" && suggestions.length) {
      e.preventDefault();
      setActiveSuggestion((i) => (i + 1) % suggestions.length);
    } else if (e.key === "ArrowUp" && suggestions.length) {
      e.preventDefault();
      setActiveSuggestion((i) => (i <= 0 ? suggestions.length - 1 : i - 1));
    } else if (e.key === "Escape") {
      setSearchOpen(false);
      setActiveSuggestion(-1);
    }
  };

  return (
    <>
      {/* ── Main header ─────────────────────────────────────── */}
      <header
        ref={headerRef}
        data-scrolled={scrolled}
        className={`wwave-header fixed top-0 inset-x-0 z-[100] h-[56px] md:h-[68px] transition-[transform,opacity,visibility,background-color] duration-[400ms] ease-out ${
          scrolled
            ? tabletViewport
              ? "-translate-y-full opacity-0 invisible pointer-events-none bg-transparent"
              : "-translate-y-full opacity-0 invisible pointer-events-none bg-transparent lg:translate-y-0 lg:opacity-100 lg:visible lg:pointer-events-auto lg:bg-transparent"
            : "translate-y-0 opacity-100 visible pointer-events-auto bg-transparent"
        }`}
        style={{
          height: tabletMode ? "clamp(84px, calc(72px + 2.2vmin), 100px)" : undefined,
          transitionDelay: scrolled && !tabletViewport ? "0ms, 80ms, 400ms, 0ms" : "0ms",
        }}
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-[calc(100%+64px)] bg-[linear-gradient(to_bottom,rgba(0,0,0,0.68)_0%,rgba(0,0,0,0.42)_42%,rgba(0,0,0,0.16)_72%,transparent_100%)] transition-opacity duration-500"
          style={{ opacity: scrolled && !tabletViewport ? 1 : 0 }}
        />
        <div className="relative z-10 flex min-w-0 items-center h-full px-[1%]">
          {/* Logo */}
          <Link
            to="/"
            aria-label="WatchWave home"
            className="flex h-full shrink-0 items-center mr-1 translate-x-[10px] sm:-translate-y-[1px] md:mr-[calc(0.5rem+4px)]"
          >
            <img
              src="/assets/icon-128.png"
              alt="WatchWave"
              width={40}
              height={40}
              className="sm:hidden h-12 w-12 object-contain drop-shadow-[0_3px_8px_rgba(0,0,0,0.65)]"
              draggable={false}
            />
            <img
              src="/logos/watchwave-christmas-wordmark-wide.png"
              alt="WatchWave"
              width={1314}
              height={490}
              className="hidden sm:block sm:h-[58px] md:h-[62px] lg:h-[66px] w-auto max-w-none object-contain md:mr-1 pointer-events-none"
              style={{
                height: tabletMode ? "clamp(56px, calc(52px + 1vmin), 68px)" : undefined,
              }}
              draggable={false}
            />
          </Link>

          {/* Desktop nav links — with the sliding active pill */}
          {!tabletViewport && navigationStyle !== "dock" && (
            <DesktopNavLinks items={nav} activeTo={activeNavTo} fontFamily={NF_FONT} />
          )}

          {/* Mobile search opens from the dock and stays above the on-screen keyboard. */}
          <div
            className={`fixed inset-x-0 top-[calc(84px+var(--safe-top,0px))] z-[120] px-4 ${
              tabletViewport ? "" : "lg:hidden"
            }             ${onSearchResults ? "" : "hidden"}`}
          >
            <form onSubmit={submit} className="relative mx-auto w-full max-w-[600px]">
              <div
                className="flex h-[48px] items-center gap-3 rounded-full px-4 text-white"
                style={{
                  background: "rgba(78,78,78,0.94)",
                  border: "none",
                }}
              >
                <Search size={16} className="shrink-0" style={{ color: "#ffffff" }} />
                <input
                  ref={mobileInputRef}
                  autoComplete="off"
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  onKeyDown={onKeyDown}
                  placeholder="Search titles, people, genres"
                  className="wwave-search-input w-full border-0 bg-transparent py-1.5 text-white placeholder:text-[#b3b3b3] outline-none focus:outline-none focus-visible:outline-none focus-visible:shadow-none"
                  style={{
                    fontFamily: BODY_FONT,
                    fontSize: 14,
                    fontWeight: 400,
                    letterSpacing: "0.01em",
                    outline: "none",
                    boxShadow: "none",
                  }}
                />
                {q && (
                  <button
                    type="button"
                    aria-label="Clear search"
                    onClick={clearSearch}
                    className="shrink-0 text-white/70 hover:text-white transition-colors"
                  >
                    <X size={16} />
                  </button>
                )}
                {!onSearchResults && (
                  <button
                    type="button"
                    aria-label="Close search"
                    onClick={() => setSearchOpen(false)}
                    className="shrink-0 text-white/70 transition-colors hover:text-white"
                  >
                    <X size={16} />
                  </button>
                )}
              </div>

              {/* ── Prediction dropdown (typo tolerant) — hidden on /search ── */}
              {!onSearchResults &&
                q.trim().length >= 2 &&
                (suggestLoading || suggestions.length > 0) && (
                  <div
                    className="absolute left-0 right-0 top-full mt-2 overflow-y-auto rounded-[4px] border border-white/15 shadow-2xl"
                    style={{
                      background: "rgba(20,20,20,0.97)",
                      backdropFilter: "blur(6px)",
                      maxHeight: mobileViewportHeight
                        ? Math.max(120, mobileViewportHeight - 160)
                        : "45dvh",
                    }}
                  >
                    {correction && (
                      <button
                        type="button"
                        onMouseDown={(e) => {
                          e.preventDefault();
                          setQ(correction);
                          runSearch(correction);
                        }}
                        className="w-full text-left px-3 py-2 text-[12px] text-white/70 hover:text-white border-b border-white/10"
                        style={{ fontFamily: BODY_FONT }}
                      >
                        Did you mean{" "}
                        <span className="text-[#e50914] font-semibold">{correction}</span>?
                      </button>
                    )}

                    {suggestLoading && suggestions.length === 0 && (
                      <div
                        className="px-3 py-3 text-[12px] text-white/50"
                        style={{ fontFamily: BODY_FONT }}
                      >
                        Searching…
                      </div>
                    )}

                    {suggestions.map((s, i) => (
                      <button
                        key={`${s.item.type}-${s.item.id}`}
                        type="button"
                        onMouseEnter={tvMode ? undefined : () => setActiveSuggestion(i)}
                        onMouseDown={(e) => {
                          e.preventDefault();
                          goToTitle(s.item);
                        }}
                        className="w-full flex items-center gap-3 px-3 py-2 text-left transition-colors"
                        style={{
                          background:
                            activeSuggestion === i ? "rgba(255,255,255,0.12)" : "transparent",
                          fontFamily: BODY_FONT,
                        }}
                      >
                        <div className="h-[54px] w-[38px] shrink-0 overflow-hidden rounded-[2px] bg-white/5">
                          {s.item.poster ? (
                            <img
                              src={s.item.poster}
                              alt={s.item.title}
                              loading="lazy"
                              className="h-full w-full object-cover"
                            />
                          ) : null}
                        </div>
                        <div className="min-w-0">
                          <div className="truncate text-[13px] font-medium text-white">
                            {s.item.title}
                          </div>
                          <div className="text-[11px] text-white/50">
                            {[
                              s.item.type === "tv"
                                ? "TV"
                                : s.item.type === "anime"
                                  ? "Anime"
                                  : "Movie",
                              s.item.year,
                            ]
                              .filter(Boolean)
                              .join(" • ")}
                          </div>
                        </div>
                      </button>
                    ))}

                    {suggestions.length > 0 && (
                      <button
                        type="button"
                        onMouseDown={(e) => {
                          e.preventDefault();
                          runSearch(q);
                        }}
                        className="w-full border-t border-white/10 px-3 py-2 text-left text-[12px] text-white/70 hover:text-white"
                        style={{ fontFamily: BODY_FONT }}
                      >
                        See all results for "{q.trim()}"
                      </button>
                    )}
                  </div>
                )}
              {!onSearchResults && q.trim().length < 2 && searchHistory.length > 0 && (
                <div className="absolute left-0 right-0 top-full mt-2 overflow-hidden rounded-[4px] border border-white/15 bg-[#141414]/[0.97] shadow-2xl backdrop-blur-md">
                  <div className="px-3 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wide text-white/50">
                    Recent searches
                  </div>
                  {searchHistory.slice(0, 6).map((query) => (
                    <button
                      key={query}
                      type="button"
                      onMouseDown={(event) => {
                        event.preventDefault();
                        setQ(query);
                        runSearch(query);
                      }}
                      className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-white/85 transition hover:bg-white/[0.08] hover:text-white"
                    >
                      <Clock3 size={15} className="shrink-0 text-white/50" />
                      <span className="truncate">{query}</span>
                    </button>
                  ))}
                </div>
              )}
            </form>
          </div>

          {/* Right-side icons — shared size/gap so Search, Bell, Discord stay aligned */}
          <div
            className="flex h-full shrink-0 items-center"
            style={{
              gap: tabletMode
                ? "clamp(10px, 1.2vmin, 16px)"
                : displayMode === "desktop"
                  ? "8px"
                  : "clamp(0.5rem, 1vw, 1rem)",
              marginLeft: "auto",
            }}
          >
            {/* Search - Desktop: Toggle */}
            <form
              onSubmit={submit}
              className="relative hidden items-center lg:flex"
              style={{ display: tabletViewport ? "none" : undefined }}
            >
              {(!searchOpen || !onSearchResults) && (
                <button
                  type="button"
                  onClick={() => {
                    if (searchOpen && !onSearchResults) {
                      setSearchOpen(false);
                      return;
                    }
                    setSearchOpen(true);
                    focusInput();
                  }}
                  aria-label={searchOpen && !onSearchResults ? "Close search" : "Open search"}
                  aria-expanded={searchOpen && !onSearchResults}
                  className={`group grid flex-none aspect-square place-items-center text-white/80 transition-colors hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-white ${
                    displayMode === "desktop" && !tabletMode
                      ? "h-[40px] w-[40px] rounded-none border-0 bg-transparent"
                      : tabletMode
                        ? "tablet-top-control h-9 w-9 rounded-full border border-white/[0.07]"
                        : "h-12 w-12 rounded-full border border-white/[0.07]"
                  }`}
                  style={{
                    backgroundColor:
                      displayMode === "desktop" && !tabletMode
                        ? "transparent"
                        : ambientIconBackground,
                    backdropFilter:
                      displayMode === "desktop" && !tabletMode
                        ? "none"
                        : "blur(18px) saturate(1.2)",
                    WebkitBackdropFilter:
                      displayMode === "desktop" && !tabletMode
                        ? "none"
                        : "blur(18px) saturate(1.2)",
                    width: tabletTopControlSize,
                    height: tabletTopControlSize,
                  }}
                >
                  {searchOpen && !onSearchResults ? (
                    <X
                      strokeWidth={2}
                      className="h-[20px] w-[20px]"
                      style={{ width: tabletTopIconSize, height: tabletTopIconSize }}
                    />
                  ) : (
                    <Search
                      strokeWidth={2}
                      className={`transition-transform duration-200 ease-out group-hover:-translate-y-0.5 group-hover:scale-110 group-active:scale-90 motion-reduce:transition-none ${tabletMode ? "h-[18px] w-[18px]" : "h-[18px] w-[18px] lg:h-5 lg:w-5"}`}
                      style={{ width: tabletTopIconSize, height: tabletTopIconSize }}
                    />
                  )}
                </button>
              )}

              {searchOpen && onSearchResults && (
                <div
                  className="flex w-[clamp(150px,20vw,240px)] items-center gap-2 rounded-full bg-white/10 px-3"
                  style={{
                    border: "1px solid rgba(255,255,255,0.28)",
                    backdropFilter: "blur(18px)",
                  }}
                >
                  <Search size={14} className="shrink-0" style={{ color: "#ffffff" }} />
                  <input
                    ref={desktopInputRef}
                    value={q}
                    onChange={(e) => setQ(e.target.value)}
                    onKeyDown={onKeyDown}
                    placeholder="Titles, people, genres"
                    className="wwave-search-input bg-transparent text-white placeholder:text-[#808080] outline-none py-1.5 w-full border-0 focus:outline-none focus-visible:outline-none focus-visible:shadow-none"
                    style={{
                      fontFamily: BODY_FONT,
                      fontSize: 14,
                      fontWeight: 400,
                      letterSpacing: "0.01em",
                      outline: "none",
                      boxShadow: "none",
                    }}
                  />
                  {q && (
                    <button
                      type="button"
                      aria-label="Clear search"
                      onClick={() => {
                        clearSearch();
                        if (!onSearchResults) setSearchOpen(false);
                      }}
                      className="shrink-0 text-white/70 hover:text-white transition-colors"
                    >
                      <X size={14} />
                    </button>
                  )}
                </div>
              )}
            </form>

            {/* Notifications */}
            <NotificationsBell />

            {user?.isGuest && (
              <div className="hidden sm:block">
                <GuestBadge />
              </div>
            )}

            {!user && (
              <Link
                to="/auth"
                className="hidden lg:inline-flex items-center gap-1.5 bg-[#E50914] hover:bg-[#831010] text-white px-3 py-1.5 rounded-[4px] transition-colors focus-visible:ring-2 focus-visible:ring-white"
                style={{
                  fontFamily: NF_FONT,
                  fontSize: 14,
                  fontWeight: 500,
                  letterSpacing: "0.02em",
                }}
              >
                <LogIn size={12} strokeWidth={2.5} /> Sign In
              </Link>
            )}

            {/* Profile dropdown */}
            {user && (
              <div
                className={`relative ${
                  tabletViewport
                    ? "hidden"
                    : `hidden lg:block ${displayMode === "desktop" ? "ml-0" : "ml-1.5 lg:ml-2.5"}`
                }`}
                onMouseEnter={tvMode ? undefined : () => setProfileOpen(true)}
                onMouseLeave={tvMode ? undefined : () => setProfileOpen(false)}
                onBlur={(event) => {
                  if (tvMode && !event.currentTarget.contains(event.relatedTarget as Node | null)) {
                    setProfileOpen(false);
                  }
                }}
                onKeyDown={(event) => {
                  if (
                    tvMode &&
                    ["Escape", "Backspace", "BrowserBack", "GoBack"].includes(event.key)
                  ) {
                    event.preventDefault();
                    event.stopPropagation();
                    setProfileOpen(false);
                  }
                }}
              >
                <button
                  type="button"
                  onClick={() => setProfileOpen((open) => !open)}
                  className="group flex items-center gap-1.5"
                  aria-label="Profile menu"
                  aria-expanded={profileOpen}
                  aria-haspopup="menu"
                  data-tv-focus-key="navbar-profile-menu"
                >
                  <span
                    aria-hidden="true"
                    className="relative inline-flex"
                    style={{ display: "inline-flex" }}
                  >
                    <div
                      className={`grid shrink-0 place-items-center overflow-hidden rounded-full bg-gradient-to-br from-[#E50914] to-[#7b0a0f] transition-transform duration-200 ease-out group-hover:scale-110 group-active:scale-95 motion-reduce:transition-none ${
                        tabletMode ? "h-6 w-6" : "h-8 w-8"
                      }`}
                      aria-hidden="true"
                    >
                      <span suppressHydrationWarning>
                        {mounted ? (
                          <AvatarIcon k={profile.avatar} size={tabletMode ? 12 : 16} />
                        ) : (
                          <AvatarIcon k="popcorn" size={tabletMode ? 12 : 16} />
                        )}
                      </span>
                    </div>
                  </span>
                  <ChevronDown
                    size={15}
                    strokeWidth={2.5}
                    className="text-white transition-transform duration-200 group-hover:scale-110"
                    style={{ transform: profileOpen ? "rotate(180deg)" : "rotate(0deg)" }}
                  />
                </button>

                {/* ── Redesigned dropdown (no caret, rounded panel, icon rows) ── */}
                <div
                  role="menu"
                  className="absolute right-0 top-full w-[252px] origin-top-right pt-2 transition-[opacity,transform] duration-200 ease-out"
                  style={{
                    fontFamily: NF_FONT,
                    opacity: profileOpen ? 1 : 0,
                    pointerEvents: profileOpen ? "auto" : "none",
                    transform: profileOpen
                      ? "translateY(0) scale(1)"
                      : "translateY(-4px) scale(0.98)",
                  }}
                >
                  <div
                    className="overflow-hidden rounded-xl border border-white/15 bg-[#181818]/95 p-1.5 shadow-[0_24px_60px_-12px_rgba(0,0,0,0.85)] backdrop-blur-xl"
                    style={{
                      backgroundImage: `radial-gradient(ellipse at 0% 0%, ${ambientMenuGlow} 0%, transparent 72%), linear-gradient(160deg, color-mix(in srgb, ${ambientColor} 22%, #29231f), color-mix(in srgb, ${ambientColor} 12%, #171615))`,
                      borderColor: `color-mix(in srgb, ${ambientColor} 24%, rgba(255, 255, 255, 0.15))`,
                      backdropFilter: "blur(24px) saturate(1.2)",
                      WebkitBackdropFilter: "blur(24px) saturate(1.2)",
                    }}
                  >
                    <div className="flex items-center gap-2.5 px-1.5 py-2">
                      <span className="grid h-[38px] w-[38px] shrink-0 place-items-center overflow-hidden rounded-full bg-black ring-1 ring-white/10">
                        <span suppressHydrationWarning className="contents">
                          {mounted ? (
                            <AvatarIcon k={profile.avatar} size={17} />
                          ) : (
                            <AvatarIcon k="popcorn" size={17} />
                          )}
                        </span>
                      </span>
                      <span className="min-w-0 flex-1 leading-tight">
                        <span className="block truncate text-[14px] font-bold text-white">
                          {mounted ? (profile.name ?? "My Profile") : "My Profile"}
                        </span>
                        <span className="block truncate text-[12px] font-bold text-white">
                          {user?.email ?? ""}
                        </span>
                      </span>
                    </div>

                    <div className="my-1.5 h-px bg-white/10" />

                    <div className="space-y-0.5">
                      {[
                        { to: "/profiles", label: "Manage Profiles", Icon: Users },
                        { to: "/my-space", label: "MySpace", Icon: UserRound },
                        { to: "/profile", label: "Settings", Icon: Settings },
                        ...(isElectronApp()
                          ? [{ to: "/downloads", label: "Downloads", Icon: Download }]
                          : []),
                        { to: "/faq", label: "Help Center", Icon: CircleHelp },
                      ].map(({ to, label, Icon }) => (
                        <Link
                          key={label}
                          to={to}
                          preload="viewport"
                          role="menuitem"
                          onClick={() => setProfileOpen(false)}
                          className={`${MENU_ITEM_CLASS} ${
                            to === "/profile" && isActivePath(path, "/profile") ? "bg-white/10" : ""
                          }`}
                        >
                          <Icon size={18} strokeWidth={2} className={MENU_ICON_CLASS} />
                          {label}
                        </Link>
                      ))}
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setProfileOpen(false);
                          setAppsOpen(true);
                        }}
                        className={MENU_ITEM_CLASS}
                      >
                        <Download size={18} strokeWidth={2} className={MENU_ICON_CLASS} />
                        Download our apps
                      </button>
                    </div>

                    <div className="my-1.5 h-px bg-white/10" />

                    <div className="p-1.5">
                      <button
                        type="button"
                        role="menuitem"
                        onClick={signOut}
                        className="group flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-[14px] font-bold text-white transition-colors hover:bg-[#E50914]/15 focus-visible:outline-none focus-visible:bg-[#E50914]/15"
                      >
                        <LogOut size={18} strokeWidth={2} className={MENU_ICON_CLASS} />
                        Sign out of WatchWave
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            )}

            <Link
              to="/my-space"
              aria-label="MySpace"
              className={`group grid flex-none aspect-square place-items-center rounded-full border border-white/[0.07] text-white transition-colors hover:text-white/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white ${
                tabletViewport ? "" : "lg:hidden"
              }               ${tabletMode ? "tablet-top-control h-9 w-9" : "h-12 w-12"}`}
              style={{
                backgroundColor: ambientIconBackground,
                backdropFilter: "blur(18px) saturate(1.2)",
                WebkitBackdropFilter: "blur(18px) saturate(1.2)",
                width: tabletTopControlSize,
                height: tabletTopControlSize,
              }}
            >
              <UserRound
                size={tabletMode ? 19 : 24}
                className="transition-transform duration-200 ease-out group-hover:-translate-y-0.5 group-hover:scale-110 group-hover:-rotate-6 group-active:scale-90 motion-reduce:transition-none"
                style={{ width: tabletTopIconSize, height: tabletTopIconSize }}
                strokeWidth={1.8}
                aria-hidden="true"
              />
            </Link>

            {/* Hamburger */}
            <button
              onClick={() => setMenu(true)}
              aria-label="Open menu"
              className={`group grid flex-none aspect-square place-items-center rounded-full border border-white/[0.07] text-white transition-colors hover:text-white/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white ${
                tabletMode ? "" : "lg:hidden"
              }               ${tabletMode ? "tablet-top-control h-9 w-9" : "h-12 w-12"}`}
              style={{
                backgroundColor: ambientIconBackground,
                backdropFilter: "blur(18px) saturate(1.2)",
                WebkitBackdropFilter: "blur(18px) saturate(1.2)",
                width: tabletTopControlSize,
                height: tabletTopControlSize,
              }}
            >
              <Menu
                className={`transition-transform duration-200 ease-out group-hover:scale-110 group-hover:rotate-6 group-active:scale-90 motion-reduce:transition-none ${tabletMode ? "h-[19px] w-[19px]" : "h-[26px] w-[26px] sm:h-5 sm:w-5"}`}
                style={{ width: tabletTopIconSize, height: tabletTopIconSize }}
              />
            </button>
          </div>
        </div>
      </header>

      <MobileBottomDock
        onSearch={() => {
          setSearchOpen(true);
          focusInput();
        }}
        alwaysVisible={navigationStyle === "dock"}
      />

      {searchOpen && !onSearchResults && (
        <>
          <button
            type="button"
            aria-label="Close search"
            onClick={() => setSearchOpen(false)}
            className="fixed inset-0 z-[110] bg-black/55 backdrop-blur-[7px]"
          />
          <div className="pointer-events-none fixed inset-x-0 top-[calc(84px+var(--safe-top,0px))] z-[120] px-4 lg:inset-0 lg:flex lg:items-center lg:justify-center lg:pt-0">
            <div className="pointer-events-auto mx-auto flex w-full max-w-[656px] flex-col gap-2">
            <form
              onSubmit={submit}
              className="min-w-0"
              role="search"
            >
              <div
                className="flex h-[48px] items-center gap-3 rounded-full px-4 text-white shadow-xl"
                style={{
                  background: "rgba(78,78,78,0.94)",
                  border: "none",
                }}
              >
                <input
                  ref={desktopInputRef}
                  autoComplete="off"
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  onKeyDown={onKeyDown}
                  placeholder="Search titles, people, genres"
                  aria-label="Search titles, people, and genres"
                  className="min-w-0 flex-1 bg-transparent py-2 text-[15px] font-medium text-white outline-none placeholder:text-white/70 focus-visible:outline-none"
                  style={{ fontFamily: BODY_FONT, outline: "none", boxShadow: "none", border: 0 }}
                />
                {q && (
                  <button
                    type="button"
                    aria-label="Clear search"
                    onClick={() => {
                      setQ("");
                      focusInput();
                    }}
                    className="grid h-8 w-8 shrink-0 place-items-center text-white/75 transition-colors hover:text-white"
                  >
                    <X size={17} />
                  </button>
                )}
                <button
                  type="submit"
                  aria-label="Search"
                  className="grid h-8 w-8 shrink-0 place-items-center border-l border-white/15 pl-3 text-white/90 transition-colors hover:text-white"
                >
                  <Search size={19} />
                </button>
              </div>

              <div className="mt-2">
                <QuickFilterBar filters={pendingFilters} onChange={setPendingFilters} />
              </div>

              <div
                className="mt-1.5 max-h-[min(70vh,620px)] overflow-y-auto rounded-[14px] bg-[#141414] py-3 shadow-2xl"
                style={{
                  maxHeight: mobileViewportHeight
                    ? Math.max(80, Math.min(620, mobileViewportHeight - 150))
                    : undefined,
                }}
              >
                {q.trim().length >= 2 ? (
                  <>
                    <div className="flex items-center gap-3 px-4 pb-2 pt-1 text-[14px] font-bold text-white">
                      <Search size={17} strokeWidth={1.8} className="text-white/75" />
                      <span>Suggestions</span>
                    </div>
                    {correction && (
                      <button
                        type="button"
                        onMouseDown={(e) => {
                          e.preventDefault();
                          setQ(correction);
                        }}
                        className="w-full px-4 py-2 text-left text-[13px] text-white/70 hover:bg-white/[0.08] hover:text-white"
                        style={{ fontFamily: BODY_FONT }}
                      >
                        Did you mean <span className="font-bold text-white">{correction}</span>?
                      </button>
                    )}
                    {suggestLoading && suggestions.length === 0 ? (
                      <div className="px-4 py-3 text-sm text-white/55">Searching…</div>
                    ) : (
                      suggestions.map((suggestion, index) => {
                        const item = suggestion.item;
                        const year = item.year || item.releaseDate?.slice(0, 4) || "";
                        const kind =
                          item.type === "tv" ? "Series" : item.type === "anime" ? "Anime" : "Movie";
                        return (
                          <button
                            key={`${item.type}-${item.id}`}
                            type="button"
                            onMouseEnter={tvMode ? undefined : () => setActiveSuggestion(index)}
                            onMouseDown={(event) => {
                              event.preventDefault();
                              goToTitle(item);
                            }}
                            className="flex min-h-[44px] w-full items-center gap-3 px-4 py-1 text-left transition-colors hover:bg-white/[0.08]"
                            style={{
                              background:
                                activeSuggestion === index ? "rgba(255,255,255,0.08)" : undefined,
                              fontFamily: BODY_FONT,
                            }}
                          >
                            <Search
                              size={17}
                              strokeWidth={1.8}
                              className="shrink-0 text-white/75"
                            />
                            <span className="min-w-0 flex-1 truncate text-[15px] font-bold text-white">
                              {item.title}
                            </span>
                            <span className="shrink-0 text-[13px] font-semibold text-white/55">
                              {[year, kind].filter(Boolean).join(" ")}
                            </span>
                            <span className="h-[38px] w-[27px] shrink-0 overflow-hidden rounded-[3px] bg-white/5">
                              {item.poster ? (
                                <img
                                  src={item.poster}
                                  alt=""
                                  loading="lazy"
                                  className="h-full w-full object-cover"
                                />
                              ) : null}
                            </span>
                          </button>
                        );
                      })
                    )}
                    {suggestions.length > 0 && (
                      <button
                        type="button"
                        onMouseDown={(event) => {
                          event.preventDefault();
                          runSearch(q);
                        }}
                        className="mt-1 w-full px-4 py-2 text-left text-[13px] font-medium text-white/65 hover:bg-white/[0.08] hover:text-white"
                      >
                        See all results for “{q.trim()}”
                      </button>
                    )}
                  </>
                ) : (
                  <>
                    {searchHistory.length > 0 && (
                      <div className="mb-2">
                        <div className="flex items-center gap-3 px-4 pb-2 pt-1 text-[14px] font-bold text-white">
                          <Clock3 size={17} strokeWidth={1.8} className="text-white/75" />
                          <span>Recent searches</span>
                        </div>
                        {searchHistory.slice(0, 6).map((query) => (
                          <button
                            key={query}
                            type="button"
                            onMouseDown={(event) => {
                              event.preventDefault();
                              setQ(query);
                              runSearch(query);
                            }}
                            className="flex min-h-[42px] w-full items-center gap-3 px-4 py-1 text-left text-[15px] font-medium text-white/80 transition-colors hover:bg-white/[0.08] hover:text-white"
                          >
                            <Clock3 size={16} className="shrink-0 text-white/55" />
                            <span className="truncate">{query}</span>
                          </button>
                        ))}
                      </div>
                    )}
                    <div className="flex items-center gap-3 px-4 pb-2 pt-1 text-[14px] font-bold text-white">
                      <Clock3 size={17} strokeWidth={1.8} className="text-white/75" />
                      <span>History</span>
                    </div>
                    {watchedHistory.slice(0, 8).map((item) => {
                      const year = item.year || item.releaseDate?.slice(0, 4) || "";
                      const kind =
                        item.type === "tv" ? "Series" : item.type === "anime" ? "Anime" : "Movie";
                      return (
                        <button
                          key={`${item.type}-${item.id}`}
                          type="button"
                          onMouseDown={(event) => {
                            event.preventDefault();
                            goToTitle(item);
                          }}
                          className="flex min-h-[44px] w-full items-center gap-3 px-4 py-1 text-left transition-colors hover:bg-white/[0.08]"
                          style={{ fontFamily: BODY_FONT }}
                        >
                          <Search size={17} strokeWidth={1.8} className="shrink-0 text-white/75" />
                          <span className="min-w-0 flex-1 truncate text-[15px] font-bold text-white">
                            {item.title}
                          </span>
                          <span className="shrink-0 text-[13px] font-semibold text-white/55">
                            {[year, kind].filter(Boolean).join(" ")}
                          </span>
                          <span className="h-[38px] w-[27px] shrink-0 overflow-hidden rounded-[3px] bg-white/5">
                            {item.poster ? (
                              <img
                                src={item.poster}
                                alt=""
                                loading="lazy"
                                className="h-full w-full object-cover"
                              />
                            ) : null}
                          </span>
                        </button>
                      );
                    })}
                    {watchedHistory.length === 0 && (
                      <p className="px-4 py-3 text-sm text-white/50">
                        Your recently watched titles will appear here.
                      </p>
                    )}
                  </>
                )}
              </div>
            </form>
            </div>
          </div>
        </>
      )}

      {/* ── Mobile menu ──────────────────────────── */}
      {menu && (
        <div
          className={`fixed inset-0 z-[200] flex flex-col bg-[#141414] ${
            tabletMode ? "" : "lg:hidden"
          }`}
          style={{ paddingTop: "var(--safe-top, 0px)" }}
        >
          <div className="flex justify-between items-center px-[4%] h-[68px] shrink-0">
            <WatchWaveLogo
              alt="WatchWave"
              className="h-[58px] w-12 object-contain"
            />
            <button onClick={() => setMenu(false)} className="text-white" aria-label="Close menu">
              <X size={26} />
            </button>
          </div>

          {/* whole drawer body scrolls, not just the links */}
          <div className="flex min-h-0 flex-1 items-center justify-center overflow-y-auto overscroll-contain">
            <div className="flex w-full flex-col items-center gap-2 px-[6%] pb-8">
              {/* Profiles — same actions as desktop dropdown */}
              <div className="flex w-full max-w-[420px] flex-col items-center gap-1">
                <Link
                  to="/profiles"
                  onClick={() => setMenu(false)}
                  className="flex w-full items-center justify-center gap-4 px-5 py-3 text-white"
                  aria-label="Switch profiles"
                >
                  <div className="grid h-[76px] w-[76px] shrink-0 place-items-center overflow-hidden rounded-[10px] bg-gradient-to-br from-[#E50914] to-[#7b0a0f]">
                    <span suppressHydrationWarning>
                      {mounted ? (
                        <AvatarIcon k={profile.avatar} size={28} />
                      ) : (
                        <AvatarIcon k="popcorn" size={28} />
                      )}
                    </span>
                  </div>
                  <div className="min-w-0 flex flex-col items-center text-center">
                    <span
                      className="truncate"
                      style={{
                        fontFamily: NF_FONT,
                        fontSize: 22,
                        fontWeight: 700,
                        letterSpacing: "0.02em",
                      }}
                    >
                      {mounted ? (profile.name ?? "My Profile") : "My Profile"}
                    </span>
                    <span
                      className="text-white/85"
                      style={{
                        fontFamily: NF_FONT,
                        fontSize: 16,
                        fontWeight: 500,
                        letterSpacing: "0.02em",
                      }}
                    >
                      Switch Profiles
                    </span>
                  </div>
                </Link>
              </div>

              <Link
                to="/categories"
                search={{ create: false }}
                onClick={() => setMenu(false)}
                className="flex w-full max-w-[420px] items-center justify-center py-3 text-white"
              >
                <span
                  style={{
                    fontFamily: NF_FONT,
                    fontSize: 22,
                    fontWeight: 700,
                    letterSpacing: "0.02em",
                  }}
                >
                  Categories
                </span>
              </Link>

              <Link
                to="/profile"
                preload="viewport"
                onClick={() => setMenu(false)}
                className="flex w-full max-w-[420px] items-center justify-center py-3 text-white"
              >
                <span
                  style={{
                    fontFamily: NF_FONT,
                    fontSize: 22,
                    fontWeight: 700,
                    letterSpacing: "0.02em",
                  }}
                >
                  Settings
                </span>
              </Link>
              {isAndroidApp() && (
                <Link
                  to="/downloads"
                  preload="viewport"
                  onClick={() => setMenu(false)}
                  className="flex w-full max-w-[420px] items-center justify-center py-3 text-white"
                >
                  <span
                    style={{
                      fontFamily: NF_FONT,
                      fontSize: 22,
                      fontWeight: 700,
                      letterSpacing: "0.02em",
                    }}
                  >
                    Downloads
                  </span>
                </Link>
              )}
              {user ? (
                <button
                  onClick={signOut}
                  className="py-2 text-center text-white/90 transition-colors hover:text-white"
                  style={{
                    fontFamily: NF_FONT,
                    fontSize: 15,
                    fontWeight: 500,
                    letterSpacing: "0.02em",
                  }}
                >
                  Sign Out
                </button>
              ) : (
                <Link
                  to="/auth"
                  onClick={() => setMenu(false)}
                  className="bg-[#E50914] hover:bg-[#831010] text-white px-4 py-2 rounded-[4px] text-center transition-colors"
                  style={{
                    fontFamily: NF_FONT,
                    fontSize: 15,
                    fontWeight: 500,
                    letterSpacing: "0.02em",
                  }}
                >
                  Sign In
                </Link>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ── Sign-out confirmation ────────────────────────────── */}
      {signOutConfirm && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="pf-signout-title"
          className="fixed inset-0 z-[400] bg-black/85 grid place-items-center p-4"
          onClick={() => !signingOut && setSignOutConfirm(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm bg-zinc-950 border border-white/10 rounded-xl p-6 text-white shadow-2xl"
          >
            <h2
              id="pf-signout-title"
              className="text-xl font-display font-bold"
              style={{ letterSpacing: "0.06em" }}
            >
              Sign out of WatchWave?
            </h2>
            <p className="mt-2 text-sm text-white/70 leading-relaxed">
              You'll be signed out on this device and your saved session, remembered email and
              cached data will be cleared. Your account and cloud-synced list are safe.
            </p>
            <div className="mt-6 flex flex-col-reverse sm:flex-row gap-2">
              <button
                onClick={() => setSignOutConfirm(false)}
                disabled={signingOut}
                className="flex-1 bg-white/10 hover:bg-white/20 text-white font-semibold py-2.5 rounded focus-visible:ring-2 focus-visible:ring-white disabled:opacity-60"
              >
                Cancel
              </button>
              <button
                onClick={confirmSignOut}
                disabled={signingOut}
                className="flex-1 bg-[#E50914] hover:brightness-110 text-white font-semibold py-2.5 rounded focus-visible:ring-2 focus-visible:ring-white disabled:opacity-60 inline-flex items-center justify-center gap-2"
              >
                {signingOut && (
                  <span className="w-4 h-4 border-2 border-white/60 border-t-transparent rounded-full animate-spin" />
                )}
                {signingOut ? "Signing out…" : "Sign out"}
              </button>
            </div>
          </div>
        </div>
      )}

      <AppDownloadModal open={appsOpen} onClose={() => setAppsOpen(false)} />

      {/* Discord Servers Modal — same style as AppDownloadModal */}
      {discordOpen && (
        <div
          className="fixed inset-0 z-[999] grid place-items-center bg-black/80 backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setDiscordOpen(false)}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-white/10 bg-[#141414] p-5 sm:p-6 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 mb-4">
              <div className="flex items-center gap-3">
                <span className="grid place-items-center w-10 h-10 rounded-lg bg-[#5865F2]/15 text-[#5865F2]">
                  <DiscordIcon className="w-6 h-6" />
                </span>
                <div>
                  <h2 className="text-lg sm:text-xl font-semibold text-white">Join our Discord</h2>
                  <p className="text-sm text-white/65 mt-0.5">Our community servers</p>
                </div>
              </div>
              <button
                onClick={() => setDiscordOpen(false)}
                aria-label="Close"
                className="shrink-0 grid place-items-center w-8 h-8 rounded-full text-white/60 hover:text-white hover:bg-white/10 transition"
              >
                <X size={18} />
              </button>
            </div>

            <div className="space-y-2.5">
              {/* WatchWave — Primary */}
              <a
                href={DISCORD_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-3 rounded-xl border border-[#5865F2]/30 bg-[#5865F2]/10 hover:bg-[#5865F2]/20 hover:border-[#5865F2]/50 transition p-3"
              >
                <span className="grid place-items-center w-10 h-10 rounded-lg bg-[#5865F2]/20 text-[#5865F2]">
                  <DiscordIcon className="w-6 h-6" />
                </span>
                <span className="min-w-0">
                  <span className="block font-medium text-white text-sm">WatchWave</span>
                  <span className="block text-xs text-[#5865F2]">Primary Community</span>
                </span>
              </a>

              {/* Vidrift */}
              <a
                href={VIDRIFT_DISCORD}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-3 rounded-xl border border-white/10 bg-white/5 hover:bg-white/10 hover:border-white/25 transition p-3"
              >
                <span className="grid place-items-center w-10 h-10 rounded-lg bg-white/10 text-white/50">
                  <DiscordIcon className="w-5 h-5" />
                </span>
                <span className="min-w-0">
                  <span className="block font-medium text-white text-sm">Vidrift</span>
                  <span className="block text-xs text-white/60">Movies, TV Shows & Anime</span>
                </span>
              </a>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
