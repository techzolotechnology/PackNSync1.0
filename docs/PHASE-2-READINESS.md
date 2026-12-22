# Phase 2 — Trip Pakki Hai proof and security readiness

## Gate status

Phase 2 is **not cleared to start implementation** under the active six-phase goal because Phase 1 still has unresolved KYC, deployment, and cross-platform share-link work. This file records Phase 2 preparation and a safe local security baseline; it does not certify production security.

## Product hypothesis

Trip Pakki Hai should prove one outcome: a group can agree on a date and per-person budget before booking. Keep the first experience focused on creating a poll, sharing one invite, voting, and seeing the leading date and cost. Do not expand into another full itinerary or rental flow until a group completes that loop repeatedly.

## Current code observations

- The web tool is available without login; it supports a shared-cost calculation, date votes, a per-person budget ceiling, reminders, and a cancellation-cost preview.
- Android currently opens the website route for Trip Pakki Hai. Native parity and app-aware share-link behavior remain Phase 1 work.
- Poll invitations use a UUID plus a 256-bit browser secret. The API hashes the secret with the poll ID and uses Prisma parameterized operations; malformed poll IDs are rejected before database access.
- The page tells voters that confirmed nicknames are visible to anyone with the invite link. Keep this disclosure visible and avoid adding names, budgets, invite fragments, or secrets to analytics.
- Existing tests cover cost/date validation, vote privacy for small groups, summary math, and reminder de-duplication. The new focused regression test covers SQL-looking input as ordinary data and a tampered poll URL.

## Security test matrix (authorized local/test environment only)

| Area | Safe test | Expected result | Evidence |
| --- | --- | --- | --- |
| SQL injection | Submit SQL-looking text as a poll title | Stored as a normal string through Prisma; no raw SQL execution | `backend/src/routes/tripPoll.test.js` |
| URL/ID tampering | Change poll ID to malformed or injection-shaped text | `400` before any poll lookup | `backend/src/routes/tripPoll.test.js` |
| Invite authorization | Reuse a valid secret with a different poll ID | No matching vote or poll data returned | Existing key derivation binds secret to poll ID; add DB-backed test before release |
| Cross-user access | Change trip, expense, booking, or KYC IDs to another user's ID | `403/404`; no data mutation or disclosure | Requires isolated QA database and account fixtures |
| XSS | Submit HTML/script/event-handler text in poll, blog, and profile fields | Rejected or rendered as text; no script execution | Existing React escaping plus targeted browser test required |
| Rate limits | Burst poll creation and OTP/auth endpoints | Bounded requests and safe retry response | Verify configured limits against local test service |
| KYC file handling | Invalid MIME, oversized image, malformed image, other user's asset ID | Reject upload; remove temp files; only MFA admin can obtain short-lived private view | Blocked until Phase 1 KYC is complete |
| API errors | Remove/alter auth and invite tokens | `401/403/404` with no stack, secret, or PII leakage | Run against isolated test API, never production data |

## Execution boundaries

- Run SQL injection, URL manipulation, and OWASP ZAP only against a local or explicitly authorized staging deployment with synthetic records. Do not fuzz production or real user data.
- No ZAP or Docker executable was found in the current shell during this preparation pass. A ZAP scan is therefore pending; the focused automated regression test is not a substitute for DAST.
- Before Phase 2 implementation starts, finish Phase 1 KYC privacy/storage/admin review, test app/web share links, and verify migrations and deployment in the authorized environment.
- Phase 2 completion evidence must include a browser/AVD walkthrough, API and database tests, security regression results, and a small-group pilot. Synthetic QA does not count as real-user traction.
