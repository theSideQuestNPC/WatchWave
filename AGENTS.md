# Architecture rules

Read `CODE_MAP.md` first to find the right file without re-exploring the
tree. See `HANDBOOK.md` for the human-facing overview and the licensing
notice on `public/` assets (don't reuse the logo or the third-party avatar
packs). When a change makes a rule below stale, or adds something
`CODE_MAP.md` should mention, update that file in the same change — these
documents are meant to stay accurate, not go stale like a one-off report.

- Guest access uses the existing guest namespace and one local profile; never create anonymous Cloud accounts. Enforce collection and reaction restrictions at the shared write boundary, and suppress Christmas mode and match scores for guests.
- Christmas shelves reuse keyword discovery through deferred Row feeds so offscreen festive shelves make no immediate requests.
- Seasonal decorations use the existing Christmas-mode switch and semantic Christmas tokens, remain pointer-transparent and lightweight, and hide during main playback; mobile decorations never add layout spacing.
- Password recovery uses Cloud Auth recovery OTP verification before password updates; never unlock the password form from generic sign-in events or an existing session. Domain allow-list, email templates and OTP lifetime are hosted settings, not custom token storage.
- Catalog shelves defer offscreen mounts and discovery queries, window long horizontal lists, and omit hover-panel scroll padding on touch devices to keep interaction work bounded.
- Playback renders one native provider iframe without app chrome or automatic provider changes; reveal it on iframe load or a trusted message so autoplay-off viewers can press Play. Retry only stalled loads through src/lib/vidriftHosts.ts after a generous load timeout, never message silence after load; preserve trusted progress/resume messages and keep the iframe stable during internal episode changes.
- Hero trailers do not loop; trailerEnded normalizes native YouTube state events (`info`), wrapper events (`data`), and playback-info completion. Bind listeners to the mounted iframe window and advance once per video so late or duplicate events cannot skip titles.
- Playback initializes watch status only when unset; identical title-state patches are no-ops and throttles are account/profile scoped, preventing automatic exit flushes from being treated as rapid user actions.
- Trailer surfaces use useTrailerPlayback to unmount embeds when obscured, offscreen, tab-hidden, or main playback is open; iframe removal stops audio even before YouTube commands are ready.
- Sign-up PIN edits use a form-lifetime saved-PIN reference and the signupPin helper; never persist raw PINs or bypass server current-PIN checks, so revisiting the step remains safe and repeatable.- Simkl uses the OAuth 2.0 device flow (`/oauth2/device` + `/oauth2/token`) with encrypted device codes and refresh tokens; its client ID is registered as a V2 app, so the legacy `/oauth/pin` endpoint is rejected.
- Data export/import uses an explicit settings allow-list and strips nested private fields; only the verified current account may transfer data, preventing other-account device settings from leaking.
- Backup imports use the security-invoker import_watchwave_data transaction with auth.uid() ownership; clear device buckets only after success so failed replacements cannot destroy saved data.
- Analytics must opt in after hydration only on supported hosting origins; server and initial client trees must remain identical.
- TV mode (forced by ?tv=1, localStorage tvMode=1 or TV user agents via src/lib/tvMode.ts) swaps the Navbar for TvSidebar and relies on the single focus manager in src/lib/spatialNav.ts; the sidebar handles its own keys and content navigation never targets it, so new TV focus behavior belongs there rather than in per-component key handlers.

- Group public media under logos/, images/, icons/ and videos/ with descriptive kebab-case names; preserve assets/ icon variants and persisted avatar URLs to avoid breaking packaging and saved profiles.
- Serve bundled font files from public/fonts/ with their licenses and root-relative CSS URLs so preview and published pages do not depend on package-path URL resolution.
- Mobile status-bar clearance belongs to the root data-mobile-safe-page wrapper (excluding title routes and TV); fixed settings owns its inset and viewport-sized profile content subtracts it to avoid double spacing.
- Top status-bar clearance (--safe-top) applies only in the Android APK, detected by the android-app class the shell injects (its user agent has the WebView marker stripped, so UA checks cannot identify it) via src/lib/safeAreaFallback.ts, using env() or a 28px fallback; the website, including other WebViews, keeps 0 because the owner wants no extra top space there.

- The Christmas canvas alone owns bounded accumulating snow using the shared viewport height limit; do not render decorative gifts beside the bottom pile.
- Dock scroll compaction uses a shared hysteresis helper and transform-only easing, keeping tab geometry stable and avoiding threshold flicker.
- Phone dock width is viewport-bounded with flexible tabs and a reserved search slot, so active labels cannot push search outside the dock.
- Mobile featured posters keep their 2:3 image area with details below it and clipped surface overflow; the mobile hero instead fills the viewport with its artwork above the details and dock clearance below, and Android height overrides apply only at desktop breakpoints to avoid cropping poster titles or covering the dock.
- Third-party download notices distinguish media files from app assets and qualify liability and safe-harbour claims under applicable law.

- Deferred discovery sections render cheap RowSkeleton fallbacks before mounting; Loading fallbacks preserve deferred requests rather than eagerly mounting expensive shelves.

- Sports uses /sports; /live permanently redirects without importing the TV guide. Home and Categories must not mount TV channel shelves while Live TV is disabled.
- Dynamic title share cards use the vendored Worker-safe renderer in src/lib/og with public/wasm binaries loaded by URL and embedded remote artwork; generate them only for public share-image requests and keep normal navigation free of metadata lookups.
- Title share cards load Inter and the existing bundled wordmark from public URLs, cropping its transparent margins in the renderer so self-hosting does not depend on Lovable's asset proxy; keep details unboxed.
- Title-card failures fall back only to that title's trusted artwork, or a non-cacheable unavailable response; generic website cards belong only to non-title links.
- Share-card detail text chooses black or white from local rendered artwork luminance, preserving the unboxed design and limiting analysis to the details strip.
- The trailer popup on title details is user-controlled: it mounts only while open and blocks the hero trailer; do not tie it to useTrailerPlayback, which would restart it on tab return.
