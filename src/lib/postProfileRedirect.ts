const KEY = "ww:post-profile-path";

const isStorablePath = (path: string) =>
  path.startsWith("/") &&
  path !== "/profiles" &&
  path !== "/onboarding" &&
  !path.startsWith("/auth") &&
  !path.startsWith("/signup/") &&
  !path.startsWith("/reset-password");

export function rememberPostProfilePath(path: string | null | undefined): void {
  if (typeof window === "undefined" || !path || !isStorablePath(path)) return;
  // Store the first deflected path so the user returns here after picking a
  // profile. Store all storable paths (not just deep links) so refreshes and
  // shared links to genre / search / browse pages also restore correctly.
  try {
    const existing = window.sessionStorage.getItem(KEY);
    if (existing) return;
    window.sessionStorage.setItem(KEY, path);
  } catch {
    return;
  }
}

export function consumePostProfilePath(): string | null {
  if (typeof window === "undefined") return null;
  try {
    const path = window.sessionStorage.getItem(KEY);
    if (path) window.sessionStorage.removeItem(KEY);
    return path;
  } catch {
    return null;
  }
}

export function takePostProfilePath(): string {
  return consumePostProfilePath() || "/";
}
