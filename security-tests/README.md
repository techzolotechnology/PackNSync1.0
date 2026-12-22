# Security tests

Automated security test suite for the PickAndSync API. It fires real attacks
(auth bypass, IDOR, privilege escalation, mass assignment, injection, stored
XSS, guest Trip Pakki Hai vote privacy, payment tampering, forged webhooks,
rate limiting, CORS, headers) at a
**running** server and reports, per case, whether the server behaved securely.

- **Catalogue of cases:** [`SECURITY_TEST_CASES.md`](./SECURITY_TEST_CASES.md)
- **Runner:** [`run-security-tests.mjs`](./run-security-tests.mjs)

Latest local disposable-PostgreSQL run: **170/170** security cases passed. B81 covers itinerary ownership and cross-trip tampering; B82 covers place-board ownership, forged vote identity, HTML comment rejection, outsider denial and cross-trip deletion; B83 covers trip invite/join/leave/delete ownership; B84 checks detailed admin user-record MFA/PII gates; B85 covers forged Uber OAuth state, reflected provider-error encoding and CSP headers. The source inventory maps **140/251** declared routes; **111 remain unmapped**. This is partial evidence, not a security certification.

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

The latest black-box results, route coverage count, cleanup evidence, and limitations are recorded at the top of [`SECURITY_TEST_CASES.md`](./SECURITY_TEST_CASES.md) and in [`../docs/phase2-security-and-pilot-preparation.md`](../docs/phase2-security-and-pilot-preparation.md).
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
