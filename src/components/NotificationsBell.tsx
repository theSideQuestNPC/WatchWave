// Navbar notification bell: a count badge for anything the user hasn't seen,
// and a dropdown feed of release / new-episode reminders.
//
// Content comes from the user's release-day movie alerts and episodes TMDB
// confirms have aired, combined with the titles they track. The navbar
// bell loads those shared calendar queries at app startup, so notifications are
// ready without requiring a visit to the Upcoming page.
//
// Look: a compact circular count badge and an ambient, translucent dropdown
// with release-day sections and quiet grey supporting text.
import { useEffect, useRef, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { Bell, BellRing, CheckCheck, Film } from "lucide-react";
import {
  getSeenKeys,
  dismissNotifications,
  markNotificationSeen,
  type AppNotification,
} from "@/lib/notifications";
import { notify } from "@/lib/notify";
import { useTitleModalActions } from "@/lib/titleModalContext";
import { useNotificationsFeed } from "@/lib/useNotificationsFeed";
import {
  AmbientColorContext,
  DEFAULT_AMBIENT,
  DEFAULT_CHROME_AMBIENT,
} from "@/lib/continuousAmbient";
import { useContext } from "react";
import { useDisplayMode } from "@/lib/displayMode";
import { useSpoilerShieldActive } from "@/lib/experimentalFeatures";
import { isEpisodeSpoilerHidden, revealEpisode } from "@/lib/spoilerShield";

const NF_FONT = '"Inter Variable", system-ui, sans-serif';
type NotificationFilter = "all" | "unread";

function getEpisodeCoordinates(notification: AppNotification) {
  const seasonEpisode = notification.episodeTag?.match(/^Season (\d+), Episode (\d+)$/);
  if (seasonEpisode) {
    return { season: Number(seasonEpisode[1]), episode: Number(seasonEpisode[2]) };
  }
  const animeEpisode = notification.episodeTag?.match(/^Episode (\d+)$/);
  return animeEpisode ? { season: 0, episode: Number(animeEpisode[1]) } : null;
}

export function NotificationsBell() {
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState<NotificationFilter>("all");
  const [compactViewport, setCompactViewport] = useState(false);
  const [spoilerTick, setSpoilerTick] = useState(0);
  const navigate = useNavigate();
  const { resolved: displayMode, tabletViewport } = useDisplayMode();
  const tabletMode = displayMode === "tablet" || tabletViewport;
  const ambientColor = useContext(AmbientColorContext);
  const ambientIconBackground =
    ambientColor === DEFAULT_AMBIENT
      ? `color-mix(in srgb, ${DEFAULT_CHROME_AMBIENT} 58%, #000000)`
      : `color-mix(in srgb, ${ambientColor} 58%, #000000)`;
  const ambientGlow =
    ambientColor === DEFAULT_AMBIENT
      ? "rgba(229, 9, 20, 0.14)"
      : `color-mix(in srgb, ${ambientColor} 36%, transparent)`;

  const { feed, seen, unread, loading } = useNotificationsFeed();
  const { open: openTitleModal } = useTitleModalActions();
  const spoilerShieldActive = useSpoilerShieldActive();
  const wrapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const update = () => setSpoilerTick((value) => value + 1);
    window.addEventListener("ww-spoiler-reveal", update);
    window.addEventListener("pf-storage", update);
    window.addEventListener("pf-title-state", update);
    window.addEventListener("pf-active-profile", update);
    return () => {
      window.removeEventListener("ww-spoiler-reveal", update);
      window.removeEventListener("pf-storage", update);
      window.removeEventListener("pf-title-state", update);
      window.removeEventListener("pf-active-profile", update);
    };
  }, []);

  useEffect(() => {
    const query = window.matchMedia("(max-width: 1023px)");
    const updateViewport = () => setCompactViewport(query.matches);
    updateViewport();
    query.addEventListener("change", updateViewport);
    return () => query.removeEventListener("change", updateViewport);
  }, []);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  useEffect(() => {
    for (const notification of feed) {
      if (
        !notification.tracked ||
        notification.daysLeft !== 0 ||
        getSeenKeys().has(notification.key)
      ) {
        continue;
      }

      const id = Number(notification.id);
      if (!Number.isFinite(id)) continue;
      markNotificationSeen(notification.key);
      const episode = getEpisodeCoordinates(notification);
      const hidden =
        spoilerShieldActive &&
        episode !== null &&
        isEpisodeSpoilerHidden(
          notification.type,
          Number(notification.id),
          episode.season,
          episode.episode,
          true,
        );
      notify.info(notification.headline, {
        description: [
          notification.title,
          hidden ? "Hidden to avoid spoilers" : notification.episodeTitle,
        ]
          .filter(Boolean)
          .join(" · "),
        duration: 8000,
        action: {
          label: hidden ? "Reveal" : "View",
          onClick: () => {
            if (hidden && episode) {
              revealEpisode(notification.type, id, episode.season, episode.episode);
            }
            openTitleModal(notification.type, id);
          },
        },
      });
    }
  }, [feed, openTitleModal, seen, spoilerShieldActive]);

  const toggle = () => {
    if (window.matchMedia("(max-width: 1023px)").matches) {
      navigate({ to: "/notifications" });
      return;
    }
    setOpen((v) => !v);
  };

  const handleOpen = (n: AppNotification) => {
    markNotificationSeen(n.key);
    setOpen(false);
    // Notifications open the details page so the user sees context first; the modal's
    // play section is one tap away once the sheet is open.
    openTitleModal(n.type, Number(n.id));
  };

  const badgeLabel = unread.length > 99 ? "99+" : String(unread.length);
  const minimalDesktopButton = displayMode === "desktop" && !compactViewport && !tabletMode;
  const tabletControlSize = tabletMode ? "clamp(48px, calc(44px + 1.2vmin), 56px)" : undefined;
  const tabletIconSize = tabletMode ? "clamp(23px, calc(21px + 0.55vmin), 28px)" : undefined;
  const visibleFeed =
    filter === "unread" ? feed.filter((notification) => !seen.has(notification.key)) : feed;

  return (
    <div
      className={`relative ${
        displayMode === "desktop" ? "ml-0 mr-[2px]" : "ml-0.5 md:ml-1 lg:ml-1.5"
      }`}
      ref={wrapRef}
    >
      <button
        type="button"
        onClick={toggle}
        aria-label={unread.length > 0 ? `Notifications, ${unread.length} unread` : "Notifications"}
        aria-expanded={open}
        aria-haspopup="true"
        title="Notifications"
        className={`group relative grid flex-none aspect-square place-items-center text-white/80 transition-colors hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white ${
          minimalDesktopButton
            ? "h-[40px] w-[40px] rounded-none border-0 bg-transparent"
            : tabletMode
              ? "tablet-top-control h-9 w-9 rounded-full border border-white/[0.07]"
              : "h-12 w-12 rounded-full border border-white/[0.07]"
        }`}
        style={{
          backgroundColor: minimalDesktopButton ? "transparent" : ambientIconBackground,
          backdropFilter: minimalDesktopButton ? "none" : "blur(18px) saturate(1.2)",
          WebkitBackdropFilter: minimalDesktopButton ? "none" : "blur(18px) saturate(1.2)",
          width: tabletControlSize,
          height: tabletControlSize,
        }}
      >
        <Bell
          className="h-[22px] w-[22px] transition-transform duration-200 ease-out group-hover:-rotate-12 group-hover:scale-110 group-active:scale-90 motion-reduce:transition-none sm:h-5 sm:w-5"
          style={{ width: tabletIconSize, height: tabletIconSize }}
          strokeWidth={2}
        />

        {unread.length > 0 && (
          // Keep the count badge anchored to the bell and circular at every count.
          <span
            className="absolute grid place-items-center bg-[#E50914] text-white font-bold tabular-nums pointer-events-none"
            style={{
              fontFamily: NF_FONT,
              top: -3,
              right: -3,
              width: tabletMode
                ? "clamp(20px, calc(16px + 0.8vmin), 26px)"
                : "clamp(20px, calc(18px + 0.45vw), 24px)",
              height: tabletMode
                ? "clamp(20px, calc(16px + 0.8vmin), 26px)"
                : "clamp(20px, calc(18px + 0.45vw), 24px)",
              padding: 0,
              borderRadius: "50%",
              fontSize: tabletMode
                ? "clamp(11px, calc(9px + 0.3vmin), 13px)"
                : "clamp(11px, calc(10px + 0.15vw), 12px)",
              lineHeight: 1,
              letterSpacing: "-0.04em",
              boxSizing: "border-box",
            }}
            suppressHydrationWarning
          >
            {badgeLabel}
          </span>
        )}
      </button>

      <div
        className="absolute right-0 top-full pt-3 z-[210] transition-[opacity,transform] duration-200 ease-out"
        style={{
          width: "min(calc(100vw - 24px), 480px)",
          opacity: open ? 1 : 0,
          visibility: open ? "visible" : "hidden",
          pointerEvents: open ? "auto" : "none",
          transform: open ? "translateY(0)" : "translateY(-6px)",
        }}
      >
        <div
          className="relative overflow-hidden rounded-xl border border-white/[0.12] shadow-2xl shadow-black/70"
          style={{
            backgroundImage: `radial-gradient(ellipse at 0% 0%, ${ambientGlow} 0%, transparent 62%), linear-gradient(160deg, rgba(31, 30, 36, 0.97), rgba(13, 13, 15, 0.985))`,
            backdropFilter: "blur(28px) saturate(1.25)",
            WebkitBackdropFilter: "blur(28px) saturate(1.25)",
          }}
        >
          <div className="flex items-center justify-between px-4 pb-3 pt-4 sm:px-5">
            <h2
              className="text-[17px] font-bold leading-none text-white"
              style={{ fontFamily: NF_FONT }}
            >
              Notifications
            </h2>
            <button
              type="button"
              onClick={() => dismissNotifications(feed.map((n) => n.key))}
              disabled={unread.length === 0}
              aria-label="Mark all notifications as read"
              title={unread.length > 0 ? "Mark all as read" : "All caught up"}
              className="grid h-8 w-8 place-items-center rounded-full text-white/70 transition hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white disabled:cursor-default disabled:text-white/35"
            >
              <CheckCheck size={19} strokeWidth={2} />
            </button>
          </div>

          <div className="px-4 pb-3 sm:px-5">
            <div
              role="tablist"
              aria-label="Filter notifications"
              className="inline-flex items-center gap-1 rounded-full bg-white/[0.09] p-1"
            >
              {(["all", "unread"] as const).map((option) => (
                <button
                  key={option}
                  type="button"
                  role="tab"
                  aria-selected={filter === option}
                  onClick={() => setFilter(option)}
                  className={`min-w-[82px] rounded-full px-3.5 py-1.5 text-[13px] font-semibold capitalize transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white ${
                    filter === option
                      ? "bg-white/[0.88] text-[#171719] shadow-sm"
                      : "text-white/75 hover:text-white"
                  }`}
                  style={{ fontFamily: NF_FONT }}
                >
                  {option}
                </button>
              ))}
            </div>
          </div>

          <div
            className="max-h-[min(70vh,680px)] overflow-y-auto overscroll-contain"
            style={{ scrollbarWidth: "thin", scrollbarColor: "#4d4d4d transparent" }}
          >
            {loading && feed.length === 0 ? (
              <div>
                {Array.from({ length: 4 }).map((_, i) => (
                  <div key={i} className="flex gap-3 rounded-lg px-4 py-3">
                    <div className="h-[58px] w-[103px] rounded-md skeleton shrink-0" />
                    <div className="flex-1 space-y-2 pt-1.5">
                      <div className="h-3 w-3/4 rounded skeleton" />
                      <div className="h-2.5 w-1/2 rounded skeleton" />
                      <div className="h-2.5 w-1/3 rounded skeleton" />
                    </div>
                  </div>
                ))}
              </div>
            ) : visibleFeed.length === 0 ? (
              <div className="px-6 py-10 text-center">
                <p
                  className="text-[15px] text-white/80"
                  style={{ fontFamily: NF_FONT, fontWeight: 500 }}
                >
                  {filter === "unread" && feed.length > 0
                    ? "You're all caught up"
                    : "No new notifications"}
                </p>
                <p
                  className="mt-1.5 text-[13px] text-white leading-relaxed"
                  style={{ fontFamily: NF_FONT }}
                >
                  Add a movie, show or anime to My List and we'll tell you when it arrives.
                </p>
              </div>
            ) : (
              <div className="px-3 pb-2 sm:px-4">
                <h3
                  className="pb-1 pt-1 text-[13px] font-semibold text-white/75"
                  style={{ fontFamily: NF_FONT }}
                >
                  Today
                </h3>
                <ul className="space-y-1">
                  {visibleFeed.map((n) => {
                    void spoilerTick;
                    const isNew = !seen.has(n.key);
                    const episode = getEpisodeCoordinates(n);
                    const hidden =
                      spoilerShieldActive &&
                      episode !== null &&
                      isEpisodeSpoilerHidden(
                        n.type,
                        Number(n.id),
                        episode.season,
                        episode.episode,
                        true,
                      );
                    const episodeTag = n.episodeTag?.replace(
                      /^Season (\d+), Episode (\d+)$/,
                      "S$1 E$2",
                    );
                    const details =
                      episodeTag || n.episodeTitle
                        ? [
                            "New episode",
                            episodeTag,
                            hidden ? "Hidden to avoid spoilers" : n.episodeTitle,
                          ]
                            .filter(Boolean)
                            .join(" · ")
                        : n.headline;
                    return (
                      <li
                        key={n.key}
                        className="flex items-center gap-3 rounded-lg px-1.5 py-2 transition-colors hover:bg-white/[0.07]"
                      >
                        <span
                          aria-hidden="true"
                          className="grid h-[72px] w-12 shrink-0 place-items-center overflow-hidden rounded-md bg-white/[0.08] text-white/35"
                        >
                          {n.poster || n.backdrop ? (
                            <img
                              src={n.poster || n.backdrop || ""}
                              alt=""
                              loading="lazy"
                              decoding="async"
                              className="h-full w-full object-cover"
                            />
                          ) : (
                            <Film size={18} />
                          )}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleOpen(n)}
                          className="min-w-0 flex-1 text-left focus-visible:outline-none focus-visible:underline"
                        >
                          <span className="block truncate text-[14px] font-bold leading-snug text-white">
                            {n.title}
                          </span>
                          <span className="mt-1 block truncate text-[12px] font-semibold leading-snug text-white/60">
                            {details}
                          </span>
                        </button>
                        {hidden && episode && (
                          <button
                            type="button"
                            aria-label={`Reveal episode ${episode.episode}`}
                            onClick={() =>
                              revealEpisode(n.type, Number(n.id), episode.season, episode.episode)
                            }
                            className="shrink-0 rounded-md bg-[#2d2d2d] px-2 py-1 text-[13px] font-bold text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
                          >
                            Reveal
                          </button>
                        )}
                        <button
                          type="button"
                          aria-label={isNew ? "Mark notification as read" : "Notification read"}
                          title={isNew ? "Mark as read" : "Read"}
                          onClick={() => markNotificationSeen(n.key)}
                          className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-white/[0.11] text-white/75 transition-colors hover:bg-white/[0.18] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
                        >
                          {isNew ? (
                            <BellRing size={16} strokeWidth={2} />
                          ) : (
                            <Bell size={16} strokeWidth={2} />
                          )}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
