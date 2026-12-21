# Security tests

Automated security test suite for the PickAndSync API. It fires real attacks
(auth bypass, IDOR, privilege escalation, mass assignment, injection, stored
XSS, guest Trip Pakki Hai vote privacy, payment tampering, forged webhooks,
rate limiting, CORS, headers) at a
**running** server and reports, per case, whether the server behaved securely.

- **Catalogue of cases:** [`SECURITY_TEST_CASES.md`](./SECURITY_TEST_CASES.md)
- **Runner:** [`run-security-tests.mjs`](./run-security-tests.mjs)

## ⚠️ Safety

Run **only** against a local or staging server backed by a **throwaway
database**. The suite creates users and fixtures (and deletes them afterwards),
sends injection payloads, and floods the auth endpoint to trip rate limiting.
It refuses to run if `SEC_BASE` points at a `pickandsync.com` host, but you are
responsible for not aiming it at real data.

## Prerequisites

- The API running locally against a disposable **standard PostgreSQL** database
  with migrations applied. The server and runner must use the same database.
  The current integration run used PostgreSQL 18.7; lightweight embedded
  substitutes are not treated as equivalent for database-backed assertions.
- `@prisma/client` generated and `jsonwebtoken` installed — both are already
  backend dependencies, so run the suite from `backend/` (or anywhere its
  `node_modules` resolves).

## Run

```bash
# from backend/ (so @prisma/client and jsonwebtoken resolve)
SEC_BASE="http://localhost:5077" \
DATABASE_URL="postgres://user:pass@localhost:5432/pickandsync_test" \
JWT_SECRET="<the same JWT_SECRET the server uses>" \
JWT_REFRESH_SECRET="<the same JWT_REFRESH_SECRET the server uses>" \
node ../security-tests/run-security-tests.mjs
```

Both JWT secrets must match the server so the suite can mint valid access and
refresh tokens for its synthetic accounts. The refresh-token race case tests
that two concurrent uses of one token produce only one successful rotation.
`DATABASE_URL` must point at the **same** database the server uses, so seeded
fixtures are visible to it.

Case E3 sends a Cashfree-shaped webhook with no signature and asserts HTTP 401
plus an unchanged wallet. It verifies the signature gate only; it does not
exercise a validly signed webhook or prove provider-side order rechecking.

The runner contains **138 black-box API assertions**. The latest run passed 138/138 against a local throwaway PostgreSQL 18.7 database with all 39 project migrations applied. It includes anonymous-read probes, OTP account-enumeration checks, TOTP replay and backup-code/disable races, refresh-token replay, private KYC queue/read/approval/withdrawal access control, admin report, payout and blog-moderation route checks, stale-MFA denial, exactly-once concurrent payout and release-due sweeps, payout hold role/state and note-type checks, stuck-top-up enumeration and provider-recheck role gates, SQL-shaped admin URL rejection, pending-blog privacy, author-only submission history, script/mass-assignment rejection and fail-closed moderation, verification-status URL tampering, private trip-chat/report/saved-place/vehicle IDOR, private-trip profile-history and email/phone/emergency-contact visibility, referral and business-profile user-ID tampering, oversized and spoofed-content avatar rejection, cross-user account-deletion protection, business-profile owner mass-assignment and review role/MFA/self-review/concurrency checks, trip expense payer and delete ownership, settlement sender/recipient permission and state transitions, duplicate UPI-reference rejection and a concurrent submit/cancel race, vehicle and saved-place owner checks, notification list/read-state/mark-all URL tampering, push-token register/unregister ownership, assigned-offer claim and offer-list/popup isolation, malformed trip-write inputs, expense mass-assignment rejection, and five admin-approval versus owner-withdrawal races. Every KYC race settled as one success and one conflict; payout release races and repeated sweeps each produced one wallet credit and ledger row. After runner cleanup, all 63 Prisma models were checked; only the baseline `AppSetting` row remained. The evidence and known limitations are tracked in [`SECURITY_TEST_CASES.md`](./SECURITY_TEST_CASES.md).
It does not cover every role/route, browser or native-app behavior,
infrastructure configuration, or replace an independent penetration test.
Never point it at production.

The 21 Dec 2026 dependency review found 15 moderate advisories in development
dependencies, all in the Electron packaging toolchain; `npm audit --omit=dev`
reported zero production-dependency advisories. No high or critical advisories
were reported. The broad tracked-file credential-pattern check did not find a
tracked live `.env` or service-account file; one generic-pattern match in an
external agent index was not evidence of a credential. These are point-in-time
checks, not continuous monitoring.

### Options

| Env var | Default | Purpose |
|---|---|---|
| `SEC_BASE` | `http://localhost:5077` | Base URL of the running API. |
| `DATABASE_URL` | — | Test database (same one the server uses). |
| `JWT_SECRET` | — | The server's JWT secret (to sign test tokens). |
| `JWT_REFRESH_SECRET` | — | The server's refresh-token secret (required for rotation/replay checks). |
| `SEC_KEEP` | unset | Set to `1` to keep seeded rows for debugging. |

## Output & exit code

Each case prints `[PASS]` (secure) or `[FAIL]` (vulnerable) with a short
detail, then a summary and a count of failures by severity. The process exits
**1** if any case fails, else **0** — every security assertion gates CI.

## Adding a case

Add a `check({ id, name, category, severity, pass, detail })` call inside
`run()` in the runner, where `pass` is `true` when the server did the secure
thing, and document it in `SECURITY_TEST_CASES.md`.
