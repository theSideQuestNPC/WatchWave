// =============================================================
// electron/status.ts — the desktop shell's own offline and error
// screens. Shared by the main process (failed navigations load the
// self-contained page) and the preload (offline/error overlay while
// a page is already mounted).
//
// Plain HTML/CSS only: no borders, no emoji, no external assets.
// =============================================================

export type StatusKind = "offline" | "error";

export interface StatusCopy {
  heading: string;
  body: string;
  action: string;
}

export function statusCopy(kind: StatusKind): StatusCopy {
  if (kind === "offline") {
    return {
      heading: "You're offline",
      body: "WatchWave needs an internet connection. We'll reconnect automatically when you're back online.",
      action: "Try again",
    };
  }
  return {
    heading: "Something went wrong",
    body: "WatchWave couldn't be reached. Check your connection and try again.",
    action: "Try again",
  };
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** Styles for the status content. The overlay/page wrappers live below. */
export function statusStyles(): string {
  return `
    * { box-sizing: border-box; }
    html, body { height: 100%; }
    body.ww-status-body {
      margin: 0;
      background: #0b0b0f;
      color: #f4f4f5;
      font-family: "Inter", "Segoe UI", system-ui, -apple-system, sans-serif;
      -webkit-font-smoothing: antialiased;
      user-select: none;
    }
    .ww-status {
      min-height: 100%;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      padding: 56px 28px;
      text-align: center;
    }
    .ww-status-brand {
      margin: 0 0 24px;
      font-size: 11px;
      font-weight: 600;
      letter-spacing: 0.34em;
      text-indent: 0.34em;
      color: #6b6b76;
      text-transform: uppercase;
    }
    .ww-status-title {
      margin: 0;
      font-size: 23px;
      font-weight: 600;
      letter-spacing: -0.01em;
      color: #f4f4f5;
    }
    .ww-status-text {
      margin: 10px 0 0;
      max-width: 330px;
      font-size: 14px;
      line-height: 1.65;
      color: #9b9ba4;
    }
    .ww-status-actions {
      margin-top: 28px;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 12px;
    }
    .ww-status-retry {
      appearance: none;
      border: 0;
      outline: none;
      border-radius: 999px;
      background: #5865f2;
      color: #ffffff;
      padding: 13px 30px;
      min-width: 150px;
      font: inherit;
      font-size: 14px;
      font-weight: 600;
      cursor: pointer;
      transition: background-color 120ms ease, transform 120ms ease;
    }
    .ww-status-retry:hover { background: #4d59e0; }
    .ww-status-retry:active { transform: scale(0.985); }
    .ww-status-dismiss {
      appearance: none;
      border: 0;
      outline: none;
      background: transparent;
      color: #8b8b94;
      padding: 4px 10px;
      font: inherit;
      font-size: 13px;
      cursor: pointer;
      transition: color 120ms ease;
    }
    .ww-status-dismiss:hover { color: #c7c7cf; }
    .ww-status-overlay {
      position: fixed;
      inset: 0;
      z-index: 2147483600;
      margin: 0;
      background: #0b0b0f;
      animation: ww-status-in 180ms ease-out;
    }
    @keyframes ww-status-in {
      from { opacity: 0; }
      to { opacity: 1; }
    }
  `;
}

/** Inner markup shared by the page and the overlay. */
export function statusContent(kind: StatusKind): string {
  const copy = statusCopy(kind);
  return `
    <div class="ww-status ww-status--${kind}">
      <p class="ww-status-brand">WatchWave</p>
      <h1 class="ww-status-title">${escapeHtml(copy.heading)}</h1>
      <p class="ww-status-text">${escapeHtml(copy.body)}</p>
      <div class="ww-status-actions">
        <button type="button" class="ww-status-retry" data-ww-status-action="retry">${escapeHtml(copy.action)}</button>
      </div>
    </div>
  `;
}

/**
 * Fully self-contained page used when there is no website document to paint
 * over (the first navigation failed). Retrying navigates back to `retryUrl`;
 * an offline page also retries automatically when connectivity returns.
 */
export function statusPageHtml(kind: StatusKind, retryUrl: string): string {
  const url = JSON.stringify(retryUrl).replace(/</g, "\\u003c");
  const autoRetry = kind === "offline";
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>WatchWave</title>
<style>${statusStyles()}</style>
</head>
<body class="ww-status-body">
${statusContent(kind)}
<script>
(function () {
  var retryUrl = ${url};
  var retry = document.querySelector('[data-ww-status-action="retry"]');
  function go() {
    if (retryUrl) window.location.replace(retryUrl);
  }
  if (retry) retry.addEventListener('click', go);
  ${autoRetry ? "window.addEventListener('online', go);" : ""}
})();
</script>
</body>
</html>`;
}
