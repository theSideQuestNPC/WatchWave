import { setItemSafe } from "@/lib/safeStorage";

const keyFor = (userId: string) => `ww_onboarding_genres_${userId}`;

export function setOnboardingGenres(userId: string, genres: string[]): void {
  if (typeof window === "undefined" || !userId) return;
  const normalized = Array.from(new Set(genres.map((genre) => genre.trim()).filter(Boolean)));
  setItemSafe(keyFor(userId), JSON.stringify(normalized));
}

export function getOnboardingGenres(userId: string | null): string[] {
  if (typeof window === "undefined" || !userId) return [];
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(keyFor(userId)) ?? "[]");
    return Array.isArray(parsed)
      ? parsed.filter((genre): genre is string => typeof genre === "string")
      : [];
  } catch {
    return [];
  }
}
