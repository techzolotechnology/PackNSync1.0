# Priority security remediation — review notes

Base: main db6896f923cb451a1a17af3a7c717ddfbbc2ee1f (PR #76). Review branch: fix/security-priority-hardening.

## Four audit regression expectations

All four previously failing checks now pass: account responses omit MFA storage fields; unrelated vehicle lookup omits registration metadata; public rental detail omits registration metadata; production-mode payment simulation cannot be enabled.

## Additional protective changes

- Shared trip, expense, itinerary, rental and vehicle privileged routes honour the same admin MFA requirement. Public optional authentication does not grant admin privileges before MFA; banned identities are not attached. The admin panel's own enrollment flow remains accessible.
- Cookie-authenticated unsafe requests must originate from a trusted website (or trusted Referer when Origin is missing); explicit bearer clients and provider webhook routing remain compatible. Refresh cookies require the origin check even when a bearer header exists. No actual payout is exercised by these tests.
- The account DTO is explicit and removes authentication storage data. The web auth cache migrates old stored profile fields; login/profile/refresh responses use no-store. Public and renter vehicle/listing responses use safe vehicle fields, preserving owner access needed for fleet management.
- Production fails closed if payment simulation is requested or admin MFA is explicitly disabled. Authenticator one-time code consumption uses a conditional database write; successful session cookies are issued only after the write succeeds.

## Verification

- 42 selected backend Vitest suites, 293 tests passed, including 7 priority privacy/configuration regressions, shared admin/MFA and cookie-origin HTTP tests, and concurrent synthetic MFA verification. The separate travel poll test was outside this remediation run.
- 10 Growth pipeline Node unit tests passed. Prisma schema validation and frontend production build passed (build configured with a dummy local API; no deployment).
- Separate disposable PostgreSQL/Prisma run using synthetic admin, owner, renter, vehicle and listing records: API privacy/authorization checks, owner compatibility, cookie write boundary, atomic TOTP and recovery-code conditions passed. A dummy withdrawal handler verified the request boundary; no real transaction occurred. Database shut down after testing.
- No package changes, migration of real data, remote push, merge or deployment. Backend dependency advisory remediation and all other audit items are separate work, not claimed complete.

Before release: review diff jointly, verify actual staging browser authenticator and legitimate payment flow on a sandbox account; verify deployed API configuration (ADMIN_MFA_REQUIRED, CASHFREE_MOCK, approved web origins) and actual service version. Production may be automatically deployed by a main merge, so keep this branch separate until explicitly approved.
