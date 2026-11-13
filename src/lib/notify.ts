// Central notification helper. User-facing messages go through here; the
// underlying Error / code is logged internally with a `[ww]` tag and NEVER
// surfaced to the UI.
import { toast } from "sonner";

type Opts = {
  description?: string;
  action?: { label: string; onClick: () => void };
  duration?: number;
};

/**
 * Sanitize a message so no internal details leak to the user.
 * Strips common patterns: file paths, URLs, error codes, stack traces.
 */
function sanitize(msg: string): string {
  return (
    msg
      // Strip file paths (Windows + Unix)
      .replace(/[A-Z]:\\[^\s"']*/g, "")
      .replace(/\/[a-z][\w/.\-]*/gi, "")
      // Strip URLs
      .replace(/https?:\/\/\S+/g, "")
      // Strip Firebase / auth error codes
      .replace(/auth\/[\w-]+/g, "")
      // Strip "Error:" / "TypeError:" prefixes
      .replace(/^(Error|TypeError|SyntaxError|ReferenceError|NetworkError)[\s:]+/i, "")
      // Strip stack traces
      .replace(/at\s+[\w.]+\s*\([\s\S]*/g, "")
      // Strip anything in brackets that looks like code
      .replace(/\[[\w./\-:]+\]/g, "")
      // Clean up whitespace
      .replace(/\s{2,}/g, " ")
      .trim()
  );
}

export const notify = {
  error(userMessage: string, internalError?: unknown, opts?: Opts) {
    if (internalError !== undefined) {
      // eslint-disable-next-line no-console
      console.error("[ww]", internalError);
    }
    const safe = sanitize(userMessage);
    toast.error(safe || "Something went wrong. Please try again.", {
      duration: 5000,
      ...opts,
    });
  },

  success(msg: string, opts?: Opts) {
    toast.success(sanitize(msg), {
      duration: 3000,
      ...opts,
    });
  },

  info(msg: string, opts?: Opts) {
    toast.info(sanitize(msg), {
      duration: 4000,
      ...opts,
    });
  },

  warning(msg: string, opts?: Opts) {
    toast.warning(sanitize(msg), {
      duration: 4000,
      ...opts,
    });
  },

  message(msg: string, opts?: Opts) {
    toast(sanitize(msg), {
      duration: 3500,
      ...opts,
    });
  },

  /** Quick shorthand for common action results */
  saved(label = "Saved") {
    toast.success(label, { duration: 2000 });
  },

  deleted(label = "Deleted") {
    toast.success(label, { duration: 2500 });
  },

  /** Network / connection error */
  offline() {
    toast.error("You're offline. Check your connection and try again.", {
      duration: 6000,
    });
  },

  /** Rate limit */
  slowDown() {
    toast.warning("You're doing that too fast. Slow down a bit.", {
      duration: 4000,
    });
  },

  /** Generic retry prompt */
  retry(label: string, onRetry: () => void) {
    toast.error("Something went wrong.", {
      description: "Would you like to try again?",
      duration: 8000,
      action: { label, onClick: onRetry },
    });
  },
};
