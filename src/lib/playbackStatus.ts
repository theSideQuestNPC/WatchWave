import type { WatchStatus } from "./titleState";

/** Playback may initialize a status, never override a viewer's chosen status. */
export function shouldInitializeWatching(status: WatchStatus | undefined): boolean {
  return status === undefined;
}

/** Finishing a title moves an unset or Watching status to Watched; paused and dropped stay the viewer's choice. */
export function shouldMarkWatchedOnFinish(status: WatchStatus | undefined): boolean {
  return status === undefined || status === "watching";
}
