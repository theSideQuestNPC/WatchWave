/**
 * Vidrift serves the same player from more than one address. Some networks
 * block one of them, which leaves a blank browser error page in the frame, so
 * the player tries each address in turn before reporting a failure.
 */
export const VIDRIFT_HOSTS = ["embed.vidrift.net", "embed.vidrift.in"] as const;

/** Allow slow connections time to load; silence after load is not a failure. */
export const VIDRIFT_LOAD_TIMEOUT_MS = 45_000;

/** Cancel on iframe load or a trusted message, and when the attempt unmounts. */
export function watchVidriftLoad(onTimeout: () => void): () => void {
  const timer = setTimeout(onTimeout, VIDRIFT_LOAD_TIMEOUT_MS);
  return () => clearTimeout(timer);
}

const STORAGE_KEY = "ww_vidrift_host";

/** Addresses to try, starting with the one that last worked on this device. */
export function vidriftHostOrder(preferred?: string | null): string[] {
  const hosts: string[] = [...VIDRIFT_HOSTS];
  if (!preferred || !hosts.includes(preferred)) return hosts;
  return [preferred, ...hosts.filter((host) => host !== preferred)];
}

/** Points a Vidrift player link at the given address; other links pass through. */
export function withVidriftHost(streamUrl: string, host: string | undefined): string {
  if (!host) return streamUrl;
  const url = new URL(streamUrl);
  if (!(VIDRIFT_HOSTS as readonly string[]).includes(url.hostname)) return streamUrl;
  url.hostname = host;
  return url.toString();
}

/** Next address index after a stalled load, or null when none are left. */
export function nextVidriftHostStep(step: number, total: number): number | null {
  return step + 1 < total ? step + 1 : null;
}

export function readPreferredVidriftHost(): string | null {
  try {
    return window.localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

export function rememberVidriftHost(host: string): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, host);
  } catch {
    // Storage can be unavailable in private modes; the order just resets.
  }
}
