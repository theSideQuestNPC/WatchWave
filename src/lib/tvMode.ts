// Pure TV-mode detection rules, shared by the display-mode provider and tests.
export const TV_UA_PATTERN = /Android TV|AFTT|SMART-TV|Tizen/i;

export interface TvSignals {
  search: string;
  stored: string | null;
  session: string | null;
  userAgent: string;
}

/** True when TV mode must be forced on, regardless of the user's display-mode setting. */
export function shouldForceTv({ search, stored, session, userAgent }: TvSignals): boolean {
  const flag = new URLSearchParams(search).get("tv");
  if (flag === "0") return false;
  if (flag === "1" || stored === "1" || session === "1") return true;
  return TV_UA_PATTERN.test(userAgent);
}

export function detectForcedTv(): boolean {
  if (typeof window === "undefined") return false;
  try {
    const flag = new URLSearchParams(window.location.search).get("tv");
    if (flag === "1") window.sessionStorage.setItem("tvMode", "1");
    if (flag === "0") {
      window.sessionStorage.removeItem("tvMode");
      window.localStorage.removeItem("tvMode");
    }
    return shouldForceTv({
      search: window.location.search,
      stored: window.localStorage.getItem("tvMode"),
      session: window.sessionStorage.getItem("tvMode"),
      userAgent: navigator.userAgent || "",
    });
  } catch {
    return TV_UA_PATTERN.test(navigator.userAgent || "");
  }
}
