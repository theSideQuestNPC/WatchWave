# RPC Audit Report — Windows App & Android APK

**Scope**: Examination of all server-side RPC (Remote Procedure Call) patterns, Supabase function calls, rate limiting, and same-origin guards across the codebase.

**Date**: 2026-11-29

---

## 1. Overview

The audit examined five key files governing RPC behavior:

- `src/lib/pin.functions.ts` — Profile PIN verification and setup
- `src/lib/authContext.tsx` — Username availability checks and auth flows
- `src/lib/simkl.functions.ts` — Simkl OAuth integration and scrobbling
- `src/lib/rateLimit.ts` — Per-caller rate limiting
- `src/server.ts` — API gateway with same-origin guards

**Key finding**: RPC patterns are functional but lack granular error differentiation, fallback handling, and timeout boundaries. All RPC failures currently surface as generic "service unavailable" errors, masking the root cause.

---

## 2. File-by-File Findings

### `src/lib/pin.functions.ts`

**Server functions examined**: `verifyProfilePin`, `setProfilePinFn`, `checkUsernameAvailability`

| Function | RPC Calls | Middleware | Error Handling |
|---|---|---|---|
| `verifyProfilePin` | `verify_profile_pin` | `requireSupabaseAuth` | Generic "Profile PIN service is unavailable" + code `pf/pin-service-unavailable` |
| `setProfilePinFn` | `verify_profile_pin` (optional), `set_profile_pin`, `verify_profile_pin` (confirmation) | `requireSupabaseAuth` | Same generic error for all failures |
| `checkUsernameAvailability` | `username_available` | None (public) | Returns `null` on error (doesn't block signup) — **good pattern** |

**Issues**:

1. **No error differentiation**: All three RPC failures in `setProfilePinFn` (profile lookup, current PIN verification, save) produce identical "Profile PIN service is unavailable" error with code `pf/pin-service-unavailable`. Users and code cannot distinguish between:
   - Profile record not found
   - Current PIN incorrect
   - Database save failure
   - RPC not configured in Supabase

2. **PIN regex range mismatch**: The validator uses `z.string().regex(/^\d{4,12}$/)` for PIN input, but the confirmation check also validates `p_pin` against the same regex. If the Supabase DB function `set_profile_pin` accepts PINs outside 4-12 chars (or vice versa), valid inputs will be rejected at the validator level before the RPC even runs.

3. **No transient failure monitoring**: `checkUsernameAvailability` correctly returns `null` on failure (per the comment: "A transient availability-check failure must never block sign-up"), but the error is only logged to console with no monitoring pipeline.

**Recommendations**:

- **Differentiate error codes**: Use distinct codes for each failure mode:
  - `pf/pin-profile-not-found` — profile lookup failed
  - `pf/pin-current-invalid` — current PIN incorrect
  - `pf/pin-save-failed` — save RPC failed
  - `pf/pin-service-unavailable` — RPC not configured or Supabase error

- **Add PIN range configuration**: Make the regex configurable or remove the upper bound check, letting the Supabase RPC validate. If the DB expects a specific range, document it clearly.

- **Add monitoring**: Replace `console.error` with a proper monitoring hook (e.g., sentry/analytics) for `checkUsernameAvailability` failures.

---

### `src/lib/authContext.tsx`

**RPC usage**: `checkUsernameAvailability` (imported from `pin.functions`)

**Issues**:

1. **Silent error suppression**: The `checkUsernameAvailable` hook (line 531-541) catches all errors and returns `true` (allowing signup to proceed). This is the correct policy (per the sign-up comment: "A transient availability-check failure must never block sign-up"), but:

   - Errors are only logged to console (`console.error("[username_available]", error.message)` in pin.functions.ts)
   - No structured monitoring or alerting
   - The `catch` block at line 538-540 returns `true` without any diagnostic info

2. **No retry/backoff**: If `username_available` consistently fails (e.g., Supabase down), the signup form has no visibility into the issue.

**Recommendations**:

- Add a telemetry event when `checkUsernameAvailability` fails (without blocking signup)
- Consider a simple circuit-breaker pattern: after N consecutive failures, show a subtle warning to the user rather than silently allowing signup (the unique index on `accounts.username` is the real guard, as noted in the code)

---

### `src/lib/simkl.functions.ts`

**Server functions examined**: 8 functions (`getSimklIntegration`, `startSimklPin`, `pollSimklPin`, `cancelSimklAuthorization`, `disconnectSimklAccount`, `updateSimklPreferences`, `syncSimklAccount`, `submitSimklScrubble`)

**Issues**:

1. **Dynamic imports inside every handler**: Each of the 8 handlers independently does `await import("./simkl.server")`. This means:
   - The module is loaded 8 separate times (once per call) instead of once at startup
   - If `./simkl.server` has a module resolution failure on one path, it's retried on every call
   - No shared error boundary if the module fails to load
   - Wasted CPU on repeated module evaluation

2. **`submitSimclScrubble` handles 429 correctly**: This is the only function that differentiates HTTP 429 rate-limit errors and returns `retryAfter`, which is good. But the other 7 functions have no rate-limit handling at all.

3. **No timeout on Simkl API calls**: If Simkl's servers are slow or unresponsive, these handlers will hang indefinitely.

**Recommendations**:

- **Move dynamic import to top-level**: Import `./simkl.server` once at the module level with a fallback:
  ```typescript
  let simklModule: Promise<{ simklStatus, startPin, pollPin, cancelPin, disconnectSimkl, updatePreferences, syncSimkl, scrobbleSimkl, SimklHttpError }> | null = null;
  
  async function getSimkl() {
    if (!simklModule) simklModule = import("./simkl.server").catch(() => null);
    return simklModule;
  }
  ```
  Then each handler uses `getSimkl()` instead of repeated imports.

- **Add timeouts**: Wrap `scrobbleSimkl` calls in a `Promise.race` with a timeout (e.g., 10 seconds).

- **Add rate-limit handling to all functions**: At minimum, catch `SimklHttpError` with status 429 and return a `retryAfter` field, similar to `submitSimklScrubble`.

---

### `src/lib/rateLimit.ts`

**Issues**: None found — the implementation is solid.

**Strengths**:

- Per-caller rate tracking via `clientKey()` (uses `cf-connecting-ip` header, falls back to `x-forwarded-for`)
- Configurable limits per key
- `retryAfter` seconds returned in verdict for 429 responses
- Best-effort bucket cleanup (`MAX_BUCKETS = 5000`)
- Reasonable defaults: 60 resolver calls/min, 120 downloads/min

**Minor improvement**: The `retryAfter` is computed as `Math.ceil((bucket.resetAt - now) / 1000)` — whole seconds. Consider whether sub-second precision is needed (it's fine for HTTP `retry-after` headers).

---

### `src/server.ts`

**API guard (`apiGuard`) and rate limiting**: Well-implemented.

**Strengths**:

- Same-origin guard checks both `sec-fetch-site` and `origin` headers
- Distinguishes between `download-file` (120/min) and other endpoints (60/min)
- Returns HTTP 429 with `retry-after` header when rate limit exceeded
- `clientKey()` correctly prioritizes `cf-connecting-ip` (Cloudflare) over `x-forwarded-for`

**Issues**:

1. **No differentiation of error messages**: When rate limit is hit, the response is always `{ error: "too many requests", state: "error" }` with `retry-after`. Consider adding more context, e.g., which specific limit was exceeded.

2. **`GUARDED_API` regex**: Covers `/api/streamrip|vidvault|vidrift|4khdhub|khdhub|hdhub4u|animeflix|download-file`. Missing `/api/download-file` is intentional (handled separately via the `download-file` alternative in the regex). No issues found.

**Recommendations**:

- Add the specific endpoint name to the 429 response body, e.g., `{ error: "too many requests", state: "error", endpoint: "resolver" }` — helps client-side display appropriate messages.

---

## 3. Summary of Findings

| Category | Status | Priority |
|---|---|---|
| **Error differentiation in pin.functions.ts** | ❌ All failures → generic "service unavailable" | High — blocks debugging and UX |
| **PIN regex range** | ⚠️ May reject valid PINs if DB range differs | Medium |
| **Dynamic imports in simkl.functions.ts** | ❌ Repeated per-handler, no shared fallback | Medium — performance + reliability |
| **Error monitoring in authContext.tsx** | ⚠️ Only console.error, no structured logging | Low — policy is correct but opaque |
| **Rate limit error detail in server.ts** | ⚠️ Generic "too many requests" without endpoint context | Low |
| **Simkl timeout handling** | ❌ No timeouts on any handler | Medium — hangs possible |
| **429 retryAfter in simkl.functions.ts** | ✅ Only `submitSimklScrubble` handles it | N/A — already good |

---

## 4. Concrete Recommendations (3-5 Top Priorities)

### 1. Differentiate PIN function error codes (`pin.functions.ts`)

Replace the generic "service unavailable" with specific codes so clients can show appropriate messages:

```typescript
// In verifyProfilePin handler:
if (error) {
  console.error("[profile-pin] Verification RPC failed", error);
  if (error.code === "PGRST301") // or check error message patterns
    throw Object.assign(new Error("The profile PIN is incorrect."), { code: "pf/pin-current-invalid" });
  throw Object.assign(new Error("Profile PIN service is unavailable."), { code: "pf/pin-service-unavailable" });
}

// In setProfilePinFn, differentiate each failure point:
if (profileError || !profile) {
  throw Object.assign(new Error("Profile PIN service is unavailable."), { code: "pf/pin-profile-not-found" });
}
if (!data.currentPin)
  throw Object.assign(new Error("Enter the current PIN to continue."), { code: "pf/pin-current-required" });
const { data: matches, error: verifyError } = await supabaseAdmin.rpc("verify_profile_pin", ...);
if (verifyError) {
  // Check if it's a "wrong PIN" vs "service down" error
  throw Object.assign(new Error("The current PIN is incorrect."), { code: "pf/pin-current-invalid" });
}
```

### 2. Consolidate simkl.server dynamic imports (`simkl.functions.ts`)

Move the dynamic import to module level with a cached promise + fallback:

```typescript
// At top of file, after imports:
let _simkl: Promise<{ simklStatus, startPin, pollPin, cancelPin, disconnectSimkl, updatePreferences, syncSimkl, scrobbleSimkl, SimklHttpError }> | null = null;

async function getSimkl() {
  if (!_simkl) _simkl = import("./simkl.server").catch(() => Promise.resolve(null));
  return _simkl;
}

// Then in each handler, replace:
const { simklStatus } = await import("./simkl.server");
```
with:
```typescript
const simkl = await getSimkl();
if (!simkl) throw new Error("Simkl integration unavailable");
return simkl.simklStatus(supabaseAdmin, context.userId);
```

### 3. Add timeout to Simkl scrobble calls (`simkl.functions.ts`)

Wrap the `scrobbleSimkl` call in a timeout:

```typescript
const SIMKL_TIMEOUT = 10_000; // 10 seconds

try {
  const result = await Promise.race([
    scrobbleSimkl(supabaseAdmin, context.userId, scrobble),
    new Promise((_resolve, reject) =>
      setTimeout(() => reject(new Error("Simkl request timed out")), SIMKL_TIMEOUT),
    ),
  ]);
  return result;
} catch (error) {
  if (error instanceof SimklHttpError && error.status === 429) {
    return { sent: false, retryAfter: error.retryAfter ?? 20 };
  }
  throw error; // or re-throw as custom error
}
```

### 4. Add monitoring for `checkUsernameAvailability` failures (`authContext.tsx`)

Add a telemetry event without blocking signup:

```typescript
const { available } = await checkUsernameAvailability({ data: { username: uname } });
if (error) {
  // Log to monitoring, but don't block
  console.error("[username_available] transient failure", error.message);
  // Option: send to analytics endpoint
}
if (available === null) return true; // don't block signup
return available === true;
```

### 5. Add endpoint context to rate-limit 429 responses (`server.ts`)

Include which endpoint limit was hit:

```typescript
if (!verdict.ok) {
  return jsonBlock(429, { 
    error: "too many requests", 
    state: "error", 
    endpoint: match[1] // "verify_profile_pin", "set_profile_pin", etc.
  }, verdict.retryAfter);
}
```

---

## 5. Conclusion

The RPC audit reveals a codebase that functional but lacks defensive patterns around server-side function calls. The most critical gap is the **absence of differentiated error codes** in `pin.functions.ts` — every RPC failure collapses to a generic message, making it impossible for clients or operators to distinguish between configuration issues, transient failures, and actual business logic errors.

The secondary but still important issues are the **repeated dynamic imports** in `simkl.functions.ts` (performance + reliability) and the **missing timeouts** on Simkl calls.

These fixes are mostly local — no architecture changes required — and can be implemented incrementally. The rate-limiting and same-origin-guard patterns are already well-done and serve as a good foundation.

**Estimated effort**: 2-3 days for all recommended changes.