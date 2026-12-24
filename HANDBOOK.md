# WatchWave Developer Handbook

For humans working on or forking this repo. If you're an AI coding agent,
read `AGENTS.md` (architecture/behavior rules) and `CODE_MAP.md` (where
things live) instead — this file is written for people.

**Keep this current.** When a change affects how the project is run, built,
licensed, or structured at a level a newcomer would care about, update this
file in the same change, not later.

## What this is

WatchWave is a streaming-discovery web app (movies/TV/anime/sports), plus a
thin Android WebView wrapper and a thin Electron desktop wrapper around the
same website. See `CODE_MAP.md` for the full layout; the short version:

- **Website** (`src/`, Cloudflare Worker + TanStack Start + React 19 +
  Tailwind 4): the real app. TMDB/AniList for catalog data, Supabase for
  auth/data, optional Trakt/Simkl sync.
- **Android app** (`apk/`): a raw WebView shell, built without Gradle or
  Capacitor — see `apk/build-apk.sh`.
- **Desktop app** (`watchwave/`): an Electron shell, built with electron-builder.

## Running it locally

```
npm install
cp .env.example .env   # fill in your own keys — see below
npm run dev            # vite dev server, port 8080
```

You'll need your own API keys for TMDB, Supabase, and whichever optional
integrations you want (Trakt, Simkl, OMDb, Firebase, reCAPTCHA). None of the
keys in this repo's `.env.example` are filled in — there is nothing to leak.

`npm run typecheck`, `npm run lint`, `npm test` before opening a PR.

## Two repos, on purpose

- **github.com/theSideQuestNPC/WatchWave** is the public, open-source repo:
  the full source (this file included) and the binary releases (Android
  APK, Windows installer) both live here.
- **popcornflixer** is a private working copy used for day-to-day
  development; it is not the canonical public repo and isn't kept public.

When you're ready to publish a batch of changes, push to `WatchWave`'s
`main` (that's what the live website, and both apps' update checkers, read
from) — don't leave `popcornflixer` as the place other people look for the
source.

## Licensing & assets — read before reusing anything from `public/`

**The source is licensed under Apache 2.0** — see the `LICENSE` file. That
covers the code; it does not cover the name/logo or the third-party assets
below.

**The WatchWave name and logo are not licensed for reuse.** If you fork this
project, replace `public/logos/` and any WatchWave wordmark/icon before
publishing your fork — using our branding on a different app is not okay.

**Some bundled images are third-party and not relicensed by us:**
- `public/netflix-avatars-main/` — a third-party avatar pack that ships its
  own `LICENSE`/`README`; check that license before reusing it elsewhere, and
  note it uses other companies' show names/characters.
- `public/avatars_web/` — a collected set of profile-avatar images named
  after various shows; provenance/license is not tracked. Treat as "do not
  redistribute outside this app" until that's resolved.

If you're building a public fork, the safe move is to swap both avatar packs
for art you have the rights to, rather than ship them as-is.

**Stream playback** is a single embedded third-party iframe (see
`src/components/PlayerOverlay.tsx` and `src/lib/vidrift*.ts`) — this app does
not host, store, or re-encode any video itself. A few server-side resolver
modules in `src/lib`/`src/routes/api` talk to third-party mirror sites to
locate a direct playable URL; read and understand what a resolver actually
does before relying on or extending it, and keep `disclaimer.tsx`/`terms.tsx`
accurate about what the app does and doesn't host.

## Conventions worth knowing

- One global `src/styles.css`, grouped by feature with a comment banner per
  section — search for the feature name rather than adding a new file.
- Public media goes under `public/logos/`, `public/images/`, `public/icons/`,
  `public/videos/` with descriptive kebab-case names (see `AGENTS.md`).
- Every Android/desktop release bumps versions in lockstep — see
  `CODE_MAP.md`'s "Release mechanics" section.
- TV mode, guest mode, Christmas mode, and kids mode are all real,
  independently-gated feature flags, not half-finished — check
  `AGENTS.md` before changing behavior that touches any of them.

## Where to go next

- `README.md` — the public-facing overview: features, screenshot, badges.
- `AGENTS.md` — binding architecture rules (for AI agents and humans alike).
- `CODE_MAP.md` — file-by-file navigation reference.
