import { useSyncExternalStore } from "react";
import { useAuth } from "@/lib/authContext";
import { setItemSafe } from "@/lib/safeStorage";

const STORAGE_KEY = "pf_experimental_features";
const CHANGE_EVENT = "pf-experimental-features";

export type ExperimentalFeatures = {
  enabled: boolean;
  christmasMode: boolean;
  surpriseMe: boolean;
  personalizedHero: boolean;
  spoilerShield: boolean;
  finishPlanner: boolean;
};

const DEFAULT_FEATURES: ExperimentalFeatures = {
  enabled: true,
  christmasMode: true,
  surpriseMe: true,
  personalizedHero: true,
  spoilerShield: false,
  finishPlanner: false,
};

let snapshot = DEFAULT_FEATURES;
let initialized = false;

function readStoredFeatures(): ExperimentalFeatures {
  if (typeof window === "undefined") return DEFAULT_FEATURES;

  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    if (!stored) return DEFAULT_FEATURES;
    return parseExperimentalFeatures(JSON.parse(stored));
  } catch {
    return DEFAULT_FEATURES;
  }
}

export function parseExperimentalFeatures(parsed: unknown): ExperimentalFeatures {
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return DEFAULT_FEATURES;
  const values = parsed as Partial<ExperimentalFeatures>;
  return {
    enabled: typeof values.enabled === "boolean" ? values.enabled : DEFAULT_FEATURES.enabled,
    christmasMode:
      typeof values.christmasMode === "boolean"
        ? values.christmasMode
        : DEFAULT_FEATURES.christmasMode,
    surpriseMe:
      typeof values.surpriseMe === "boolean" ? values.surpriseMe : DEFAULT_FEATURES.surpriseMe,
    personalizedHero:
      typeof values.personalizedHero === "boolean"
        ? values.personalizedHero
        : DEFAULT_FEATURES.personalizedHero,
    spoilerShield:
      typeof values.spoilerShield === "boolean"
        ? values.spoilerShield
        : DEFAULT_FEATURES.spoilerShield,
    finishPlanner:
      typeof values.finishPlanner === "boolean"
        ? values.finishPlanner
        : DEFAULT_FEATURES.finishPlanner,
  };
}

function getSnapshot(): ExperimentalFeatures {
  if (!initialized) {
    snapshot = readStoredFeatures();
    initialized = true;
  }
  return snapshot;
}

function refreshSnapshot() {
  snapshot = readStoredFeatures();
  initialized = true;
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

function subscribe(onChange: () => void) {
  if (typeof window === "undefined") return () => {};
  const handleChange = () => onChange();
  const handleStorage = (event: StorageEvent) => {
    if (event.key === STORAGE_KEY || event.key === null) refreshSnapshot();
  };
  window.addEventListener(CHANGE_EVENT, handleChange);
  window.addEventListener("storage", handleStorage);
  return () => {
    window.removeEventListener(CHANGE_EVENT, handleChange);
    window.removeEventListener("storage", handleStorage);
  };
}

export function updateExperimentalFeatures(updates: Partial<ExperimentalFeatures>): boolean {
  const next = { ...getSnapshot(), ...updates };
  if (!setItemSafe(STORAGE_KEY, JSON.stringify(next))) return false;
  snapshot = next;
  initialized = true;
  if (typeof window !== "undefined") window.dispatchEvent(new Event(CHANGE_EVENT));
  return true;
}

export function featuresForGuest(
  features: ExperimentalFeatures,
  isGuest: boolean,
): ExperimentalFeatures {
  return isGuest ? { ...features, christmasMode: false } : features;
}

export function useExperimentalFeatures(): ExperimentalFeatures {
  const { user } = useAuth();
  const features = useSyncExternalStore(subscribe, getSnapshot, () => DEFAULT_FEATURES);
  return featuresForGuest(features, !!user?.isGuest);
}

export function useSpoilerShieldActive(): boolean {
  const features = useExperimentalFeatures();
  return features.enabled && features.spoilerShield;
}

export function useFinishPlannerActive(): boolean {
  const features = useExperimentalFeatures();
  return features.enabled && features.finishPlanner;
}
