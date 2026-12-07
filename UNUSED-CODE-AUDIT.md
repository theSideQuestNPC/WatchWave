# Unused-code audit

## 2026-12-05 bounded cleanup and privacy pass

- Removed two confirmed unreferenced modules: `src/lib/hubMarkup.ts` and the obsolete Next-style `src/app/api/download/route.ts`. The active TanStack download route remains.
- Preserved all images, icons, asset pointers, avatar trees and packaging tools.
- Replaced multi-request backup imports with one owner-scoped database transaction; added strict settings allow-list, private-field filtering, collection support and device completion/tombstone cleanup.
- Verified 15 backup tests, 18 live-guide/recovery/PIN/sanitization regressions, signed-in settings Replace/Export, rollback after invalid rows, and inaccessible foreign-account rows. Latest automatic build passed.
- Fixed analytics initial-render mismatch and unsupported-host analytics requests.
- Same-origin live-feed requests no longer depend on provider CORS; the provider's manifest currently returns 404, so the endpoint returns a safe 502.
- Credential values were blanked in `.env.example`; the platform requires the managed `.env` to stay tracked. Historical provider credentials cannot be revoked by source cleanup and should be rotated through their issuer.
- This is a bounded review, not a security certification or full dependency/deep scan.

Date: 2026-11-12

## Summary

- Removed 76 TypeScript/JavaScript modules identified by a previous static
  import-graph scan as unreachable from application/build roots.
- Kept `src/components/Navbar.orig.tsx` because it already had worktree edits.
  Kept `src/lib/playerSignal.ts` because tests reference it.
- The latest
  `tsc --noEmit --noUnusedLocals --noUnusedParameters --pretty false` run found
  38 unused-related diagnostics (37 TS6133, one TS6196). These are candidates;
  unused parameters may be part of public or compatibility APIs.
- A literal filename scan previously flagged 30 files under `public/`. These
  may be referenced by browser conventions, generated paths, or remote
  workflows; filename matching alone is not sufficient reason to delete them.
- Public avatar trees use generated paths and are not classified as unused.

## Remaining TypeScript unused candidates

- [HistoryCards.tsx](src/components/HistoryCards.tsx): `totalMinutes`
- [ChannelPanel.tsx](src/components/live/ChannelPanel.tsx): `onWatch`
- [LiveHero.tsx](src/components/live/LiveHero.tsx): `name`, `revealControls`,
  `onWatch`, `onOpenGuide`, `mark`
- [MediaCard.tsx](src/components/MediaCard.tsx): `portrait`
- [Navbar.orig.tsx](src/components/Navbar.orig.tsx): `MessageSquare`
- [TitleModal.tsx](src/components/TitleModal.tsx): `MediaType`, `prefetchQuery`,
  `formatTimestamp`, `notify`, `isMobile`, `navigate`, `openModal`, `active`
- [Top10Row.tsx](src/components/Top10Row.tsx): `CARD_W_DESKTOP`,
  `CARD_W_MOBILE`
- [usePlaybackProgress.ts](src/hooks/usePlaybackProgress.ts): `cur`
- [api.ts](src/lib/api.ts): `tmdbAnimeArtworkCached`, `ANIME_GENRE_NAMES`,
  `getCurrentSeason`, `computeNextBroadcastDate`,
  `ALLOWED_MOVIE_TV_PROVIDER_IDS`, `VR_BRAND`
- [dataFetch.ts](src/lib/dataFetch.ts): `force`
- [historyStats.ts](src/lib/historyStats.ts): `key`
- [liveTv.ts](src/lib/liveTv.ts): `cleanName`
- [progress.ts](src/lib/progress.ts): `WATCH_STATUSES`, `session`,
  `checkAllEpisodesCompleted`, `item`
- [progressIndex.ts](src/lib/progressIndex.ts): `sStr`, `eStr`
- [torrentio.ts](src/routes/api/torrentio.ts): `Quality` (TS6196)
- [preview.ts](src/routes/lovable/email/auth/preview.ts): `ROOT_DOMAIN`
- [onboarding.tsx](src/routes/onboarding.tsx): `n`

Previous candidates in active files were cleaned up, including unused imports
and helpers in auth, hero, media-card, top-10, progress, email templates,
explore, home, profile, and signup modules.

## Other orphan candidates

- `src/components/Navbar.orig.tsx` is an unreferenced backup file; preserved
  because it contains pre-existing worktree edits.
- `src/assets/rotten-tomatoes-logo.png.asset.json` and
  `src/assets/watchwave-logo.png.asset.json` have no source references and may
  be tooling sidecars.
- `tmp_channels.json` appears to be a data dump without source/script
  references.
- Root-level `logo.png`, `logo.ico`, and `vidhawk-*` image files have no
  app-source references and are outside `public/`; check packaging workflows
  before removing.
- `public/robots.txt` and `public/logo.ico` may be consumed by crawlers and
  browsers without app references. The `avatars_web`, `netflix-avatars-main`,
  and `webp/webp` trees are addressed through generated paths.
- `public/netflix-avatars-main/README.md` and `LICENSE` are not runtime files;
  retain the license with its bundled avatar collection.
- `scripts/combine-playlists.js`, `scripts/finalize-playlist.js`, and
  `scripts/setup-epg.js` are not package-script commands, but appear to be
  operator tools; their associated data may be consumed/generated externally.

## Validation and limitations

- Static import-graph scans follow relative imports, literal imports, and the
  `@/` alias but cannot prove runtime reachability.
- TypeScript no-unused checks do not prove behavioral or API-level
  irrelevance. The stricter command exits nonzero while the diagnostics above
  remain.
- Standard TypeScript checking and the production build pass.
- No dependency analyzer is configured; dependencies were not removed based
  only on text matching.
