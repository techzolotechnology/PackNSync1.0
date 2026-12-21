# Phase 2 security route matrix

**Snapshot:** 21 December 2026, branch `codex/phase2-current-source-qa-20261221`  
**Scope:** PickAndSync backend API and link-preview surface. This is a controlled
test plan and evidence ledger, not a penetration-test certification. Tests use
synthetic records on a loopback API with a disposable PostgreSQL database.
Production and third-party services are out of scope.

## Route families and current evidence

The route families below are mounted in `backend/src/index.js`. “Selective” means
that one or more important routes in that family have a black-box security probe;
it does not mean every route or role combination has been tested.

The source-derived method/path inventory is in
[`phase2-api-route-inventory.md`](./phase2-api-route-inventory.md). It lists all
251 current route declarations, their mounted paths, known inherited access
boundaries, direct black-box case mappings, and source locations. A blank case
mapping means the route still needs an endpoint-specific security probe; the
inventory is not a coverage claim.

| API family | Main trust boundary | Evidence on current branch | Phase 2 status / next coverage |
|---|---|---|---|
| `/api/auth` and `/api/admin/2fa` | Public OTP entry; admin enrollment, recovery, and MFA session | A1–A9 and A20–A24: token abuse, wrong-code limiting, refresh replay, OTP account-enumeration equality, and concurrent TOTP/backup-code transition races; local synthetic customer/host OTP lifecycle test | Selective. Add OTP request abuse and malformed contact/content boundary cases; review refresh-cookie/CSRF behavior and distributed limiter behavior. |
| `/api/users` | User-owned profile, avatar, referral, business data | B4 and B51 cover cross-user profile edit/delete; B45–B47 check private-trip and contact-field visibility; B48 checks referral user-ID tampering; B49/B58 check avatar size and content rejection; B50/B52 check business-profile query/body ID tampering; B53–B57 check business review role, MFA, success, self-review, and concurrent version transition | Selective. Continue with broader business subroute and route/role coverage. |
| `/api/trips`, `/api/trips/polls` | Public discovery vs organizer/approved-member/private-trip actions | B6–B9, B18–B19, C5, D4–D6 and poll rate/capacity tests | Good focal coverage for core Trip Pakki Hai. Still enumerate organizer/member states for read, join, invite, edit, leave, announcements and WebSocket authorization. |
| `/api/trips` expenses | Trip membership and payer/expense ownership | B7–B8, B30–B32, and B35–B40 passed in the 84-case disposable-PostgreSQL run documented below. | Selective. Add cross-member create/update authorization, remaining settlement amount/currency and replay probes, and balances/ledger privacy for each trip membership state. |
| `/api/vehicles` | Vehicle owner vs other users/admin reviewer | B5 and B28–B29 cover cross-user edit/read/delete; C2–C3 cover mass assignment/verification flags | Partial. Probe host vs renter visibility, image provenance and listing/verification state transitions. |
| `/api/rentals` | Renter vs host vs admin; booking and payment state | B1–B3 and E1 cover booking pay/cancel/respond ownership and amount tampering; D14–D15 cover SQL-shaped location filters and listing IDs | Selective. Add list/detail IDOR, date/availability race, host/renter role matrix, refund/cancel and replay/idempotency probes. |
| `/api/rides` | Customer, driver/operator and linked accounts | Global unauthenticated boundary not individually probed | Gap. Enumerate all routes; test account-link ownership, OTP flows, ride state transitions, fare tampering and user-role separation. |
| `/api/verifications` | Applicant-private KYC, admin review, private evidence | A11, B10–B17 and F3 cover anonymous access, owner checks, stale MFA, withdrawal/approval race, and private RC route | Selective. Add wrong-owner document submission/read/delete, all document types and upload abuse cases; no real documents. |
| `/api/admin` and mounted admin routers | ADMIN role plus fresh MFA for sensitive actions | C4, B10–B14, B17, B33–B34, A25–A50; A50 drives anonymous and normal-user requests through every source-inventoried admin declaration, plus no-MFA requests through all non-2FA admin declarations | Route wiring is now enumerated. Continue endpoint-specific black-box role and side-effect tests, including stale MFA, authorized fresh-MFA behavior, audit-log integrity and account deletion. |
| `/api/reports` | Reporter vs other user/admin; private evidence | B20–B21 cover changed report IDs for read/reply; report evidence has owner/MFA checks in source | Selective. Add wrong-owner evidence upload/read and admin response/close/reopen state probes. |
| `/api/wallet`, `/api/payments`, subscription | Account owner, server-priced order, provider-signed webhook | E1–E5 cover amount/owner, unsigned webhook, negative top-up and overdraft | Selective. Add webhook replay, duplicate idempotency, wrong order/account, subscription cancel/renew and provider outage. No real payments. |
| `/api/notifications`, `/api/offers`, `/api/saved-places` | User-private data and actions | A16–A18 cover unauthenticated access; B22–B27 and B41–B44 cover saved-place delete/owner assignment, notification read/list/push-token ownership, assigned-offer claim, and offer-list/popup isolation | Partial. Continue with query/body owner overrides on remaining routes and stale-account tokens. |
| `/api/explore` | Public search vs caller-owned saved plans / itinerary generation | A19 covers unauthenticated saved-plan read; SQL-shaped trip search checked by D1 | Selective. Probe saved-plan ID substitution, prompt/body abuse, quota bypass, and public/private plan visibility. Protect provider calls and avoid real API charges in tests. |
| `/api/aviation`, `/api/pricing`, `/api/premium-subscriptions`, `/api/users/me/business`, `/api/admin/businesses` | Public catalog vs host/admin/private inquiry or payment actions | No broad black-box role matrix recorded | Gap. Enumerate operator/host/admin ownership, document downloads, pricing mutation, subscription callbacks and inquiry privacy. Use mocked provider callbacks. |
| `/api/waitlist`, `/api/website-growth`, `/api/blog`, `/share`, `/health` | Public input/output; admin editing where mounted | A43–A48 and D7–D13 cover blog moderation roles/MFA, pending-story privacy, user draft privacy, plain-text filtering and approved publication; D3 covers escaped share preview; F1–F2 and F4 cover headers/CORS/body limits | Selective. Add browser rendering of user story content, blog reject/unpublish transitions, URL schemes in other public inputs, waitlist abuse and website/health availability checks. |
| Static `/uploads/*` | Public media vs private RC/KYC/report documents | F3 verifies legacy RC route returns 404; server explicitly blocks `/uploads/rc`, `/verification`, `/reports` | Partial. Enumerate all upload mount paths and verify private objects cannot be fetched through encoded paths, alternate case, traversal, CDN or stale cache. |

## Attack coverage ledger

| Attack family | Current evidence | Remaining Phase 2 work |
|---|---|---|
| Admin money controls | A25–A42 cover normal-user payout/top-up route denial, stale-MFA hold/release/sweep/recheck denial, bounded hold reason, SQL-shaped recheck ID, manual-release concurrency, due-sweep filtering and repeat-call idempotency | Add authorized provider-stub behavior checks for rechecks and continue broader admin child-route matrix. |
| Admin route gate wiring | A49 checks five representative routes. A50 checks all source-inventoried `/api/admin/*` declarations for anonymous and non-admin denial, and all non-2FA declarations for admin-without-MFA denial | The route harness uses controllable middleware doubles. It checks mount/order wiring across the inventory, not production JWT/MFA cryptography, endpoint-specific side effects, or authorized admin success. |
| Community blog moderation and publication | A43–A48 and D7–D13 check queue permissions, stale MFA, pending-story privacy, SQL-shaped story IDs, author-only drafts, script/mass-assignment rejection, fail-closed screening, authorized publication and public-list field minimization | Add browser rendering coverage for rich-text-looking content and review rejection/unpublish transitions. |
| SQL injection / ORM operator injection | D1, D2, D4, D5, D14–D15; A51 confirms a SQL-shaped admin user-search value stays a Prisma string filter and caps pagination; parameterized-query and safe-response assertions cover trip/rental search, trip-poll and rental listing IDs | Add disposable-database SQL-shaped/type-confusion probes to high-risk admin filters, report IDs and saved-plan inputs; never use destructive payloads. |
| URL/path/query modification | B8–B9, B15–B16, B20–B29; UUID validation and selected ownership checks | Enumerate every `:id`, nested parent/child ID, `userId`/owner query and sort/filter parameter; verify both response secrecy and DB state. |
| Role escalation / BOLA | B1–B8, B10–B19, C2–C5, E2 | Complete role matrix for customer, host, trip organizer/member, admin without MFA, stale-MFA admin and fresh-MFA admin. |
| Stored/reflected XSS and unsafe URL schemes | D3; source-level input sanitization | Exercise blog/editor, trip descriptions, vehicle descriptions, reports, profile fields and links in the browser against localhost. |
| Upload abuse / private file access | F3 and verification/report route checks | MIME-signature mismatch, extension mismatch, oversized files, traversal, ownership change, cache-control and deletion lifecycle. Synthetic non-sensitive files only. |
| CSRF/CORS, headers and body/rate limits | F1–F5 and app-level CSRF origin middleware | Test credentialed browser requests and allowed-origin matrix in local browser; verify distributed rate-limit assumptions separately. |
| Business logic / replay / race | OTP/refresh race, KYC review race, payment amount and webhook probes, poll capacity | Add expense settlement races, booking availability, offer claim, subscription callbacks and retries with provider stubs. |
| Dependency/configuration and mobile source | `npm audit --omit=dev` reported zero known production advisories at the recorded run. The pinned MobSF source action completed customer and host scans with zero scanner errors; findings and triage are recorded in [`phase2-zap-local-preview-20261221.md`](./phase2-zap-local-preview-20261221.md). | Re-run dependency audit at release time; secret scanning, container/deployment review, APK static analysis and payment WebView runtime checks remain separate. |

## Phase 2 completion gates

1. Every route declaration is inventoried with method, auth requirement, role,
   object owner, sensitive fields and side effects. Child admin routers count as
   separate route families.
2. All high-risk rows above have a passing local black-box test that checks both
   HTTP behavior and database state where a write is attempted.
3. Run ZAP passive/baseline only against an owned staging URL. Run MobSF on
   current QA APKs as a local static analysis. Confirm staging ownership before
   ZAP; do not scan production or third-party providers.
4. High/critical findings are fixed and retested; medium/low findings are either
   fixed or documented with a specific owner and rationale.
5. Phase 1 gates remain separately required: clean synthetic KYC lifecycle,
   current-source AVD smoke, app-link fallback, and verified deployment/release
   evidence. Security test passes do not close those gates.
6. No real-group pilot or real KYC/payment data is introduced by this test plan.

## Reproduction evidence already recorded

- Current continuation (21 December 2026): added B30, a non-payer/non-organizer approved trip member expense-delete attempt; B31, a settlement ID paired with a different authorized trip URL; B32, expense payer/owner mass-assignment attempts; and B33–B34, admin report mutation/MFA boundaries. The complete black-box runner passed **78/78** against a fresh local PostgreSQL 18.7 cluster after all **39** Prisma migrations. A later cleanup audit found one orphan synthetic KYC approval audit entry left by an earlier fixture; that exact test row was removed, then counts across all **63** Prisma models showed only the baseline `AppSetting` row remained. The same runner passed **78/78** again after a newly authored local customer/host OTP integration test exposed that two refresh JWTs minted within one second could be identical. Refresh JWTs now include a random `jti`; the refresh controller regression and synthetic OTP lifecycle check both assert rotation. The synthetic integration passed customer and host OTP request/one-time verification, refresh, client-token separation and logout. Root Vitest passed **79 files / 493 tests**, backend Vitest passed **70 files / 447 tests**, the ZAP-target safety unit suite passed **10/10**, production dependency audit found **0** vulnerabilities, syntax checks and `git diff --check` passed. The current AVD reports `go.pickandsync.com` as verified for `com.packandsync.app`; an Android VIEW intent for a synthetic trip URL launched `com.packandsync.app/.MainActivity`. The existing host QA APK also reinstalled and launched with no sampled fatal React Native exception. These checks do not prove trip-link parameter handling or website fallback when the app is absent. This remains selective API coverage, not completion of Phase 2 or a penetration-test certification.

- Settlement follow-up (21 December 2026): added B35–B40 for non-member settlement submission, sender-only submission, sender/recipient confirmation boundary, duplicate UPI reference rejection, and a concurrent sender submit/cancel race. The full local PostgreSQL security run passed **84/84**. The first attempted fixture reuse hit the schema’s intended unique-per-trip/member-pair constraint; the disposable tests were corrected to use a separate synthetic recipient, then passed. These are workflow-specific probes, not an exhaustive settlement or payment-provider audit.

- OTP enumeration follow-up (21 December 2026): A20–A21 found and fixed differing public responses for unknown/existing login emails, duplicate registrations, resend cooldowns, invalid OTPs, and banned accounts. OTP request now returns one generic response without sending or creating a user for unknown login addresses; duplicate registration does not disclose account existence; OTP verification failures share the same status/message. The disposable PostgreSQL runner passed **86/86**, including settlement cases B35–B40. Phase 1/2 remain open; this is not a full auth or route audit.

- Admin MFA race follow-up (21 December 2026): repeated A22 across five isolated synthetic admin accounts exposed that one current TOTP could mint two MFA sessions concurrently. Added conditional database updates that consume the stored TOTP step, or the exact backup-code array, atomically before returning an MFA session; enable/disable/backup-code rotation now also use compare-and-swap state checks. A22–A24 then passed, covering parallel verification, parallel backup-code regeneration, and a disable-vs-backup-rotation race. The full disposable-PostgreSQL suite passed **89/89**. Cleanup removed test-owned admin audit entries; the final 63-model count contained only baseline `AppSetting=1`. This does not certify all MFA recovery/deployment paths.

- Admin money controls follow-up (21 December 2026): A25–A42 cover normal-user payout/top-up route denial, stale-MFA release/hold/sweep/recheck denial, bounded hold reason, malformed note type, SQL-shaped recheck ID, concurrent manual release, due-sweep eligibility and repeat-call idempotency. Provider calls were not made by denied-action probes. Authorized provider-stub behavior and broader admin role coverage still need tests; Phase 2 is not complete.
- Community blog moderation follow-up (21 December 2026): A43–A48 and D7–D13 check queue role/MFA access, pending-story privacy, SQL-shaped story IDs, author-only submissions, script/mass-assignment rejection, fail-closed screening, fresh-MFA publication, and public-list field minimization using synthetic stories. Browser rendering and rejection/unpublish transitions remain uncovered.
- Offer/notification privacy follow-up (21 December 2026): B41–B44 cover assigned offer list/popup, notification-list isolation, and mark-all ownership with synthetic canaries. The loopback suite passed 124/124 and the database cleanup audit found only baseline `AppSetting=1` across 63 models. Other notification action and stale-token coverage remains.
- User-profile privacy follow-up (21 December 2026): B45–B46 verify private-trip history and email redaction for a different signed-in profile viewer, with owner-visible positive controls. The full suite passed 126/126 and cleanup left only baseline `AppSetting=1`; broader profile field cases remain.

- The current branch passed 73/73 assertions on 21 December 2026 in
  `security-tests/run-security-tests.mjs` against a loopback API and a fresh
  PostgreSQL 18.7 database with 39 migrations. That run included SQL injection,
  URL/ID tampering, selected IDOR including vehicle, saved-place, notification,
  push-token and offer ownership, role/MFA checks, payment integrity, private
  upload, CORS, headers, oversized-body and rate-limit cases.
- The disposable database was checked after cleanup: zero synthetic users,
  polls, poll votes and verification rows. The API and PostgreSQL process were
  stopped. No production or staging attack traffic was sent.
- GitHub Actions run
  [50802515076](https://github.com/techzolotechnology/PackNSync1.0/actions/runs/50802515076)
  passed on commit `9af8077` and produced customer/host QA APK artifacts.
- Current-source AVD launch/input smoke passed on 21 December 2026 for both
  apps. Local x86_64 release-variant QA APKs (debug-signed; not Play candidates)
  installed successfully. The customer home/offer dialog and host sign-in
  screens rendered; email inputs opened the keyboard, and the host field stayed
  fully visible after a keyboard inset/scroll fix. No fatal app exception was
  found in the captured logcat window. The emulator was offline throughout the
  UI check, so it made no production API requests.
- The OTP request/verification and KYC journeys were not exercised end to end,
  and Android App Links were not verified in this run. These Phase 1 gates
  remain open; the AVD evidence covers startup, layout and text-input behavior
  only. EAS cloud builds could not start because the account's monthly Android
  build quota is exhausted; the local APKs are only for emulator QA.
- This evidence is selective: it does not satisfy the complete route matrix or
  an external penetration-test certification. No owned staging origin is
  currently recorded for ZAP/MobSF.
- The test API gained an `API_HOST` setting so a local run can bind to
  `127.0.0.1`; the default remains `0.0.0.0` for hosted deployments. The tested
  process was bound to loopback and stopped after the run.
