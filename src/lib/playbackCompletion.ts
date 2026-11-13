export const FALLBACK_COMPLETION_WINDOW_SECONDS = 3 * 60;
const INTRODB_COMPLETION_BUFFER_SECONDS = 5;

export function getOutroCompletionTime(outroStartSeconds: number): number | null {
  if (!Number.isFinite(outroStartSeconds) || outroStartSeconds <= 0) return null;
  return Math.max(0, outroStartSeconds - INTRODB_COMPLETION_BUFFER_SECONDS);
}

export function hasReachedFallbackCompletion(currentTime: number, duration: number): boolean {
  return (
    duration > 300 &&
    currentTime >= 0 &&
    currentTime <= duration + 5 &&
    duration - currentTime <= FALLBACK_COMPLETION_WINDOW_SECONDS
  );
}
