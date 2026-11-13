# Fix password feedback and cross-device removals

## Changes

- Recognize the backend's leaked-password rejection and show a clear breach-specific message inline beneath the password field.
- Preserve explicit `completed: false` cloud updates and apply them when they are newer than local completion state.
- Make successful cloud snapshots authoritative for removals while protecting writes that are still pending locally, so removed Continue Watching items and cleared progress do not reappear on another device.
- Verify focused tests/type safety and the latest preview build, then resolve both monitoring findings.

## Technical details

- Track local completion timestamps rather than storing only boolean ticks, while remaining compatible with existing boolean cache entries.
- Track in-flight list/progress mutations so hydration does not overwrite optimistic local state before its cloud request finishes.
