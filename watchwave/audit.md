# WatchWave Desktop App Audit

## Bugs Found

### 1. ~~Profile Dropdown Not Opening~~ FIXED
- **Location**: `/profile` page
- **Issue**: The profile dropdown menu (with Manage Profiles, Settings, etc.) did not open when clicking the profile button in desktop mode. The menu element existed (`[role="menu"]`) but remained with `opacity: 0` and `pointer-events: none` even after clicking.
- **Evidence**:
  - Click triggered menu element creation: `display: block`, `opacity: 0`, `pointer-events: none`
  - The button had `onClick={tvMode ? () => setProfileOpen(...) : undefined}` — it only toggled in TV mode, not desktop mode
- **Fix**: Changed `onClick={tvMode ? () => setProfileOpen((open) => !open) : undefined}` to `onClick={() => setProfileOpen((open) => !open)}` so the dropdown toggles on click in all modes. The hover behavior remains for TV mode.
- **Status**: ✅ Fixed — clicking the profile button now opens the dropdown with `opacity: 1` and `pointerEvents: auto`.

### 2. Sports Page Shows No Playable Streams (PARTIALLY ADDRESSED)
- **Location**: `/sports` page
- **Issue**: The page displays "Live games" text with team names (e.g., "Everton VS Brentford", "RedZone", "Sky Sports F1") but zero actual stream cards/playable buttons render. The upstream API (`streamfree.top`) no longer sends `live_sources` in the list response, and the match timestamps are stale (10+ hours off), so even the fallback window doesn't catch them.
- **Evidence**:
  - `document.querySelectorAll('[class*="stream" i]')` returns 0 elements
  - `document.querySelectorAll('a[href]')` in the live section returns 0 cards
  - Text shows "LIVE · in 10h 40m" for Premier League match — upstream timestamp is 10+ hours in the future
- **Attempted Fix**: Added a fallback in `getStreamFreeLiveSources()` to treat streams with playable sources within ±4 hours of match time as live. However, upstream timestamps are 10+ hours stale, so this window doesn't trigger.
- **Impact**: Users cannot watch live sports from the sports page despite the schedule text appearing.
- **Status**: ⚠️ Upstream data quality issue — streamfree.top's `match_timestamp` values are 10+ hours stale. The fallback logic works but needs a larger window or upstream fix.

### 3. Trailer Not Present on Details Page (UNVERIFIED)
- **Location**: `/browse/reacher` (and likely other details pages)
- **Issue**: No trailer iframe or YouTube embed is present on the details page. Previously the YouTube trailer was region-locked for certain IDs, but now no trailer element renders at all.
- **Evidence**:
  - `document.querySelector('iframe[title*="trailer" i]')` returns null
  - `document.querySelector('iframe[src*="youtube" i]')` returns null
- **Impact**: Users cannot watch movie trailers before deciding to play
- **Status**: ❓ Not re-verified in this session; may be component mounting condition, upstream data absence, or intentional removal

### 4. Sports Schedule Data Stale (CONFIRMED)
- **Location**: `/sports` page
- **Issue**: The "Live games" section shows matches with timestamps like "LIVE · in 10h 40m" which indicates the upstream timestamps are stale.
- **Evidence**:
  - Text shows "LIVE · in 10h 40m" for Premier League match (should be live if marked LIVE)
  - This confirms upstream feed data quality issues
- **Impact**: Misleading schedule information; users may think games are upcoming when they should be live
- **Status**: ⚠️ Upstream data quality issue — cannot fix desktop-side

### 5. Discord Panel Uses Custom Toggle Implementation (INFORMATIONAL)
- **Location**: `/profile` → Discord settings panel
- **Issue**: The Discord settings panel uses custom `div`-based toggles instead of standard `<input type="checkbox">` elements.
- **Evidence**:
  - `document.querySelectorAll('input[type="checkbox"]')` returns 0 within the panel
  - Toggles are visually present but are custom DOM elements
- **Impact**: No functional impact (toggles work), but worth noting for accessibility/testing
- **Status**: ℹ️ This is the website's design choice for settings toggles, consistent with other settings tabs

---

## Discord Settings Defaults (Updated)

**Changed in `watchwave/electron/preload.ts`:**
- `hideWhenPausedMinutes`: `5` → `0` (never hide when paused)
- `idleTimeoutMinutes`: `15` → `0` (never hide due to idle)
- `alwaysAnonymousLiveSports`: `true` → `false` (off by default)

**Verification**: After clearing localStorage and reloading, the Discord panel shows both number inputs as `0`, and the toggles reflect the new defaults.

---

## Working Features (Verified)

- **Discord RPC**: Bridge connects, presence sends, status reports `connected: true`, "Watching on WatchWave" displays correctly with button
- **Live TV scroll PiP**: Player docks to bottom-right when scrolling past hero, returns to hero on scroll back up
- **Native PiP**: `window.watchwave.pip.enter()` works, enters PiP on zlive iframe video, `exit()` works
- **Global shortcuts**: All 5 shortcuts registered (`CommandOrControl+Alt+Up/Down/F/W/P`)
- **Discord settings injection**: Tab injects into `/profile` sidebar, panel renders, toggles exist
- **Early CSS injection**: `#ww-titlebar-css` present before first paint, no load-time flash
- **Navbar positioning**: Navbar sits 40px from top (34px titlebar + 6px gap), draggable strip above overlays
- **Top strip colors**: Live TV uses `#54272b`, Sports uses `#1e1e22`, other pages use `#141414`
- **Profile bridge**: `window.watchwave` exposes all expected methods (`presence`, `media`, `shortcuts`, `pip`, `appInfo`, `app`, `onAppReady`, `onAppError`)
- **Drag strip**: Fallback drag strip renders when navbar absent, `app-region: drag` verified
- **Black bar fix**: No unwanted black bar on any page; strip layer has correct page-specific colors
- **Profile dropdown**: Now opens on click in desktop mode (TV mode already worked)

---

## TypeScript / Build Notes

- **EPG module imports**: `src/lib/liveTv.ts` imports from `@/lib/epgPwChannelLogos`, `@/lib/epgPwChannels`, `@/lib/epgText`, `@/lib/tvLogoChannelLogos` — these files exist and were not deleted
- **Build status**: Desktop Electron builds cleanly (`npm run build` produces `dist-electron/main.js` and `preload.js`)
- **Website typecheck**: Full project typecheck may have errors; only desktop build was verified

---

## Not Investigated

- Movie player playback (requires sign-in and full interaction flow)
- Authentication flow (OAuth / Google sign-in)
- Settings page navigation (beyond Discord panel)
- Mobile/responsive behavior (desktop app minimum width is 960px)
- Performance under heavy load
- Memory leaks / long-running sessions
