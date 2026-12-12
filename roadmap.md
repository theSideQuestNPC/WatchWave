# Cleanup and privacy review
- [x] Harden backup validation, account isolation and replace-import safety; 15 tests plus signed-in Replace/Export and failed-transaction checks pass.
- [x] Fix the reported analytics hydration mismatch; route live-feed reads through a fixed-origin endpoint. External feed currently returns 404; restoration depends on the provider.
- [x] Remove two proven orphan modules; preserve all image/icon assets and packaging tools.
- [x] Check owner-only database policies and privileged-function boundaries; remove anonymous grants and user grants on integration tables; blank credential examples. Hosted runtime environment remains platform-managed.
- [ ] Full security certification and provider credential rotation are not completed: historical provider keys require replacement by their issuer; broader auditing exceeds this bounded pass.

# Public-folder cleanup
- [x] Group loose media and simplify filenames; preserve asset logos, icon sizes and saved avatar paths.
- [x] Verify moved media and updated references: all 83 files retain identical contents and serve successfully; signup image renders; build passes.

# Guest access and Christmas polish
- [x] Remove Christmas row divider lines.
- [x] Add prominent guest entry, restore local sessions, enforce guest restrictions and test; guest browser flow and six rules pass.
- [x] Replace disliked ornaments with lightweight evergreen, gift and character scenes across pages.
- [x] Add Christmas shelves to Home and catalog pages; use deferred feeds, bounded shared caching and transform-only decorations; signed-in desktop/mobile checks pass.

# Snow, navigation and download notices
- [x] Make capped uneven snow visible, add static texture and small festive accents; reduced-motion pile measured at 56px within the 88px maximum.
- [x] Refine guest entry and shrink the dock smoothly on scroll without clipping; phone guest entry and real scrolling checks pass.
- [x] Update privacy, disclaimer, terms, footer and the download notice with qualified third-party responsibilities.
- [x] Check targeted tests and desktop/mobile screens; five tests pass and independent review found no retained bugs. Actual-device performance and third-party download transfers were not tested.

# Sports-only navigation
- [x] Remove Live TV page imports and Home/Categories channel shelves; keep Sports and redirect old links.
- [x] Check navigation, no TV-guide requests, tests and build; guest browser check passes and independent review found no retained issues.

# Search and link previews
- [x] Replace broken preview images with branded, correctly sized WatchWave and Sports cards.
- [x] Add consistent public-page search/social tags, self-referencing canonicals and complete sitemap discovery.
- [x] Verify rendered metadata, image sizes, targeted tests and build; Home, Movies and Sports browser checks pass with no page errors.

# Favicon and richer link previews
- [x] Add a standard WatchWave favicon and the requested generic share-card wording.
- [x] Add title-specific cards with artwork, title logo, type, year, rating and up to three genres.
- [x] Verify generated images, crawler metadata, tests and build without changing normal navigation; Fight Club renders as a 1200×630 PNG and ten tests pass.

# Movie links showing the website card
- [x] Replace the logo request that returned 404 on the external host with the existing bundled wordmark.
- [x] Keep title failures title-specific, refresh image URLs, and retain generic cards only for non-title pages.
- [x] Verify the exact Klaus link in Chromium and crawler metadata; thirteen tests and the build pass.
- [ ] Verify on watchwave.pro after the latest code is deployed to its current external host; the existing live endpoint still redirects to the website image.

# Movies dock and poster report
- [x] Keep phone dock search inside the dock; browser checks pass for Movies, TV Shows and Home at 320–768px, including Movies scroll compaction and search opening.
- [x] Keep featured posters proportional and contained, with details below; all four featured screens pass web and simulated Android checks, desktop controls remain visible, and build passes. Loading placeholders share the revised layout; catalog cards, details and profile backgrounds were read and already contain their artwork. Physical APK testing was not available.
