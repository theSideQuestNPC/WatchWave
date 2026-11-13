# WatchWave — Final Error Report

**Audit date:** 2026-11-13  
**Environment:** Local Vite development server (`127.0.0.1:5173`), Bun test suite  
**Scope:** Route smoke checks, safe browser interactions, responsive spot checks, browser/server error monitoring, and all automated tests.

## Executive summary

- **3 confirmed findings:** two failing automated tests and one dialog keyboard-accessibility issue.
- **1 intermittent service observation:** the first local IntroDB lookup timed out; an immediate retry succeeded.
- No browser JavaScript exceptions or persistent browser console errors were observed during the route sweep.
- The signed-in catalog, playback, profile, and settings actions could not be exercised because no authenticated test account/profile was available. No account was created and no external download, playback, email, or destructive action was initiated.

## Findings

| # | Severity | Area | Finding | Evidence / impact | Confidence |
|---|---|---|---|---|---|
| 1 | MEDIUM | Data-fetch cache | Cache eviction regression test fails. | `bun test` expected the first of 320 settled entries to be evicted after the 300-entry limit was exceeded; re-fetching it did not invoke the loader again (`expected 2 calls, got 1`). This leaves the cache bound behavior unverified and may allow old entries to remain longer than intended. See `src/lib/dataFetch.ts` and `src/lib/__tests__/dataFetch.test.ts`. | 9/10 |
| 2 | MEDIUM* | Post-profile redirect | Redirect test and current implementation disagree about browse-page destinations. | The test expects `/tv` (and other browse paths) not to be retained, but `rememberPostProfilePath()` currently stores all storable paths; the full test run receives `"/tv"` instead of `null`. This is a confirmed test failure, but the code comment explicitly describes retaining browse paths, so the intended behavior needs to be decided before changing either side. See `src/lib/postProfileRedirect.ts` and `src/lib/__tests__/postProfileRedirect.test.ts`. | 8/10 |
| 3 | LOW | Forgot-password dialog | Escape does not dismiss the dialog. | On `/auth`, open “Forgot password?” and press Escape: the modal remains open and continues intercepting input. Its Close button works. The separate app-download dialog does close with Escape. See `src/components/AuthPageView.tsx`. | 10/10 |
| 4 | LOW (intermittent) | IntroDB lookup | One cold local-proxy lookup timed out, then succeeded on retry. | A valid TV episode lookup returned HTTP 502 after the server-side six-second timeout and logged an `AbortError`; the immediate retry returned HTTP 200 with a valid outro timestamp. This is consistent with a transient upstream/network delay, not a persistent outage. See `src/routes/api/public/introdb.ts`. | 7/10 |

*\*Finding 2 is a test/behavior contract mismatch, not a confirmed user-facing defect.*

## Automated test results

Command: `bun test`

- **76 passed**
- **2 failed**
- **78 total tests across 23 files**

Failures:

1. `src/lib/__tests__/dataFetch.test.ts` — “evicts old settled query entries from the in-memory cache”: expected 2 loader calls, received 1.
2. `src/lib/__tests__/postProfileRedirect.test.ts` — “reloads of browse pages never steer the post-picker landing”: expected `null`, received `"/tv"`.

No files related to these failures were modified during this audit.

## Browser and interaction checks

### Routes

Probed `/`, `/auth`, `/signup/email`, `/reset-password`, `/terms`, `/privacy`, `/disclaimer`, `/faq`, `/categories`, `/collections`, `/movies`, `/tv`, `/anime`, `/live`, `/sports`, `/upcoming`, `/search`, `/explore`, `/my-list`, `/my-space`, `/profile`, `/notifications`, and `/awards`.

- Route responses returned HTTP 200 during the sweep except `/auth`, which timed out once while navigation was immediately moving between routes; direct navigation to `/auth` then rendered normally.
- Legal/help pages rendered content.
- Protected routes eventually redirected to sign-in when no authenticated user/profile was available. A profile-loading screen appeared briefly during initial resolution, then cleared.
- Because of that redirect, routes requiring sign-in were not functionally audited beyond the gate.

### Safe controls exercised

- Sign-in password visibility toggled both directions.
- “Remember me” toggled and was restored to its initial state.
- Empty sign-in showed inline email validation without attempting authentication.
- Forgot-password dialog opened; submitting it empty showed validation; Close dismissed it. Escape did not dismiss it (Finding 3).
- App-download dialog opened, listed desktop and Android links, and closed with Escape. Download links were not followed.
- “Create new account” navigated to the welcome step.
- Signup email Continue was disabled while empty, enabled for a synthetic `.invalid` address, advanced to the password step, and Back returned to the email step. Account creation was not attempted.
- Password recovery page rendered its email/code fields; no email was sent and no code was submitted.

### Layout and runtime

- At **390×844**, the sign-in page had no horizontal overflow and no broken images among loaded images. Vertical scrolling was present for content below the viewport.
- At **1365×900**, the sign-in form and modal controls were visible and usable.
- Route-sweep monitoring recorded **0 browser console errors** and **0 uncaught page errors**. One failed `/auth` request was an `ERR_ABORTED` caused by the scripted navigation to the next route.
- The development server emitted a non-blocking stylesheet-preload warning and aborted-request logs during rapid route changes. These were not reproduced as browser runtime errors.

## IntroDB check

The public IntroDB segments API and the local `/api/public/introdb` proxy both returned valid TV outro data on successful requests. The local proxy had one initial timeout followed by a successful retry; this is reported as intermittent rather than a confirmed sustained failure.

## Coverage limits / recommended next test

This was a broad smoke audit, not a literal click of every control in every signed-in view. No test credentials were provided, so collection editing/deletion, title actions, playback and auto-next, reminders, live TV/sports playback, profile settings, and account-only controls remain **untested**. For a complete end-to-end pass, provide a disposable test account/profile with non-production data and an agreed set of safe destructive-action targets.
