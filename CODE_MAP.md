# Code Map

A from-the-repo index of where things live. Purpose: so an AI agent (or a human)
can find the right file without re-exploring the whole tree each time.

**Keep this current.** Whenever a change adds, moves, renames or removes
something a future reader would look for here, update the matching entry in
the same change. Don't let this drift from the real layout.

## Three codebases, one repo

| Folder | What it is | Entry point | Build |
|---|---|---|---|
| `src/`, `public/`, `supabase/`, `drizzle/` | The website | `src/server.ts` (Cloudflare Worker) | `vite build` → deployed via `wrangler.jsonc` |
| `apk/` | Android app — a raw WebView wrapper, **no Capacitor, no Gradle-generated `R.java`** | `apk/app/src/main/java/pro/watchwave/app/MainActivity.java` | `apk/build-apk.sh` (hand-rolled aapt2/javac/d8/zipalign/apksigner pipeline) |
| `watchwave/` | Desktop app — Electron | `watchwave/electron/main.ts` → compiled to `dist-electron/main.js` | `npm run dist` (electron-builder) inside `watchwave/` |

The Android app and the desktop app both just load the live website in a
WebView/BrowserWindow; they are thin native shells, not separate UIs. Most
feature work happens in `src/` and never needs an app rebuild.

## Website: `src/`

- `routes/` — TanStack Start file-based routes. One file per page
  (`tv.tsx`, `movies.tsx`, `anime.tsx`, `title.$type.$id.tsx`,
  `profile.tsx` = Settings, `profiles.tsx` = profile switcher,
  `sports.tsx`, `live.tsx` = permanent redirect, Live TV is disabled).
  `routes/api/` holds server routes (resolvers below).
  `__root.tsx` is the shell every route mounts into (Navbar/TvSidebar,
  display-mode detection, Android back-button handling, analytics).
- `components/` — presentational/feature components. Notable ones:
  - `Hero.tsx` — the big banner (trailers, ambient color, `100dvh` on phones).
  - `PlayerOverlay.tsx` — the one iframe player surface (TV/movies/anime all
    share it; anime has no iframe of its own).
  - `Navbar.tsx` / `MobileBottomDock.tsx` / `TvSidebar.tsx` — the three nav
    surfaces for desktop, phone, and TV mode respectively.
  - `TitleModal.tsx` — the title detail popup (cast, genres, episodes).
  - `ChristmasBackground.tsx` / `ChristmasShelves.tsx` / `ChristmasSnow.tsx` —
    seasonal decorations, gated by Christmas mode.
  - `AppDownloadModal.tsx` — "Download our apps" popup (CURRENT_APP_VERSION
    + WHATS_NEW must be bumped on every app release).
  - `live/` — Live TV channel UI (feature currently disabled site-wide).
  - `ui/` — shadcn/ui primitives (see `components.json`).
- `lib/` — everything else, 120+ files. By subsystem:
  - **Auth/profiles/sync**: `authContext.tsx`, `profileDb.ts`, `cloudSync.ts`,
    `dataTransfer.ts` (export/import), `passwordRecovery.ts`, `pin.functions.ts`.
  - **Catalog data**: `api.ts` (TMDB), `animeApi.ts`/`animeflix.ts` (AniList),
    `categories.ts`, `recommendationEngine.ts`, `top10.ts`, `awards.ts`.
  - **Player**: `playerPreferences.ts` (also the per-profile app-only `dataSaver` flag: `isNativeApp()`/`isDataSaverOn()` shrink `img()` sizes, block trailers, cap quality at 720p), `vidrift*.ts` (the embedded provider —
    `vidriftHosts.ts` retry/host-fallback, `vidriftInterface.ts` URL/param
    building, `vidriftMessages.ts` postMessage parsing), `trailer*.ts`,
    `playbackStatus.ts`/`playbackCompletion.ts`, `titleState.ts`.
  - **Stream resolvers** (`routes/api/*.ts` + matching `lib/*.ts` pairs):
    `4khdhub.ts`/`hdhub4u.ts`/`khdhubBridge.ts`, `vidvault.ts`,
    `streamrip.ts`, `torrentio.ts`, `vidsrc-party.ts`, `directLinks.ts`/
    `directStore.ts`/`directQuery.ts`, `fileHosts.ts`. These are server-side
    only; some have a Python reference script that was removed from the repo
    (dev-only, not used at runtime — see the TS file's own header comment if
    one still references a `.py` sibling).
  - **Third-party integrations**: `trakt.*.ts`, `simkl.*.ts` (device-flow
    OAuth), `integrationTokenCrypto.server.ts`.
  - **Live TV** (disabled): `liveTv.ts`, `epgText.ts`, `epgPwChannels.ts`,
    `epgPwChannelLogos.ts`, `tvLogoChannelLogos.ts`.
  - **Display/device**: `displayMode.tsx` (phone/tablet/desktop/TV mode),
    `deviceCategory.ts`, `tvMode.ts`, `spatialNav.ts` (TV remote focus),
    `safeAreaFallback.ts` (Android status-bar inset CSS vars), `dockScroll.ts`.
  - **Misc feature logic**: `christmasModeContext.ts`, `kidsMode.ts`,
    `experimentalFeatures.ts`, `finishPlanner*.ts`, `notifications.ts`,
    `spoilerShield.ts`, `searchFilters.ts`/`searchSuggest.ts`/`searchHistory.ts`,
    `pendingFilters.ts` (memory-only, one-use navbar-to-Search filter handoff).
  - **og/** — the Worker-safe share-card image renderer (public/wasm-based).
- `integrations/supabase/` — Supabase client setup (`client.ts` browser,
  `client.server.ts` server, `auth-middleware.ts`).
- `hooks/` — shared React hooks (e.g. `usePlaybackProgress`).
- `styles.css` — one global stylesheet; feature CSS is grouped with comments
  (search for the feature name, e.g. `ww-catalog-rows`, `ww-player-surface`).

## Backend

- `supabase/migrations/` — hand-written SQL migrations (Postgres/RLS). This is
  the real schema source of truth.
- `drizzle/` — Drizzle ORM schema/config mirroring the Supabase schema for
  typed server-side queries; `drizzle/migrations/` is generated, don't hand-edit.

## Android app: `apk/`

- `app/src/main/java/pro/watchwave/app/MainActivity.java` — the whole native
  shell: WebView setup, edge-to-edge/system-bar handling, the
  `PlayerBridge` JS interface (Settings ↔ native prefs, e.g. auto-landscape),
  the self-update flow (`showMandatoryUpdate`, checks GitHub Releases),
  Android back-button bridging to the web app.
- `MediaPlaybackService.java` — background media session (e.g. notification
  controls) for the app's media playback.
- `build-apk.sh` — the entire build: aapt2 compile/link, javac, d8, align,
  sign. **No `R.java` is generated** — don't reference Android resource IDs
  from Java; bundle any new binary asset by adding it to this script's
  post-link zip-append step and load it via `getAssets().open(...)`.
- Versioning: bump `versionCode`/`versionName` in `AndroidManifest.xml`
  *and* `CURRENT_APP_VERSION`/`WHATS_NEW` in `src/components/AppDownloadModal.tsx`
  together on every release.

## Desktop app: `watchwave/`

- `electron/` — TypeScript source: `main.ts`, `preload.ts`, `media.ts` (media
  key/session handling), `pip.ts` (picture-in-picture), `presence.ts` (Discord
  rich presence), `shortcuts.ts`, `storage.ts`, `types.ts`, `status.ts`.
- `electron-builder.yml` — packaging config; `build/icon.png` is the app icon
  input (gitignored — copy a transparent source like
  `public/assets/icon-1024.png` over it before building; don't use
  `apk/watchwave_icon_256.png`, which has a baked-in white background).
- `package.json`'s `"version"` must be strict semver for electron-builder —
  use a temporary `"2.2.7-N"` value only during the build, then restore the
  real `"2.2.7.N"` value with a direct edit afterward (not `git checkout --`,
  which reverts to the last *committed* value, not the intended new one).
- Build: `npm run dist` inside `watchwave/` → `dist/WatchWave_Setup.exe` +
  `dist/.icon-ico/icon.ico`.

## Release mechanics (both apps update via GitHub Releases)

- Android: `MainActivity.java`'s update checker reads the latest release on
  the `WatchWave` GitHub repo, compares `versionName`, and shows a mandatory
  update dialog with the release's size and notes.
- Desktop: `electron/updater.ts` uses `electron-updater`, which reads the same
  repo's releases via `latest.yml` (generated locally by `npm run dist`,
  since it runs with `--publish never`). Upload `dist/latest.yml` alongside
  `WatchWave_Setup.exe` on every release, or old installs won't see the new
  version.
- **github.com/theSideQuestNPC/WatchWave** is the public open-source repo:
  full source and binary releases both live there. `popcornflixer` is a
  private working copy, not the canonical public repo — see `HANDBOOK.md`.
- The live website is a Lovable-connected project tracking `popcornflixer`;
  pushing there syncs the code into Lovable but does **not** publish it
  live — a separate explicit deploy/publish step is required for
  watchwave.pro to update. Mirror (force-push, since the two repos' history
  diverged when `WatchWave` went public) finished changes to `WatchWave`'s
  `main` too, so the public repo doesn't lag behind.

## Licensing / do-not-reuse assets

See `HANDBOOK.md`'s "Licensing & assets" section before reusing anything
from `public/` in a fork or derivative project.
