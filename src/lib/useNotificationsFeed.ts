import { useEffect, useMemo, useState } from "react";
import { api, type MediaItem } from "@/lib/api";
import { useQuery } from "@/lib/dataFetch";
import { buildNotifications, useDismissedKeys, useSeenKeys, useToday } from "@/lib/notifications";
import { getTrackedList, subscribeTracked, type TrackedTitle } from "@/lib/tracking";

export function useNotificationsFeed() {
  const [tracked, setTracked] = useState<TrackedTitle[]>(() => getTrackedList());
  const seen = useSeenKeys();
  const dismissed = useDismissedKeys();
  const today = useToday();
  const trackedTvIds = useMemo(
    () =>
      tracked
        .filter((title) => title.type === "tv")
        .map((title) => Number(title.id))
        .filter((id) => Number.isSafeInteger(id) && id > 0),
    [tracked],
  );
  const trackedAnimeIds = useMemo(
    () =>
      tracked
        .filter((title) => title.type === "anime")
        .map((title) => Number(title.id))
        .filter((id) => Number.isSafeInteger(id) && id > 0),
    [tracked],
  );

  const upMoviesQ = useQuery({
    queryKey: ["upcoming-movies-v3"],
    queryFn: () => api.upcoming(),
  });
  const airingTvQ = useQuery({
    queryKey: ["upcoming-airing-tv-v2"],
    queryFn: () => api.airingTv(),
  });
  const seasonalQ = useQuery({
    queryKey: ["upcoming-seasonal"],
    queryFn: () => api.seasonalAnime(),
  });
  const premieresQ = useQuery({
    queryKey: ["upcoming-tv-premieres-v2"],
    queryFn: () => api.tvPremieres(),
  });
  const trackedEpisodesQ = useQuery({
    queryKey: ["tracked-tv-episodes", trackedTvIds],
    queryFn: () => api.trackedTvEpisodes(trackedTvIds),
    enabled: trackedTvIds.length > 0,
  });
  const trackedAnimeEpisodesQ = useQuery({
    queryKey: ["tracked-anime-episodes", trackedAnimeIds],
    queryFn: () => api.trackedAnimeEpisodes(trackedAnimeIds),
    enabled: trackedAnimeIds.length > 0,
  });

  useEffect(() => {
    setTracked(getTrackedList());
    return subscribeTracked(() => setTracked(getTrackedList()));
  }, []);

  const releases = useMemo<MediaItem[]>(
    () => [
      ...(upMoviesQ.data ?? []),
      ...(airingTvQ.data ?? []),
      ...(seasonalQ.data ?? []),
      ...(premieresQ.data ?? []),
      ...(trackedEpisodesQ.data ?? []),
      ...(trackedAnimeEpisodesQ.data ?? []),
    ],
    [
      upMoviesQ.data,
      airingTvQ.data,
      seasonalQ.data,
      premieresQ.data,
      trackedEpisodesQ.data,
      trackedAnimeEpisodesQ.data,
    ],
  );
  const allNotifications = useMemo(
    () => buildNotifications({ tracked, releases, today }),
    [tracked, releases, today],
  );
  const feed = useMemo(
    () => allNotifications.filter((notification) => !dismissed.has(notification.key)),
    [allNotifications, dismissed],
  );

  return {
    feed,
    seen,
    unread: feed.filter((notification) => !seen.has(notification.key)),
    loading:
      upMoviesQ.isLoading ||
      airingTvQ.isLoading ||
      seasonalQ.isLoading ||
      premieresQ.isLoading ||
      trackedEpisodesQ.isLoading ||
      trackedAnimeEpisodesQ.isLoading,
  };
}
