# WatchWave Desktop

A native Windows/macOS/Linux shell around the hosted WatchWave website
(<https://watchwave.pro>). It is **not** a rebuild: the app loads the live site
in a secure Electron window and adds native desktop features on top
(Discord Rich Presence, media keys, global shortcuts, Picture-in-Picture,
window-state memory, a chromeless Windows titlebar).

The website source is never bundled or modified. Everything lives in this
`watchwave/` folder.

## Architecture

```
watchwave/
  electron/
    main.ts        Main process: window, IPC guards, lifecycle, titlebar CSS
    config.ts      URLs, trusted origins, navbar/titlebar constants
    types.ts       IPC channel names + shared TypeScript contracts
    storage.ts     window-state.json (size/position only — no tokens)
    presence.ts    Discord Rich Presence (@xhayper/discord-rpc)
    media.ts       media keys + <video> control (main frame + iframes)
    shortcuts.ts   global keyboard shortcuts
    pip.ts         document Picture-in-Picture
    preload.ts     the only bridge the page sees (bundled by esbuild)
  build/icon.png   app icon (placeholder until the real 1024x1024 asset lands)
  dist-electron/   compiled main process + bundled preload (build output)
  dist/            electron-builder output (installers)
```

### Process model

- **Main** (`dist-electron/main.js`): creates one `BrowserWindow` (1280x800,
  min 960x600, single-instance lock), loads `TARGET_URL`, registers validated
  IPC handlers, owns Discord/media/shortcut/PiP managers.
- **Preload** (`dist-electron/preload.js`): sandboxed, `contextIsolation: true`,
  `nodeIntegration: false`. Exposes exactly one object — `window.watchwave`
  (alias `window.watchwaveDesktop`) — via `contextBridge`.
- **Renderer**: the remote website. It gets no Node.js, no `ipcRenderer`, no
  filesystem access.

### Security model

- `contextIsolation`, `sandbox`, `webSecurity` all on.
- Every IPC call is checked in main: sender must be the main window's
  `webContents`, the sender frame URL must be a trusted origin
  (`https://watchwave.pro`, `http://localhost:8080`, or whatever
  `WATCHWAVE_URL`/`WATCHWAVE_DEV_URL` resolve to), and payloads are validated
  and sanitized (presence payloads especially — see `presence.ts`).
- `will-navigate` and `window.open` are restricted to the trusted origin;
  everything else opens in the system browser. `will-attach-webview` is
  blocked. Only `fullscreen` and `clipboard-sanitized-write` permissions are
  granted, and only to the trusted origin.
- No tokens, PINs or credentials are stored by the shell. Window state
  (`window-state.json`) holds only geometry.

## Commands

Run inside `watchwave/`:

```bash
npm install     # install Electron + build tooling
npm run dev     # build, then launch against the site dev server (--dev → localhost:8080)
npm run start   # build artifacts must exist; launches the production URL
npm run build   # tsc (main) + esbuild (preload bundle)
npm run dist    # build + electron-builder → dist/WatchWave-Setup.exe (Windows)
```

Environment variables:

- `WATCHWAVE_URL` — override the production URL (default `https://watchwave.pro`).
- `WATCHWAVE_DEV_URL` — override the dev-server URL (default `http://localhost:8080`).
- `DISCORD_CLIENT_ID` — override the Discord application ID.
- `--dev` flag (or `npm run dev`) — wait for the dev server (up to 60s), then
  load it. If it never comes up, the branded error dialog appears **inside the
  same window** with a "Try again" button — no native popups, no second window.

To run the app against a local dev server without `--dev`:

```bash
WATCHWAVE_URL=http://localhost:8080 npm start   # Git Bash
$env:WATCHWAVE_URL="http://localhost:8080"; npm start   # PowerShell
```

## Discord Rich Presence

Library: [`@xhayper/discord-rpc`](https://www.npmjs.com/package/@xhayper/discord-rpc)
(local RPC over Discord's IPC socket — no bot token needed).

### Developer Portal setup

1. <https://discord.com/developers/applications> → **New Application** → name it
   **WatchWave**.
2. Copy the **Application ID** — it is already the default in `presence.ts`
   (`1573373026404278312`); only set `DISCORD_CLIENT_ID` if it changes.
3. **Rich Presence → Art Assets**: upload three images with these exact keys:
   - `watchwave_logo` — 1024x1024 (default large image)
   - `play` — small overlay shown while playing
   - `pause` — small overlay shown while paused
4. In the Discord desktop app: **Settings → Activity Settings** → enable
   **"Display current activities as status messages"** (a.k.a. "Share your
   detected activities"). Rich Presence only shows to *other* users — Discord
   never shows your own activity to you, so test with a second account or a
   friend.

The **Public Key** from the portal is *not* needed — it is only used for
Interactions/HTTP endpoints, not for RPC `setActivity`.

### Bridge API

```ts
window.watchwave.presence.send({
  details: "Watching Inception",        // 2–128 chars, required
  state: "Movies",                      // optional, 2–128 chars
  largeImage: "logo",                   // "logo" key or any https URL (≤256)
  largeImageText: "WatchWave",
  smallImage: "play",                   // "logo" | "play" | "pause"
  startTimestamp: Date.now(),           // unix ms
  endTimestamp: Date.now() + 3600_000,
  buttons: [{ label: "Watch", url: "https://watchwave.pro" }], // max 2, https only
  anonymous: false,
});
window.watchwave.presence.clear();
window.watchwave.presence.getStatus();  // → { connected: boolean }
window.watchwave.presence.onStatus(cb); // → unsubscribe fn
```

Behavior (all enforced in the main process, never trusted from the page):

- Lazy connect; if Discord is closed at startup the client retries with
  exponential backoff (5s → 60s cap) and never crashes the app.
- At most one `setActivity` per 15s; the newest payload wins.
- `clear()` clears immediately and is safe to call twice.
- **Anonymous mode** (`anonymous: true`): custom large images are ignored
  (always `watchwave_logo`), and buttons are filtered down to a single
  watchwave.pro link.
- Activity type is `WATCHING` (type 3) when the library supports it.
- Invalid payloads are rejected silently — `send()` always resolves.

### Auto-presence tracker

The preload also contains a self-contained tracker that derives presence from
the page (title, route, `<video>` state, poster `og:image`). It is **disabled
by default**. Enable/tune it via localStorage key `ww_discord_presence_v1`
(JSON), e.g. in devtools:

```js
localStorage.setItem("ww_discord_presence_v1", JSON.stringify({
  enabled: true, anonymous: true, showPoster: true, showTime: "elapsed",
  showButton: true, hideWhenPausedMinutes: 5, idleTimeoutMinutes: 15,
  alwaysAnonymousLiveSports: true,
}));
```

Note: the tracker inspects `<video>` elements in the top document. Playback
lives inside a cross-origin provider iframe, so "now playing" detection there
requires website-side cooperation (see *Known limitations*).

## Media keys, shortcuts, PiP

`window.watchwave.media` — `play() pause() togglePlayback() previous() next()
volumeUp() volumeDown() registerBridge() onCommand(cb)`.

Two layers:

1. **Website bridge**: the page can call `media.registerBridge()` and listen on
   `media.onCommand` to handle commands itself (needed for previous/next,
   which are site-specific).
2. **Fallback**: main runs a small script against every frame of the window —
   including the cross-origin player iframe — that finds the largest
   `<video>` and drives play/pause/volume directly.

`window.watchwave.shortcuts` — `list()` returns the global bindings
(`CommandOrControl+Alt+Up/Down/F/W`). MediaPlayPause is owned by
`media.registerMediaKeys()` (`MediaPlayPause`, `MediaNextTrack`,
`MediaPreviousTrack`) so it never double-binds and never types into text
fields.

`window.watchwave.pip` — `enter() exit() toggle() getStatus()` uses the
document Picture-in-Picture API on the page's `<video>` (again searched across
frames). Requires the player iframe to allow it — the site already sets
`allow="... picture-in-picture"` and nothing sets `disablePictureInPicture`,
but the provider's own player must also permit it.

## Window & titlebar (Windows)

- `titleBarStyle: "hidden"` + transparent `titleBarOverlay` (34px button
  strip). `backgroundColor` matches the site shell.
- The website navbar (`header.wwave-header`, constants in `config.ts`) is
  turned into the drag region via `webContents.insertCSS`: it sits 40px below
  the window top (34px buttons + 6px gap), the page content is pushed down by
  the same amount, the hero background is stretched into the top strip, and
  the navbar's fade is extended to the window's top edge. Interactive elements
  inside the navbar are `no-drag`.
- Window size/position persist in `%APPDATA%/WatchWave/desktop-config`
  (`window-state.json`); off-screen positions are corrected on launch and
  monitor changes are handled by `ensureWindowOnScreen`.
- macOS uses `titleBarStyle: "hiddenInset"`; Linux keeps native decorations.

## OAuth limitation

Google sign-in uses a full-page OAuth redirect. Inside the embedded window,
Google typically rejects embedded-webview user agents, and `will-navigate`
would bounce the provider page to the system browser anyway — so OAuth
providers **do not complete inside the app today**. The future fix: intercept
the OAuth start, open the system browser, and return through a
`watchwave://` deep link that hands the token back to the window. Email/password
sign-in works fine inside the app.

## Installers

`npm run dist` produces, in `watchwave/dist/`:

- Windows: `WatchWave-Setup.exe` (NSIS, per-user, desktop + Start Menu
  shortcuts, uninstaller)
- macOS: `WatchWave-<version>-mac.dmg`
- Linux: `WatchWave-<version>-linux.AppImage`

`appId` is `pro.watchwave.desktop`. There is **no auto-update system** —
users install new versions manually.

## Known limitations / remaining work

- **Media keys & PiP inside the player iframe**: implemented by executing
  scripts in every frame (main + OOPIFs). Works only if Electron permits
  `WebFrameMain.executeJavaScript` in the provider's cross-origin frame and
  the provider doesn't block it — **needs real-device verification during
  playback**. Previous/next track require the website to register the
  `media:register` bridge and handle `media:command`.
- **Discord "now playing" details** (title/episode/artwork) need the website
  to call `window.watchwave.presence.send(...)` — the built-in tracker covers
  browsing states but can't see inside the player iframe.
- **OAuth providers** (Google) don't work embedded — see above.
- Navbar drag CSS targets `header.wwave-header`; if the site changes its
  header markup, update `NAVBAR_SELECTOR`/`NAVBAR_HEIGHT`-related constants
  in `config.ts`.
- The error UI (loader + dialog) is painted by the preload because the hosted
  site doesn't know it's inside the desktop shell.
