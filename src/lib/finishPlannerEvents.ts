import type { MediaItem } from "@/lib/api";

export function requestFinishPlanner(item: MediaItem): void {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent<MediaItem>("ww-open-finish-planner", { detail: item }));
  }
}
