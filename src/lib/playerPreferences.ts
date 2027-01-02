import { useEffect, useState } from "react";
import { getActiveId } from "@/lib/profileDb";

export const VIDRIFT_HIDDEN_CONTROLS = [
  "progress",
  "play",
  "volume",
  "skip",
  "time",
  "title",
  "server",
  "next",
  "episodes",
  "subtitles",
  "settings",
  "lock",
  "pip",
  "cast",
  "fullscreen",
  "gradient",
  "pausecard",
] as const;
export type VidriftHiddenControl = (typeof VIDRIFT_HIDDEN_CONTROLS)[number];

export type PlayerPreferences = {
  autoplay: boolean;
  muted: boolean;
  showNextUpInfo: boolean;
  trailersStartMuted: boolean;
  autoLandscapeOnPlay: boolean;
  /** Apps only: smaller images, no trailer previews, 720p cap. */
  dataSaver: boolean;
  hiddenControls: VidriftHiddenControl[];
  quality: "Auto" | "4K" | "1080p" | "720p" | "480p";
};

const QUALITIES: PlayerPreferences["quality"][] = ["Auto", "4K", "1080p", "720p", "480p"];
export const DEFAULT_PLAYER_PREFERENCES: PlayerPreferences = {
  autoplay: true,
  muted: false,
  showNextUpInfo: true,
  trailersStartMuted: false,
  // Android app only: forcing landscape on every playback surprises people who
  // want to watch in portrait, so this starts off until they opt in.
  autoLandscapeOnPlay: false,
  dataSaver: false,
  hiddenControls: ["gradient"],
  quality: "Auto",
};
const STORAGE_PREFIX = "ww_player_preferences_v1_";
const CHANGE_EVENT = "ww-player-preferences";

function read(profileId: string | null): PlayerPreferences {
  if (!profileId || typeof window === "undefined") return DEFAULT_PLAYER_PREFERENCES;
  try {
    const raw = window.localStorage.getItem(`${STORAGE_PREFIX}${profileId}`);
    if (!raw) return DEFAULT_PLAYER_PREFERENCES;
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== "object") return DEFAULT_PLAYER_PREFERENCES;
    const saved = value as Partial<PlayerPreferences> & {
      autoplayNextEpisode?: boolean;
      hiddenControls?: unknown[];
    };
    return {
      autoplay:
        typeof saved.autoplay === "boolean" ? saved.autoplay : DEFAULT_PLAYER_PREFERENCES.autoplay,
      muted: typeof saved.muted === "boolean" ? saved.muted : DEFAULT_PLAYER_PREFERENCES.muted,
      showNextUpInfo:
        typeof saved.showNextUpInfo === "boolean"
          ? saved.showNextUpInfo
          : typeof saved.autoplayNextEpisode === "boolean"
            ? saved.autoplayNextEpisode
            : DEFAULT_PLAYER_PREFERENCES.showNextUpInfo,
      trailersStartMuted:
        typeof saved.trailersStartMuted === "boolean"
          ? saved.trailersStartMuted
          : DEFAULT_PLAYER_PREFERENCES.trailersStartMuted,
      autoLandscapeOnPlay:
        typeof saved.autoLandscapeOnPlay === "boolean"
          ? saved.autoLandscapeOnPlay
          : DEFAULT_PLAYER_PREFERENCES.autoLandscapeOnPlay,
      dataSaver: saved.dataSaver === true,
      hiddenControls: Array.isArray(saved.hiddenControls)
        ? [...new Set(saved.hiddenControls)].filter(
            (control): control is VidriftHiddenControl =>
              typeof control === "string" &&
              VIDRIFT_HIDDEN_CONTROLS.includes(control as VidriftHiddenControl),
          )
        : DEFAULT_PLAYER_PREFERENCES.hiddenControls,
      quality: QUALITIES.includes(saved.quality as PlayerPreferences["quality"])
        ? (saved.quality as PlayerPreferences["quality"])
        : DEFAULT_PLAYER_PREFERENCES.quality,
    };
  } catch {
    return DEFAULT_PLAYER_PREFERENCES;
  }
}

export function savePlayerPreferences(profileId: string, preferences: PlayerPreferences): void {
  window.localStorage.setItem(`${STORAGE_PREFIX}${profileId}`, JSON.stringify(preferences));
  window.dispatchEvent(new CustomEvent(CHANGE_EVENT, { detail: { profileId } }));
}

export function usePlayerPreferences() {
  const [profileId, setProfileId] = useState<string | null>(() => getActiveId());
  const [preferences, setPreferences] = useState(() => read(profileId));

  useEffect(() => {
    const update = () => {
      const nextProfileId = getActiveId();
      setProfileId(nextProfileId);
      setPreferences(read(nextProfileId));
    };
    const onPreferenceChange = (event: Event) => {
      const changedProfileId = (event as CustomEvent<{ profileId?: string }>).detail?.profileId;
      if (changedProfileId === profileId) setPreferences(read(profileId));
    };
    const onStorage = (event: StorageEvent) => {
      if (profileId && event.key === `${STORAGE_PREFIX}${profileId}`) {
        setPreferences(read(profileId));
      }
    };

    window.addEventListener("pf-active-profile", update);
    window.addEventListener(CHANGE_EVENT, onPreferenceChange);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener("pf-active-profile", update);
      window.removeEventListener(CHANGE_EVENT, onPreferenceChange);
      window.removeEventListener("storage", onStorage);
    };
  }, [profileId]);

  const updatePreferences = (patch: Partial<PlayerPreferences>) => {
    if (!profileId) throw new Error("Choose a profile before changing player settings.");
    const next = { ...preferences, ...patch };
    savePlayerPreferences(profileId, next);
    setPreferences(next);
  };

  return { preferences, updatePreferences };
}

/** True only inside the installed Android app shell, never the website or another WebView. */
export function isAndroidApp(): boolean {
  return typeof document !== "undefined" && document.documentElement.classList.contains("android-app");
}

/** True inside the Android app or the Electron desktop app, never the website. */
export function isNativeApp(): boolean {
  return isAndroidApp() || (typeof window !== "undefined" && "watchwaveDesktop" in window);
}

/** Non-reactive read for plain helpers (image sizes); hooks use usePlayerPreferences. */
export function isDataSaverOn(): boolean {
  return isNativeApp() && read(getActiveId()).dataSaver;
}

interface AndroidPlayerBridge {
  setAutoLandscapeEnabled?: (enabled: boolean) => void;
}

/**
 * Keeps the native shell's auto-landscape-on-play flag in sync with the active
 * profile's preference. The native side stores its own copy (it decides
 * orientation before any page JS runs on the next fullscreen request), so this
 * only needs to push on mount and whenever the preference changes.
 */
export function useSyncAutoLandscapeToNative(): void {
  const { preferences } = usePlayerPreferences();
  useEffect(() => {
    if (!isAndroidApp()) return;
    const bridge = (window as unknown as { Android?: AndroidPlayerBridge }).Android;
    bridge?.setAutoLandscapeEnabled?.(preferences.autoLandscapeOnPlay);
  }, [preferences.autoLandscapeOnPlay]);
}
