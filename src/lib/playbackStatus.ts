import type { WatchStatus } from "./titleState";

/** Playback may initialize a status, never override a viewer's chosen status. */
export function shouldInitializeWatching(status: WatchStatus | undefined): boolean {
  return status === undefined;
}