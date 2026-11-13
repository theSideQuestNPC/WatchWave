// Map Firebase / Firestore error codes to friendly, GENERIC messages.
// Never surface raw "Firebase: Error (auth/...)" strings, stack traces, or
// internal names to the user. Log the real error via notify.error() which
// records it internally.

const HOST = () => (typeof window !== "undefined" ? window.location.hostname : "your site");

const MAP: Record<string, string | (() => string)> = {
  // Auth
  "auth/wrong-password": "That email or password isn't right. Try again.",
  "auth/invalid-credential": "That email or password isn't right. Try again.",
  "auth/invalid-login-credentials": "That email or password isn't right. Try again.",
  "auth/invalid-password": "Password must be at least 6 characters.",
  "auth/weak-password": "Please choose a stronger password (at least 6 characters).",
  "auth/email-already-in-use": "An account already exists with that email. Try signing in instead.",
  "auth/user-not-found": "That email or password isn't right. Try again.",
  "auth/user-disabled": "This account is unavailable. Contact support.",
  "auth/invalid-email": "That email address doesn't look right.",
  "auth/missing-password": "Please enter a password.",
  "auth/network-request-failed": "You appear to be offline. Check your connection and try again.",
  "auth/too-many-requests": "Too many attempts. Please wait a moment and try again.",
  "auth/popup-closed-by-user": "Sign-in was cancelled.",
  "auth/popup-blocked": "Your browser blocked the sign-in popup. We'll try another way.",
  "auth/cancelled-popup-request": "Sign-in was cancelled.",
  "auth/account-exists-with-different-credential":
    "That email is already registered with a different sign-in method.",
  "auth/operation-not-allowed": "That sign-in method isn't enabled yet. Please try another way.",
  "auth/unauthorized-domain": () => `This site (${HOST()}) isn't authorised for sign-in yet.`,
  "auth/internal-error": "Sign-in didn't complete. Please try again.",
  "auth/requires-recent-login": "Please sign in again to make that change.",

  // Firestore
  "permission-denied": "You don't have permission to do that.",
  unavailable: "The service is temporarily unavailable. Please try again in a moment.",
  unauthenticated: "Please sign in to continue.",
  "not-found": "We couldn't find what you were looking for.",
  "already-exists": "That already exists.",
  "failed-precondition": "That change can't be made right now.",
  "resource-exhausted":
    "Signup is temporarily unavailable due to backend load. Please wait a few minutes and try again.",
  "deadline-exceeded": "That took too long. Please try again.",
  aborted: "Something interrupted the request. Please try again.",
  cancelled: "The request was cancelled.",
  "data-loss": "Something went wrong saving your data. Please try again.",
  internal: "Something went wrong. Please try again.",
  "invalid-argument": "That input isn't valid.",

  // App Check
  "appCheck/fetch-status-error": "Verification failed. Please refresh and try again.",
  "appCheck/throttled": "Please wait a moment and try again.",

  // Supabase Auth (snake_case error codes)
  invalid_credentials: "That email or password isn't right. Try again.",
  invalid_grant: "That email or password isn't right. Try again.",
  email_not_confirmed:
    "Please confirm your email first — check your inbox for the confirmation link.",
  user_not_found: "That email or password isn't right. Try again.",
  user_banned: "This account is unavailable. Contact support.",
  email_exists: "An account already exists with that email. Try signing in instead.",
  user_already_exists: "An account already exists with that email. Try signing in instead.",
  "pf/pin-service-unavailable":
    "Your profile PIN could not be synced. Check your connection and try again.",
  weak_password: "Please choose a stronger password that is harder to guess.",
  same_password: "Your new password must be different from the current one.",
  over_request_rate_limit: "Too many attempts. Please wait a moment and try again.",
  over_email_send_rate_limit: "Too many emails sent. Please wait a few minutes and try again.",
  validation_failed: "Please check the details you entered and try again.",
  signup_disabled: "New sign-ups are temporarily unavailable. Please try again later.",
  provider_disabled: "That sign-in method isn't enabled yet. Please try another way.",
  session_expired: "Your session expired. Please sign in again.",
  captcha_failed: "Verification failed. Please refresh and try again.",
};

// Match on Supabase's human-readable messages when no code is present.
const MESSAGE_PATTERNS: Array<[RegExp, string]> = [
  [
    /known to be weak|easy to guess|data breach|pwned|compromised password/i,
    "This password has appeared in a data breach — please pick a different one.",
  ],
  [
    /invalid login credentials|invalid email or password/i,
    "That email or password isn't right. Try again.",
  ],
  [
    /email not confirmed/i,
    "Please confirm your email first — check your inbox for the confirmation link.",
  ],
  [
    /already registered|already exists|already been registered/i,
    "An account already exists with that email. Try signing in instead.",
  ],
  [
    /password should be at least|password is too (short|weak)/i,
    "Please choose a stronger password (at least 8 characters).",
  ],
  [/rate limit|too many requests/i, "Too many attempts. Please wait a moment and try again."],
  [/unable to validate email|invalid email/i, "That email address doesn't look right."],
  [
    /failed to fetch|network|networkerror|load failed|timed? ?out/i,
    "You appear to be offline or the connection timed out. Check your internet and try again.",
  ],
  [
    /signups? (not allowed|disabled)/i,
    "New sign-ups are temporarily unavailable. Please try again later.",
  ],
  [/user not found/i, "That email or password isn't right. Try again."],
];

export function friendlyError(
  err: unknown,
  fallback = "Something went wrong. Please try again.",
): string {
  if (!err) return fallback;
  const resolve = (v: string | (() => string)) => (typeof v === "function" ? v() : v);
  const e = err as { code?: string; message?: string; status?: number; error_description?: string };
  const code = e?.code;
  const msg = e?.message || e?.error_description || (typeof err === "string" ? err : "");
  if (msg) {
    // The auth service reports leaked passwords with the generic
    // `weak_password` code, so inspect its specific message before the code map.
    const leaked = MESSAGE_PATTERNS[0];
    if (leaked && leaked[0].test(msg)) return leaked[1];
  }
  if (code && MAP[code]) return resolve(MAP[code]);

  if (msg) {
    const m = msg.match(/\((auth\/[a-z-]+)\)/i);
    if (m && MAP[m[1]]) return resolve(MAP[m[1]]);
    for (const [re, text] of MESSAGE_PATTERNS) if (re.test(msg)) return text;
  }

  // Last resort: say something useful based on the HTTP status.
  switch (e?.status) {
    case 400:
    case 422:
      return "That email or password isn't right. Try again.";
    case 401:
    case 403:
      return "Sign-in was rejected. Please check your details and try again.";
    case 429:
      return "Too many attempts. Please wait a moment and try again.";
    case 500:
    case 502:
    case 503:
    case 504:
      return "Our sign-in service is having trouble right now. Please try again in a moment.";
  }

  // Never leak raw internal strings, codes, or stack traces to the UI.
  return fallback;
}

export function errorCode(err: unknown): string | undefined {
  return (err as { code?: string } | null | undefined)?.code;
}

export function isPermissionDenied(err: unknown): boolean {
  if (errorCode(err) === "permission-denied") return true;
  const e = err as { status?: number; statusCode?: number; code?: string; message?: string } | null;
  if (!e) return false;
  // HTTP status codes
  if (e.status === 401 || e.status === 403) return true;
  if (e.statusCode === 401 || e.statusCode === 403) return true;
  // Supabase / PostgREST error codes
  if (e.code === "401" || e.code === "403") return true;
  // PGRST301 = JWT expired / not authenticated
  if (e.code === "PGRST301" || e.code === "PGRST302") return true;
  // Message-level detection for Supabase auth failures
  const msg = (e.message || "").toLowerCase();
  if (
    msg.includes("jwt expired") ||
    msg.includes("jwt invalid") ||
    msg.includes("not authenticated")
  )
    return true;
  return false;
}
