# Migrate WatchWave from Firebase to Lovable Cloud (Supabase)

Full replacement of Firebase Auth + Firestore with Lovable Cloud auth and Postgres. No Firebase code, config, or env vars remain when done.

## What exists today (Firestore)

```text
users/{uid}                            username, email, createdAt, provider
usernames/{username}                   uid                (public uniqueness registry)
users/{uid}/profiles/{pid}             name, avatar, hasPin, kids, timestamps
users/{uid}/profiles/{pid}/titles/{t}  per-title watch state + progress
users/{uid}/profiles/{pid}/{list}/{d}  my-list / continue-watching entries
users/{uid}/pinAuth/{pid}              PIN hash + salt
```

Consumers: `src/lib/authContext.tsx`, `src/lib/profileDb.ts`, `src/lib/storage.ts`,
`src/lib/titleState.ts`, `src/routes/onboarding.tsx`, `src/routes/profile.tsx`,
`src/lib/errors.ts`, `src/server.ts` (CSP), `src/lib/firebase.ts`.

## 1. Database schema

New tables in `public`, all with GRANTs, RLS enabled, and owner-only policies keyed on `auth.uid()`:

- `profiles_account` — one row per auth user: `user_id` (PK), `username` (unique, citext-style lowercase), `email`, `provider`.
- `watch_profiles` — the Netflix-style profiles: `id`, `user_id`, `name`, `avatar`, `kids`, `has_pin`, `pin_hash`, `pin_salt`, timestamps. PIN columns stay unreadable by clients via a column-restricted view + a `verify_profile_pin(profile_id, hash)` security-definer function.
- `title_states` — `(profile_id, media_type, media_id)` unique: `status`, `progress_seconds`, `duration_seconds`, `season`, `episode`, `completed`, `updated_at`.
- `list_items` — `(profile_id, list, media_type, media_id)` unique: arbitrary `payload jsonb` for the existing list docs (my-list, continue watching), `updated_at`.
- `username_available(text)` — security-definer function returning a boolean, so signup can check availability without exposing a readable username table.
- `updated_at` triggers on all mutable tables.

Username uniqueness moves from a public registry document to a unique index (atomic, no transaction dance, no public read surface).

## 2. Auth rewrite

`src/lib/authContext.tsx` keeps its exact public API (`signUp`, `signIn`, `signInWithGoogle`, `logout`, `sendPasswordReset`, `changePassword`, `deleteAccount`, `checkUsernameAvailable`, `rememberMe`) so no calling component changes shape.

- Email/password via `supabase.auth.signUp` / `signInWithPassword`; username stored in `profiles_account` + user metadata.
- Google via the Lovable managed broker (`lovable.auth.signInWithOAuth("google", { redirect_uri: window.location.origin })`), plus enabling the Google provider. The existing "Google email not registered goes to onboarding" behaviour is preserved by checking for a `profiles_account` row after sign-in.
- Password reset: `resetPasswordForEmail` with a new public `/reset-password` route that sets the new password.
- Change password: `supabase.auth.updateUser({ password })`.
- Delete account: server function that removes the user's rows and deletes the auth user.
- "Remember me": Supabase persists sessions in localStorage, so the toggle switches between persisted and session-scoped storage and clears the session on logout.

## 3. Data layer rewrite

- `profileDb.ts` — same synchronous read API and local cache, but hydrate/mirror against `watch_profiles`. PIN set/verify go through the security-definer function.
- `titleState.ts` — Firestore `onSnapshot` becomes a Supabase Realtime channel on `title_states` filtered by profile, with the same event dispatching so the UI keeps updating live.
- `storage.ts` — list writes/deletes map to `list_items` upserts/deletes.
- `onboarding.tsx` — writes the account row, first profile, and starter list in one batched call.
- `errors.ts` — Firestore error codes replaced with Postgres/PostgREST codes (`23505` unique violation, `42501` RLS denial, network errors).

## 4. Cleanup

- Delete `src/lib/firebase.ts` and `firestore.rules`; remove the `firebase` dependency.
- Drop Firebase env vars from `.env.example` and Firebase origins from the CSP in `src/server.ts`.
- Remove Firebase IndexedDB wipe logic and `firebase:authUser:` localStorage probes.

## Gotchas to flag

- **Existing Firestore data is not migrated.** There is no server-side bridge between the two backends; current accounts, profiles, and watch history stay in Firebase and will not appear after the switch. Users re-register unless a one-off export/import is done separately.
- Email confirmation is on by default, so signup no longer returns a session immediately; the UI will show a "check your email" state unless auto-confirm is enabled.
- Sign-in by username is still not possible (auth needs an email), matching current behaviour.
- Realtime needs the table added to the publication and RLS policies scoped per user, otherwise subscribers get nothing.

## Technical notes

Client access uses the generated `@/integrations/supabase/client`. Privileged work (account deletion) uses a `createServerFn` with the auth middleware. No Supabase Edge Functions are added.
