import { useCallback, useSyncExternalStore } from "react";
import { latestProgressForTitle } from "@/lib/progress";
import { getActiveId } from "@/lib/profileDb";
import { useProgressTick } from "@/lib/progressIndex";
import { storage } from "@/lib/storage";
import { getTitleState, useTitleState } from "@/lib/titleState";
import { useSpoilerShieldActive } from "@/lib/experimentalFeatures";
import type { MediaType } from "@/lib/api";

type EpisodeKey = `${string}:${MediaType}:${number}:${number}:${number}`;

const revealedEpisodes = new Set<EpisodeKey>();
const REVEAL_EVENT = "ww-spoiler-reveal";

function episodeKey(type: MediaType, showId: number, season: number, episode: number): EpisodeKey {
  return `${getActiveId() ?? "local"}:${type}:${showId}:${season}:${episode}`;
}

function subscribeReveal(onChange: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  window.addEventListener(REVEAL_EVENT, onChange);
  return () => window.removeEventListener(REVEAL_EVENT, onChange);
}

function compareEpisode(
  seasonA: number,
  episodeA: number,
  seasonB: number,
  episodeB: number,
): number {
  return seasonA === seasonB ? episodeA - episodeB : seasonA - seasonB;
}

export function isEpisodeSpoilerHidden(
  type: MediaType,
  showId: number,
  season: number,
  episode: number,
  active: boolean,
): boolean {
  if (!active || type === "movie") return false;
  if (getTitleState(type, showId)?.watchStatus === "watched") return false;
  if (storage.isCompleted(type, showId, season, episode)) return false;
  const progress = latestProgressForTitle(type, showId);
  if (progress && compareEpisode(season, episode, progress.season, progress.episode) <= 0) {
    return false;
  }
  return !revealedEpisodes.has(episodeKey(type, showId, season, episode));
}

export function revealEpisode(
  type: MediaType,
  showId: number,
  season: number,
  episode: number,
): void {
  revealedEpisodes.add(episodeKey(type, showId, season, episode));
  if (typeof window !== "undefined") window.dispatchEvent(new Event(REVEAL_EVENT));
}

export function useEpisodeSpoilerState(
  type: MediaType,
  showId: number,
  season: number,
  episode: number,
) {
  const active = useSpoilerShieldActive();
  useProgressTick(type, showId);
  const titleState = useTitleState(type, showId);
  void titleState?.watchStatus;
  const key = episodeKey(type, showId, season, episode);
  const revealed = useSyncExternalStore(
    subscribeReveal,
    () => revealedEpisodes.has(key),
    () => false,
  );
  const hidden = active && !revealed && isEpisodeSpoilerHidden(type, showId, season, episode, true);
  const reveal = useCallback(
    () => revealEpisode(type, showId, season, episode),
    [type, showId, season, episode],
  );
  return { hidden, reveal };
}
