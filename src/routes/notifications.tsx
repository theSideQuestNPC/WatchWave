import { createFileRoute } from "@tanstack/react-router";
import { Bell, BellRing } from "lucide-react";
import {
  dismissNotifications,
  markNotificationSeen,
  type AppNotification,
} from "@/lib/notifications";
import { useNotificationsFeed } from "@/lib/useNotificationsFeed";
import { useTitleModalActions } from "@/lib/titleModalContext";
import { useSpoilerShieldActive } from "@/lib/experimentalFeatures";
import { isEpisodeSpoilerHidden, revealEpisode } from "@/lib/spoilerShield";
import { useEffect, useState } from "react";

export const Route = createFileRoute("/notifications")({
  component: NotificationsPage,
  head: () => ({ meta: [{ title: "Notifications — WatchWave" },
      { name: "description", content: "See your WatchWave title updates and notifications." },
      { property: "og:title", content: "Notifications — WatchWave" },
      { property: "og:description", content: "See your WatchWave title updates and notifications." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ] }),
});

const NF_FONT = '"Inter Variable", system-ui, sans-serif';
function NotificationsPage() {
  const { feed, seen, unread, loading } = useNotificationsFeed();
  const { open: openTitleModal } = useTitleModalActions();
  const [spoilerTick, setSpoilerTick] = useState(0);
  const spoilerShieldActive = useSpoilerShieldActive();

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

  const openNotification = (notification: AppNotification) => {
    markNotificationSeen(notification.key);
    openTitleModal(notification.type, Number(notification.id));
  };

  return (
    <main className="ww-page-enter min-h-screen px-4 pb-16 pt-24 text-white md:px-12">
      <div className="mx-auto max-w-5xl">
        <div className="mb-6 flex flex-wrap items-end justify-between gap-4 border-b border-white/10 pb-5">
          <div>
            <h1 className="text-3xl font-bold md:text-4xl" style={{ fontFamily: NF_FONT }}>
              Notifications
            </h1>
          </div>
          <div
            className={`flex items-center gap-4 ${
              feed.length === 0 && !loading ? "w-full justify-center pt-5" : ""
            }`}
          >
            {unread.length > 0 && (
              <button
                type="button"
                onClick={() => dismissNotifications(feed.map((item) => item.key))}
                className="text-sm font-semibold text-white/65 transition hover:text-white"
              >
                Mark all as read
              </button>
            )}
          </div>
        </div>

        {loading && feed.length === 0 ? (
          <div className="space-y-3" aria-label="Loading notifications">
            {Array.from({ length: 5 }, (_, index) => (
              <div key={index} className="flex animate-pulse gap-4 rounded-xl bg-white/[0.04] p-4">
                <div className="h-[82px] w-[146px] shrink-0 rounded-lg bg-white/10" />
                <div className="flex-1 space-y-3 py-2">
                  <div className="h-4 w-2/3 rounded bg-white/10" />
                  <div className="h-3 w-1/2 rounded bg-white/10" />
                  <div className="h-3 w-1/3 rounded bg-white/10" />
                </div>
              </div>
            ))}
          </div>
        ) : feed.length === 0 ? (
          <div className="px-2 py-12 text-center">
            <h2 className="text-lg font-semibold">No new notifications</h2>
            <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-white">
              Add a movie, show, or anime to My List and we’ll let you know when it arrives.
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-white/10">
            {feed.map((notification) => {
              void spoilerTick;
              const soon = notification.daysLeft <= 0;
              const tvEpisode = notification.episodeTag?.match(/^Season (\d+), Episode (\d+)$/);
              const animeEpisode = notification.episodeTag?.match(/^Episode (\d+)$/);
              const episode = tvEpisode
                ? { season: Number(tvEpisode[1]), number: Number(tvEpisode[2]) }
                : animeEpisode
                  ? { season: 0, number: Number(animeEpisode[1]) }
                  : null;
              const hidden =
                spoilerShieldActive &&
                episode !== null &&
                isEpisodeSpoilerHidden(
                  notification.type,
                  Number(notification.id),
                  episode.season,
                  episode.number,
                  true,
                );
              const details = [
                notification.episodeTag,
                hidden ? "Hidden to avoid spoilers" : notification.episodeTitle,
                !notification.episodeTag && !notification.episodeTitle
                  ? `${notification.dateLabel} · ${notification.type === "movie" ? "Movie" : notification.type === "tv" ? "TV" : "Anime"}`
                  : null,
              ]
                .filter(Boolean)
                .join(" · ");
              return (
                <li
                  key={notification.key}
                  className="flex min-h-[72px] items-center gap-3 border-b border-white/[0.06] px-2 py-3 sm:gap-4"
                >
                  <span
                    aria-hidden="true"
                    className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-white/[0.11] text-white/85"
                  >
                    <Bell size={18} strokeWidth={2} />
                  </span>
                  <button
                    type="button"
                    onClick={() => openNotification(notification)}
                    className="min-w-0 flex-1 text-left focus-visible:outline-none focus-visible:underline"
                  >
                    <span
                      className={`block truncate text-base leading-tight ${
                        !seen.has(notification.key)
                          ? "font-bold text-white"
                          : "font-semibold text-white/80"
                      }`}
                      style={{ fontFamily: NF_FONT }}
                    >
                      {notification.title}
                    </span>
                    <span
                      className={`mt-1 block truncate text-sm font-bold ${
                        soon ? "text-white/75" : "text-white/60"
                      }`}
                      style={{ fontFamily: NF_FONT }}
                    >
                      {details}
                    </span>
                  </button>
                  {hidden && episode && (
                    <button
                      type="button"
                      aria-label={`Reveal episode ${episode.number}`}
                      onClick={() =>
                        revealEpisode(
                          notification.type,
                          Number(notification.id),
                          episode.season,
                          episode.number,
                        )
                      }
                      className="shrink-0 rounded-md bg-[#2d2d2d] px-2 py-1 text-[13px] font-bold text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
                    >
                      Reveal
                    </button>
                  )}
                  <button
                    type="button"
                    aria-label={
                      seen.has(notification.key) ? "Notification read" : "Mark notification as read"
                    }
                    title={seen.has(notification.key) ? "Read" : "Mark as read"}
                    onClick={() => markNotificationSeen(notification.key)}
                    className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-white/[0.11] text-white/75 transition hover:bg-white/[0.18] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
                  >
                    {seen.has(notification.key) ? (
                      <Bell size={17} strokeWidth={2} />
                    ) : (
                      <BellRing size={17} strokeWidth={2} />
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </main>
  );
}
