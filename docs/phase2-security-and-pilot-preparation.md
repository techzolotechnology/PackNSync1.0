# Phase 2 — Trip Pakki Hai validation and security test plan

## Gate and objective

Phase 2 begins only after Phase 1 is complete. See the latest dated evidence below and [the six-phase goal](./standalone-business-six-phase-goal.md) for remaining Phase 1 gates. This file prepares Phase 2 and does not claim it has started or passed.

Validate that Trip Pakki Hai helps real groups choose a trip, agree on key details, and move into a shared plan. At the same time, test the website, API, and customer app for authorization and input-handling flaws in environments PickAndSync owns.

## Authorized scope

- **Allowed:** local development, disposable PostgreSQL, local Android emulator, and a staging environment explicitly confirmed as PickAndSync-owned and isolated from production data.
- **Not in scope:** production attack traffic; other companies' services; real KYC documents, customer accounts, OTPs, payment methods, or money movement; denial-of-service or high-volume scans.
- Use synthetic accounts and trip data. Create a unique run ID, record requests and expected responses, then remove test fixtures and verify cleanup.
- Do not use destructive payloads. SQL-injection checks must verify parameterization with harmless quote/boolean-like strings and database read-back; never attempt data extraction or modification outside synthetic fixtures.

## Security matrix

| Area | Safe test cases | Pass evidence |
| --- | --- | --- |
| SQL injection | Search/query/body fields and route IDs containing quotes, comment markers, boolean-like text, and encoded variants | Validation/ordinary empty result or safe 4xx; no broadened results, stack trace, or database mutation |
| URL and ID modification | Change trip, poll, expense, member, booking, and document IDs; duplicate IDs in path/query/body; encoded separators and traversal strings | Request is rejected or returns only caller-authorized data; no cross-record changes |
| IDOR and role access | Guest, signed-in member, non-member, trip owner, host, and admin attempt reads/writes outside their role | Expected 401/403/404; state and private fields remain unchanged |
| Authentication/session | Missing, expired, malformed, replayed, and rotated access/refresh tokens; logout replay; cookie origin checks | No protected access; one-time rotation and logout behavior remain correct |
| Input and upload validation | Oversized/deep JSON, unexpected fields, invalid enums, MIME spoofing, malformed images, oversized files, HTML/script bytes | Bounded 4xx response; no stored object, row, or reflected executable content |
| Business logic | Join/leave races, duplicate submissions, poll vote changes, expense amounts/currency, split rounding, invite reuse, state-transition races | Invariants hold; duplicate or losing race gets deterministic conflict; no negative or double-applied balance |
| Output and privacy | Error bodies, logs, list/detail serializers, share previews, admin views | No secrets, tokens, document storage URLs, full identity numbers, or stack traces |
| Abuse controls | Repeated OTP, search, AI, upload and invite actions at low test volume | Documented rate limit and safe error; no provider cost escalation or account lockout side effect |

For every issue, capture a sanitized request summary, response status, before/after synthetic state, severity, and regression-test reference. Never store raw credentials or sensitive documents in the report.

## Product pilot

1. Recruit 5–10 consented groups with a clear trip-planning need. Use the same onboarding and support path intended for new users.
2. Observe whether a group creates a trip decision, gets at least two members to participate, reaches a choice, and turns that choice into a plan.
3. Track only event counts and timestamps needed for the funnel. Current Trip Pakki Hai events are `created` (decision started), `whatsapp`/`copy` (share action attempted, not confirmed delivery), `invite_open`, `voted`/`confirmed`, `decision_reached` (target number of Yes votes reached), and `split` (splitter opened, not a saved trip plan). Do not treat these as unique groups or delivered invites; collect consented pilot outcomes separately, without names, emails, message text, or personal budgets in analytics.
4. Ask participants what was confusing, what they did outside PickAndSync, and whether they would use the flow for their next group trip.
5. Review results weekly. Fix severe blockers before recruiting more groups; do not claim product-market fit from a small pilot.

### Proposed directional go/no-go thresholds

- Use 10 groups if available; with fewer than 10, treat all results as usability evidence only.
- **Activation:** at least 6 of 10 groups receive two or more votes within 48 hours of poll creation.
- **Decision utility:** at least 4 of 10 groups reach their stated target and open the expense splitter before their poll closes.
- **Repeat intent:** at least 5 of 10 organizers say they would use the flow for their next group trip; separately record actual repeat use during a 30-day follow-up.
- **Safety:** zero severe privacy leaks, unauthorized access, or incorrect cost calculations. Any severe incident pauses recruitment and triggers remediation.
- These are pilot thresholds, not market benchmarks. Keep the group-level outcome sheet consented and pseudonymous; do not send poll IDs, names, emails, vote text, or budgets to analytics. If a threshold misses, interview participants and iterate before widening distribution.

## Completion criteria

- Phase 1 release and AVD gates pass first, including customer and host startup, relevant public flows, share-link behavior, and required privacy/legal/storage gates.
- The entire security matrix is executed against local or approved staging targets, and every high/critical finding is fixed and retested. Medium/low findings have an owner and due date.
- Product pilot results are recorded with cohort size, funnel counts, qualitative themes, and limitations; no fabricated or synthetic participant results.
- Relevant automated suites pass, `git diff --check` passes, and test data cleanup is verified.
- The user reviews affected screens before any new Android build intended for release; Play submission requires separate explicit approval.

## Current preparation evidence

- Existing integration-branch regression evidence: 48/48 scoped black-box assertions passed twice on disposable PostgreSQL after all 39 migrations; root Vitest previously passed 428/428. These checks cover selected auth, KYC, URL/ID tampering, SQL-shaped input, privacy, rates, payment webhook tampering, and concurrency cases. They are not the complete matrix above.
- Current-source customer and host debug QA APKs have since launched on the available generic x86_64 AVD; see the dated refresh below. This clears only the basic-startup smoke blocker, not the remaining Phase 1 gates.
- No Phase 2 participant pilot or production security probe has been run.

## Current-source AVD and disposable-database refresh — 21 December 2026

- On revision `1620baf475c7a6bf484a9650da990c046d1e9d1b`, with the user's explicit QA-build approval, customer and host debug APKs were built and installed on AVD `emulator-5554`. A generated Android build file used a local CMake staging-directory workaround; no tracked app build configuration was changed. These are debug QA artifacts, not production builds, and nothing was submitted to Play Console.
- The available AVD identifies as `sdk_gphone64_x86_64`; it is not verified as a Pixel 7 image. Customer home rendered and its launch offer dialog could be dismissed. Host launch offer and sign-in screen rendered. No OTP, account, upload, payment or authenticated flow was exercised. The screenshots are local QA evidence under `qa-screenshots/` and are not release artifacts.
- Root workspace Vitest passed **76 files / 466 tests**; customer app tests passed **8/8**; host app tests passed **21/21**. The local black-box security runner passed **48/48 assertions in each of two runs** against a loopback-only API and disposable PostgreSQL 18.7 database after all 39 Prisma migrations. Coverage included selected auth/session, KYC authorization and URL tampering, SQL-shaped inputs, nested ID changes, guest poll privacy, rate limits, payment/webhook tampering and concurrent KYC decision races. Database checks after both runs found zero users, `TripPoll` rows or `TripPollVote` rows; temporary local credentials were deleted and the database server was stopped.
- A fresh `npm audit --omit=dev` on this checkout reported **0 known production dependency vulnerabilities**. Development/build dependency findings and runtime configuration are outside that command's scope.
- Security-test quality correction: tightened assertion E1 so an arbitrary server error no longer counts as a safe payment rejection. The test now requires the expected HTTP 409 and proves the confirmed booking, wallet balance, spend-transaction count, and payment-row count stay unchanged after a tiny `expectedAmount` attempt. The updated full **48/48** API suite passed twice on a newly migrated disposable PostgreSQL database; afterward, users, polls, votes and payments were all zero, and the database was dropped.
- Tightened selected IDOR checks: unauthorized payment now verifies the victim booking and wallet/ledger are unchanged; cancellation and renter self-confirmation use pending synthetic bookings and verify they remain pending; profile, vehicle and trip edits verify the target record's name, make and title remain unchanged; private-expense access now uses a seeded victim expense and asserts its title and amount are absent from the outsider response. The revised **48/48** suite passed twice on a separate fresh database; cleanup confirmed zero test users, polls, votes, expenses or payments before dropping it. This closes test-fixture/assertion gaps, not the complete endpoint-role matrix.
- Strengthened the remaining wallet cases: cross-user top-up verification must leave the pending order and balance untouched; unsigned webhook rejection must leave the order pending; negative top-up and over-balance withdrawal must return 400 without changing wallet balances or inserting ledger rows. The complete updated **48/48** suite passed twice on a newly migrated disposable database. Cleanup found zero users, polls, votes, expenses, payments or wallet transactions, then the database and local server were removed/stopped.
- Local browser journey on the current web source: created a synthetic Trip Pakki Hai poll, submitted a guest Yes vote with a private maximum, and verified the persisted vote and summary after refreshing the page. Replacing the invitation fragment with a nonexistent UUID displayed a retry state without exposing another poll's details. A harmless HTML/JavaScript-shaped trip title was rejected before poll creation; the form showed a generic combined cost/date validation message, so the browser test does not prove a specific field-level explanation. No live poll or account was used.
- Phase 1/2 virtual-device note: current-source Android debug QA packages had previously been installed on `emulator-5554`, which reports as generic `sdk_gphone64_x86_64`, not a Pixel 7. The current-source phone checks in this turn were the website browser flow only; no current-source APK build/install or authenticated Android flow was repeated.
- Read-only release check: production API `/health` and `/health/ready`, the Trip Pakki Hai tool page, and `go.pickandsync.com/.well-known/assetlinks.json` each returned HTTP 200. A synthetic Android user-agent request to the live share Worker returned HTTP 302 to the expected package-targeted intent URI and website fallback. AVD package inspection still shows the QA APK signing certificate differs from the Play fingerprint and domain verification state is `1024`; no Play-signed OS handoff is claimed and no live poll or production record was created.
- AVD link diagnostic (21 December 2026): the connected Android 16 virtual device has `com.packandsync.app` 1.1.3/version code 19 installed. Its manifest declares HTTPS links for `go.pickandsync.com/a/t/`, but an intent query resolves to Android’s chooser. The installed app certificate is `FA:C6:17:45:DC:09:03:78:6F:B9:ED:E6:2A:96:2B:39:9F:73:48:F0:BB:6F:89:9B:83:32:66:75:91:03:3B:9C`; live `assetlinks.json` declares the Play fingerprint `DF:49:0A:F6:99:EB:5C:8C:64:0A:B0:FF:1F:AB:80:C8:9D:AF:EF:15:E1:63:91:B3:9C:CD:12:7B:D8:36:77:B2`. Both local Gradle release variants explicitly use `signingConfigs.debug`, so this local APK cannot satisfy the production association. A Play/EAS-signed install is required to validate OS handoff; do not infer a production defect from this emulator result.
- This is stronger current-source smoke and database-backed evidence than earlier build-failure entries, which are superseded for basic app startup and this specific security suite. It does **not** complete the Phase 1 release, legal/privacy, production storage/deletion, authenticated OTP, or Play-signed app-link gates. It also does not complete the Phase 2 route-by-role security matrix, ZAP/MobSF staging scans, participant sessions, or activation/retention measurements. No production target or customer data was tested.

## Trip announcement request-boundary hardening — 21 December 2026

- Trip announcements now require string title/content, cap title at 120 characters and content at 5,000 characters, and reject non-boolean `isPinned` values before database lookup. This prevents oversized stored/notification content and avoids JavaScript coercion such as the string `"false"` becoming `true`.
- Trip create/update now validate title, destination, description, dates, participant bounds (2–50), finite budget bounds, boolean visibility, and cover URL type/length before writes. This closes truthy-string visibility coercion and malformed-input paths; ownership checks remain separately enforced.
- Trip-chat history now rejects negative, repeated and non-numeric `limit` values and caps requests at 200 messages. Tests prove outsiders and non-approved members cannot reach the message query, while approved members can read the bounded history.
- Focused trip controller tests passed **17/17**. The complete workspace passed **76 files / 473 tests**; `npm audit --omit=dev` found **0 known production dependency vulnerabilities**; `git diff --check` and `node --check` passed for the changed controller and tests.
- Re-ran the black-box security runner against the exact current source on a loopback-only PostgreSQL 18.7 database with all **39/39** migrations applied: **53/53 passed**, including the new pending-member private-chat IDOR and malformed trip/announcement input checks. It also covers auth/session, selected IDOR and role checks, SQL-shaped search/poll input, URL tampering, payment/webhook no-side-effect checks, limits, and security headers/CORS. The runner cleaned its synthetic user fixtures; follow-up counts showed **0** synthetic users, polls, poll votes, expenses, chat canaries, fixture trips, and probe announcements. The local API and PostgreSQL processes were then stopped.
- This hardens one trip input boundary; it does not close the full route-by-role or abuse matrix, and it does not substitute for an authorized staging ZAP/MobSF scan.

## CI coverage audit — 21 December 2026

The successful isolated CI run proves the checks listed here passed on the recorded commit. It does not prove the full Phase 2 matrix.

| Area | Evidence that ran | Remaining gap |
| --- | --- | --- |
| Authentication and sessions | Black-box invalid/expired/forged tokens, banned user, wrong OTP attempts, refresh replay/concurrency and logout replay; HTTP authorization/MFA checks | OTP email delivery and authenticated native-client behavior are not proven by these API fixtures |
| URL/ID access control | Selected trip, nested expense, vehicle/booking, verification status, KYC document, approve/withdraw, stale-admin-MFA cases, and encoded separator/traversal inputs on poll IDs | Not every route and every guest/member/owner/host/admin combination; no complete encoded-separator/traversal matrix across all routes |
| SQL and input injection | SQL-shaped trip search/IDs and poll content/IDs, object input, mass-assignment, oversized body and synthetic document upload checks | Not exhaustive across every query/body field, sorting parameter, duplicate/encoded parameter, or API route |
| KYC and private evidence | Disposable PostgreSQL flow checks consent, synthetic document sides, duplicate submission, reviewer access, audit, decision cleanup, RC expiry and notifications | Cloudinary is stubbed in memory; real provider ACL, region, backups, signed URL behavior, production deletion and logs are not tested |
| Trip Pakki Hai and links | Poll privacy/rate limits, SQL-shaped data, ID tampering, invite rotation, web/app URL response and Android parser checks | No complete browser/AVD user journey, no installed Play-signed OS handoff, and no consented real-group sessions |
| Abuse and operations | Auth and poll rate limits, request-size rejection, headers/CORS and selected concurrency/settlement regressions | Search/AI/upload/invite abuse budgets, dependency runtime monitoring, staging ZAP baseline, private MobSF scan and production incident readiness remain unverified |

Phase 2 remains open until the remaining scoped checks pass and the Trip Pakki Hai acceptance thresholds are measured with consented groups. Do not use production data for attack testing.

## Scanner scope correction — 21 December 2026

- Changed the ZAP baseline workflow from an automatic live-site crawl to a manual workflow that requires an HTTPS `staging.pickandsync.com` target and rejects production or unrelated hosts before scanning. This keeps future scans inside the approved owned-staging boundary.
- The workflow change is a safety guard only; no ZAP scan was run because no owned staging hostname was provided or verified. No scan result is claimed.
- Added CI coverage for the scanner target guard. The guard test passed **10/10** cases, accepting owned HTTPS staging hosts and rejecting production, HTTP, lookalike hosts, credentials, non-default ports, query/fragment URLs, and malformed input. Both GitHub workflow YAML files parsed and `git diff --check` passed.
- MobSF remains a private local scan requirement. No Android APK was sent to a hosted scanner; this workstation does not currently have a verified private MobSF runtime. The approved QA APKs are debug-signed, so they cannot be represented as production artifacts.

## URL and identifier tampering regression — 21 December 2026

- Extended the Trip Pakki Hai route test with single-encoded slash, double-encoded slash, and encoded traversal-shaped invitation IDs. All return 400 before the database is queried.
- Added a request-body ID override case: when the JSON body contains a different `pollId`, the route still queries only the canonical ID from the invitation URL.
- Focused backend route suite passed **10/10** tests. This improves poll-route coverage only; the complete route-by-role and encoded-path matrix remains pending.

## Trip expense authorization regressions — 21 December 2026

- Added tests that deny an outsider's expense creation before any write, reject a split containing a non-member, and ignore forged payer/owner/admin fields while preserving the authenticated payer.
- Added tests that reject inherited/malformed settlement actions before database lookup and prevent a trip member from confirming a payment assigned to someone else.
- A modified settlement ID is also verified to stay scoped to its trip and never reach an update when the record belongs elsewhere.
- Focused expense route suite passed **10/10** tests. This covers selected trip expense authorization and mass-assignment cases; it does not prove every settlement action or all trip roles.

## Follow-up work — 21 December 2026

- Hardened `GET /api/trips` and `GET /api/trips/mine`: page must be 1–10,000, page size 1–50, search/destination at most 120 characters, and status/schedule must be known values. Invalid or repeated query parameters now return 400 before Prisma is called. This limits oversized reads and malformed query inputs without changing ordinary list behavior.
- Added regression checks for oversized pagination, repeated parameters, long search/destination values, invalid status/schedule, and valid bounded pagination. Focused auth/IDOR/SQL-shaped input/URL-modification/privacy/share-link suite passed **96/96** tests across 12 files. Full workspace Vitest passed **436/436** tests. `npm audit --omit=dev` found **0 vulnerabilities**. `node --check backend/src/controllers/trip.controller.js` and `git diff --check` passed.
- Static review of runtime Prisma SQL found tagged, parameter-bound queries for request data. The `$executeRawUnsafe` calls located in backend startup helpers execute SQL read from fixed, version-controlled migration files; no request-supplied SQL interpolation was observed in those call sites. This is source review, not proof against all SQL injection.
- The black-box security runner was not started in this turn: it seeds a database and needs explicit disposable database and API secrets; none are configured in this shell. Running it against an unknown `.env` database would risk touching live data. Earlier disposable-database results above remain the only black-box evidence.
- Rechecked the live share route read-only with one public trip ID from the public list endpoint: all **8/8** redirect, association, website-share, and API-share assertions passed. The trip ID was not included in output. This is not an attack scan and does not prove Play-signed OS app handoff.
- Phase 1 remains open. The current-source customer APK still fails at startup (`main` component not registered); the current host QA build also failed before app compilation in the custom isolated Expo/Gradle setup. The AVD build/install approval does not clear these failures. Phase 2 remains preparation-only until Phase 1’s release and device gates pass.
- A follow-up customer QA build was attempted after adding `react-native/setup-env` before Expo registration in `apps/mobile/index.js`. The first temporary build path failed because Metro saw both `D:` and `Q:` roots. A second isolated copy reached React Native codegen, but codegen mixed the QA dependency junction with Android module paths resolved through the main worktree and failed with `this and base files have different roots`. No new APK was produced or installed, so the bootstrap fix remains unverified. Backend regression suite was rerun on this branch: 392/392 backend tests passed; this is a backend-only count and does not replace the earlier 436/436 full-workspace result.
- No participant pilot, production attack traffic, production data test, or Play submission was performed.

## Superseding device update — 21 December 2026

- The earlier AVD startup/build failure entries above are historical and superseded. From the current source branch, both customer and host release-mode QA APKs built successfully in an isolated short-path workspace and were installed on the Pixel 7 AVD (`emulator-5554`). The APKs use x86_64 and debug signing for local QA only; they are not Play-ready artifacts.
- Customer app: native `main` registered, the launch/offers dialog appeared, home rendered after dismissing it, and Sync In opened the email sign-in screen. Focusing the email field displayed the Android keyboard (`mInputShown=true`); screenshot evidence confirms the field and keyboard are both visible. OTP request/delivery was not attempted because the emulator has no usable network.
- Host app: native `main` registered, the launch/offers dialog appeared, and the sign-in screen rendered after dismissal. The email field also opened the Android keyboard. No real authentication or network-backed flow was attempted.
- Re-ran the workspace-specific suites: customer app **8/8**, host app **21/21**, backend **392/392**; root workspace suite **436/436**. Frontend and host lint commands completed with zero errors; frontend reports 12 existing unused-import/variable warnings. Verification-controller `node --check` passed, production build passed, and `npm audit --omit=dev` found **0 vulnerabilities**.
- GitHub Actions run [50697454565](https://github.com/techzolotechnology/PackNSync1.0/actions/runs/50697454565) passed on head `ec3cdf07e5dccf6bd8af3f2fab4ed5817a661e3a`. Both jobs succeeded, including PostgreSQL-backed manual-review and trip-link tests, migrations, JWT/MFA/private-evidence checks, the API security suite, frontend build, backend tests, customer app tests, and host Android bundle/lint/tests. This is isolated CI evidence; it does not replace production-storage, legal, or Android OS-handoff checks.
- These smoke checks clear the earlier native-startup issue, but do not close Phase 1: signed-in workflows, OTP delivery, KYC storage/reviewer/deletion behavior, legal/privacy review, production deployment checks, and Android App Link OS handoff remain unverified. No production security testing, participant pilot, or Play submission was performed.
- APK copies retained for local QA: `D:\pns-shortqa-outputs\customer-app-qa.apk` and `D:\pns-shortqa-outputs\host-app-qa.apk`.

## Current preparation refresh — 21 December 2026

- App/backend code tested by GitHub Actions is commit `addc0bf797bbf82de8844113d61a27e882806f76` on the security integration branch. Run [#382](https://github.com/techzolotechnology/PackNSync1.0/actions/runs/50700571985) reports both jobs succeeded, including the disposable-PostgreSQL HTTP security suite. The run's UI summary is stale (“In progress”), but the individual jobs show success. The local test-runner fix and later evidence updates are commits `c4651af` and `5a7810b`; they passed local checks, but no Actions result for those commits was verified in this session. No production endpoint was scanned for vulnerabilities.
- Read-only production smoke check returned HTTP 200 for API health/readiness, website home, and the `go.` Android App Links association file. Re-ran the live share checker against one public trip; all **8/8** API link, Android intent, association, and website fallback assertions passed. This still does not confirm OS-level handoff to a Play-signed app.
- The workspace Vitest command initially treated `security-tests/validate-zap-target.test.mjs` (which uses Node's built-in test runner) as a Vitest suite and failed with “No test suite found.” Updated the root Vitest exclusion so each runner owns its tests. After the fix, `npm test` passed **66 files / 438 tests**, and `node --test security-tests/validate-zap-target.test.mjs` passed **10/10**.
- The security additions on this branch cover malformed/encoded Trip Pakki Hai invite IDs and body ID overrides, expense membership and payer mass-assignment, and settlement action/URL cross-trip authorization. Focused poll and expense route suites passed **10/10 each**; full backend suite passed **398/398**. The disposable-PostgreSQL CI run is the current black-box evidence; these additions do not establish complete route-by-role coverage.
- Customer and host Expo web exports both completed successfully. They are build checks, not native APKs or authenticated/device-flow evidence. No Android APK was built or submitted during this refresh.
- Phase 1 remains the active gate. The previous Pixel 7 AVD smoke evidence is recorded above, but owner review of every affected screen before a new build, authenticated OTP/device flows, qualified privacy/legal review (or disabling production KYC collection), production storage/deletion evidence, and Play-signed app-link handoff remain unresolved. Phase 2 remains preparation-only; no consented group pilot or full role-by-route security matrix has run.

## Itinerary route ID validation — 21 December 2026

- A route-surface review found that `/api/trips` itinerary, saved-media, and place-board routes use a separate Express router from `trip.routes.js`. The trip router's UUID parameter guard therefore did not cover these handlers; malformed trip/item/idea IDs could reach route logic and Prisma validation.
- Added the existing shared UUID guard to the itinerary router for `id`, `itemId`, and `ideaId`. Three route tests verify SQL-shaped/malformed trip IDs, malformed itinerary-item IDs, and malformed place-idea vote IDs are rejected before database/controller calls.
- Focused test passed **3/3**; backend suite passed **60 files / 401 tests**; workspace suite passed **67 files / 441 tests**; `git diff --check` passed. This closes these malformed-ID paths only; valid-UUID cross-account IDOR coverage across every itinerary/place-board route remains required.

## Itinerary privacy and cache handling — 21 December 2026

- Added `Cache-Control: private, no-store` to itinerary responses so private trip schedules are not stored by shared or browser caches.
- Added route tests proving a viewer denied access to a private trip never reaches the itinerary-item query and successful itinerary responses carry the no-store header.
- Focused itinerary route suite passed **5/5**; backend passed **60 files / 403 tests**; workspace passed **67 files / 443 tests**; `git diff --check` passed. This does not prove every API route has equivalent cache and role coverage.

## User route ID validation — 21 December 2026

- The user router also had no UUID guard for profile, trip-history, update, and delete routes. Added the existing shared guard on `:id` and route tests proving SQL-shaped IDs and malformed mutation IDs return 404 before controller access.
- Focused user-route suite passed **2/2**; backend passed **61 files / 405 tests**; workspace passed **68 files / 445 tests**; `git diff --check` passed. This blocks malformed identifiers; valid-ID authorization still depends on the controller checks and needs broader role-by-route coverage.

## Profile and trip-history authorization regression — 21 December 2026

- Added controller-level tests for valid-ID profile access: another user does not receive email, phone, or emergency-contact values, while the profile owner can see their own values.
- Added valid-ID IDOR regressions proving a non-admin cannot update or delete another account before any database write/account-deletion helper, and that another user's trip history is filtered to public trips for outsiders. Owners and admins retain the existing full approved-trip-history behavior.
- Focused user-controller and user-route suites passed **7/7**; the complete backend suite passed **62 files / 410 tests**; the workspace suite passed **69 files / 450 tests**; `git diff --check` passed.
- Static SQL review found no request-driven `$queryRawUnsafe` or `$executeRawUnsafe` invocation. The located unsafe calls run fixed SQL read from version-controlled migration files. This source review is not a full SQL-injection assessment.
- Scope remains limited: no production attack traffic, complete API route/role matrix, approved staging ZAP run, Android MobSF scan, or consented Trip Pakki Hai pilot was performed. Phase 2 is still preparation-only until Phase 1 release/device/privacy gates are closed.

## Expense route identifier validation — 21 December 2026

- A separate-router audit found that the trip expense router also lacked the shared UUID parameter guard. Added validation for trip, expense, and settlement identifiers, so malformed and SQL-shaped identifiers are rejected before authorization/database handlers run.
- Updated expense route fixtures to use UUID-shaped synthetic IDs. Added checks for malformed trip/expense/settlement IDs and a SQL-shaped trip ID, and retained cross-trip settlement/expense scoping assertions.
- Focused expense route suite passed **11/11**; the complete backend suite passed **62 files / 411 tests**; the workspace suite passed **69 files / 451 tests**; `git diff --check` passed. This hardens identifier parsing; it does not replace the broader cross-route authorization matrix.

## Verification withdrawal identifier validation — 21 December 2026

- Added the shared UUID guard to the KYC verification router's `:id` parameter. Malformed, SQL-shaped, and traversal-shaped withdrawal IDs now return 404 before owner-scoped controller/database work.
- Route tests also prove a valid UUID reaches the existing owner-scoped withdrawal handler. This only proves route parsing and handler dispatch; it does not claim a production KYC storage or deletion test.
- Focused verification and expense route suites passed **13/13**; the complete backend suite passed **63 files / 413 tests**; the workspace suite passed **70 files / 453 tests**; `git diff --check` passed.

## Rental route identifier validation — 21 December 2026

- Added shared UUID guards for rental/listing/booking IDs, driver IDs, and inspection-image IDs. Malformed or SQL-shaped URL values now stop before payment, booking, or document-image handlers.
- Added route tests that prove these invalid IDs never reach handlers and a valid booking UUID still reaches the existing cancellation authorization path. The existing controller/black-box tests remain responsible for proving owner/host/payer decisions.
- Focused rental route suite passed **2/2**; full backend suite passed **64 files / 415 tests**; workspace suite passed **71 files / 455 tests**; `git diff --check` passed.
- This adds parsing coverage for selected rentals endpoints; no live booking/payment, inspection document, staging ZAP, or all-role IDOR test was performed.

## Account-owned read/update route identifiers — 21 December 2026

- Added UUID parameter guards to saved-place deletion and notification read endpoints. Both already scope database writes to the authenticated user; the guard now rejects malformed/SQL-shaped IDs before those handlers run.
- Added route tests proving invalid IDs do not reach the write query and valid notification IDs remain scoped to the current user. Saved-place ID tampering remains covered by its user-scoped delete assertion.
- Focused saved-place/notification suites passed **7/7**; the complete backend suite passed **65 files / 418 tests**; the workspace suite passed **72 files / 458 tests**; `git diff --check` passed. These cases cover the named endpoints only; the full route-role matrix remains open.

## Explore plan and chat identifier validation — 21 December 2026

- Added UUID guards to Explore chat-session, plan, and plan-stop path parameters. Malformed and SQL-shaped values are rejected before chat or saved-plan handlers, while a well-formed plan ID reaches the authenticated owner-check handler.
- Focused Explore route suite passed **2/2**; complete backend passed **66 files / 420 tests**; workspace passed **73 files / 460 tests**; `git diff --check` passed. This confirms parsing/dispatch only; cross-user plan authorization remains a separate controller/black-box test requirement.

## Admin inspection route identifier validation — 21 December 2026

- Added UUID guards for admin inspection booking and image IDs. Admin inspection APIs remain mounted behind their existing parent authentication/MFA middleware; this change only rejects malformed path values before the review handlers.
- Route tests verify malformed IDs do not reach the image/document handlers and valid UUIDs are forwarded. They do not exercise admin authentication/MFA themselves.
- Focused inspection-route suite passed **2/2**; complete backend passed **67 files / 422 tests**; workspace passed **74 files / 462 tests**; `git diff --check` passed.

## Local security-tooling refresh — 21 December 2026

- `npm audit --omit=dev` reports **0 production dependency vulnerabilities** on this workspace revision.
- The ZAP target safety guard passed **10/10** local tests. ZAP and MobSF executables/configuration are not present in this workstation environment, and no owned staging target has been confirmed, so no scan was started.
- No local PostgreSQL server, Docker/Podman runtime, or PostgreSQL CLI is available for a fresh disposable-database black-box run in this environment. The route-level suites above are green; the workflow's PostgreSQL-backed run remains the next authoritative database evidence.
- No mobile source changed in this audit pass. No Android build was generated; the standing virtual-device preference remains in force for the next approved QA build.

## Support report IDOR regression — 21 December 2026

- Added UUID validation to customer report IDs and a valid-ID cross-account test. An outsider requesting another user's report receives the same generic 404, while malformed/SQL-shaped IDs are rejected before Prisma lookup.
- Focused report route suite passed **2/2**; the full backend suite passed **68 files / 424 tests** and the workspace suite passed **75 files / 464 tests**. The backend suite initially collided with the workspace suite's shared image-upload temp directory when both were started concurrently; the backend suite passed on a serial rerun. No real support or customer report data was used.

## Direct admin route ID validation — 21 December 2026

- Added UUID guards for `id` and `userId` parameters on direct admin routes, which remain behind the existing authenticated admin and MFA middleware. A route test sends malformed and SQL-shaped AI-chat IDs and verifies the database lookup is not reached.
- Added route-local guards and integration checks for admin operations, money, reports, content moderation, offers, business review, aviation, and inspection subrouters; parent-router parameter validation does not automatically cover child routers.
- Updated private-document/MFA route fixtures to use production-shaped UUIDs and retained checks that missing/stale/future MFA timestamps block access. Focused admin/private-document suites passed **16/16**; full backend passed **69 files / 426 tests** and workspace passed **76 files / 466 tests** on serial runs.

## Current revision AVD and security evidence — 21 December 2026

- This section supersedes any earlier statement above that valid APKs from the current security-integration revision were built or installed. EAS cloud build was blocked by the account's free-plan monthly Android build limit. A local build was attempted from generated native projects on an x86_64 AVD. Both complete customer and host builds reached React Native CMake/Ninja codegen and failed creating a nested `safeareacontext` generated directory (`ninja: error: mkdir(...): No such file or directory`). Short-path and legacy-architecture retries did not clear it. A later customer APK produced by skipping CMake installed but failed at launch because `PlatformConstants` was missing; see the Android follow-up below. No valid current-revision APK was installed, and no UI or signed-in mobile-flow result is claimed for this revision. The virtual device remains the only device target for the next build attempt.
- On this revision, `npm test` passed **76 files / 466 tests**; host app tests passed **2 files / 21 tests**. `npm audit --omit=dev` had previously reported zero production dependency vulnerabilities, and the ZAP target-safety tests passed **10/10**. GitHub Actions run [50705771662](https://github.com/techzolotechnology/PackNSync1.0/actions/runs/50705771662) completed successfully on this exact commit, including the workflow's PostgreSQL-backed checks.
- SQL-shaped and malformed route IDs are rejected in the covered route tests, and ownership checks are asserted on selected profile, report, and account-owned routes. This is not a full route-by-role penetration test. No SQL injection payload was sent to production, no URL-tampering scan was run against production, and no owned staging target has been confirmed for ZAP or MobSF. Those scans remain pending.
- Phase 1 is not closed: current-revision Android smoke QA, real OTP/authentication flows, KYC document storage/reviewer/deletion proofs, legal/privacy review, and Play-signed Android App Link handoff remain unverified. Phase 2 is preparation-only: no consented real-group pilot or retention/activation measurement has been completed. Do not advance or describe either phase as complete until the listed evidence exists.

## Android bundle and incomplete debug APK follow-up — 21 December 2026

- Expo Android JavaScript export succeeded for customer (**852 modules**) and host (**684 modules**). This proves Metro can bundle both app entry points, not that either native app launches.
- A customer debug APK was produced only after excluding `:app:buildCMakeDebug[x86_64]`. It installed on the x86_64 AVD but failed at launch with `TurboModuleRegistry.getEnforcing(...): 'PlatformConstants' could not be found`, confirming the skipped native codegen made that APK unusable. It is not a valid QA artifact and was not used to assess screens or product flows. The complete customer CMake build and the host CMake build still fail in Ninja while creating the React Native safe-area codegen directory. No host APK was installed.
- Attempts to shorten the workspace path, restrict the build to x86_64, lower CMake's `CMAKE_OBJECT_PATH_MAX`, and disable CMake were insufficient; disabling the native task produced the missing-module APK above. The generated native projects in the temporary QA worktree were modified only for these attempts; no tracked application source or production build configuration changed.

## Windows native build root-cause confirmation — 21 December 2026

- [Expo's current Windows build guidance](https://docs.expo.dev/troubleshooting/windows-long-paths/) identifies Android SDK CMake 3.22.1's bundled Ninja 1.10.2 as lacking long-path support. Installed CMake **3.31.6 / Ninja 1.12.1** into the local Android SDK and selected it only in the disposable generated projects. Full New Architecture debug builds for both apps still failed while creating the nested safe-area codegen directory.
- Read-only Windows configuration check reports `LongPathsEnabled=0`. The current shell is not elevated. Expo guidance requires enabling that machine-level registry setting and restarting Windows in addition to the newer Ninja. The admin-level change/restart is pending user action, so the virtual-device native builds remain blocked. No production or tracked app build setting was changed by this diagnosis.

## Follow-up verification — 21 December 2026

- Rechecked the current branch and AVD: the worktree was clean at `88f3475` before this documentation update; `LongPathsEnabled` remains `0`; `emulator-5554` is online and identifies as the generic `sdk_gphone64_x86_64` emulator, not a Pixel 7. A screenshot shows the previously restored customer QA app on its home screen. This artifact predates the current source revision and is not current-build QA evidence.
- Re-ran the complete workspace suite: **76 files / 466 tests passed**. Focused KYC/admin verification upload, policy, status, withdrawal, and retention suites passed **55/55**. GitHub Actions CI for the preceding documentation commit `b0d4d3ea77920d8a47e8ab3721c06949777596aa` completed successfully. `git diff --check` passed and no tracked source changed in this follow-up.
- Re-ran `npm audit --omit=dev`: **0 known production dependency vulnerabilities**. This dependency advisory check does not replace static analysis, dynamic scanning, or the authorized API security matrix.
- Staging-target discovery: no staging origin is configured in the repository, and the DNS lookup for `staging.pickandsync.com` returned no answer. This does not rule out another owned staging hostname; none was found in project configuration. ZAP/MobSF remains unrun, and production remains out of scope.
- AVD app-link baseline: entering a synthetic `https://go.pickandsync.com/a/t/<uuid>` link in Chrome caused the live Worker intent redirect to open installed `com.packandsync.app` (version 1.1.3, version code 19). The app showed its expected not-found state for the synthetic trip ID. This is the prior QA package, not the current source revision. Its installed signing fingerprint (`FA:C6:…`) differs from the production `assetlinks.json` fingerprint (`DF:49:…`); Android reports domain state code `1024`. Read-only inspection of the Play Console App signing page showed the same `DF:49:…` fingerprint in its Digital Asset Links snippet as the live file, so this mismatch is expected for the installed QA signing key, not stale website metadata. The Worker-to-package handoff is observed, but Play-signed OS domain verification and current-source trip-link handling remain unverified. No real trip ID or document was used in this link test.
- Phase 2 remains preparation-only. No staging host has been confirmed, no ZAP/MobSF scan or new local disposable-PostgreSQL black-box run was possible in this follow-up, and no consented group pilot has taken place. Existing CI PostgreSQL checks remain limited to their documented coverage. Current-source AVD QA is still blocked by the disabled Windows long-path setting; Phase 1 therefore remains open.

## Trip Pakki Hai create-abuse and readiness authorization regression — 21 December 2026

- Added a focused route test proving anonymous poll creation is limited to 20 requests per client IP per hour and the 21st request returns 429 without a database insert. The existing vote limiter test continues to cover 60 requests/hour.
- Added boundary tests proving the 31st distinct voter is rejected without a vote write while an existing voter can edit at capacity, preserving both the participant limit and normal correction flow.
- Added a controller regression proving denied/pending trip participants cannot write budget-readiness values or trigger summary queries. Readiness privacy behavior remains covered separately: only aggregate counts are returned after three approved responses, and each caller sees only their own ceiling.
- Focused Trip Pakki Hai route tests passed **12/12**; focused readiness tests passed **16/16**. These are local mocked route/controller tests and do not prove shared rate-limit behavior across multiple API instances.
- Full workspace suite passed **76 files / 476 tests** after the 30-voter-cap tests; `git diff --check` passed. No production traffic, account, or poll was used.

## Current-source QA build quota check — 21 December 2026

- Reinstalled EAS CLI into an isolated temporary directory after the normal `npx eas` cache failed to load. EAS authentication succeeded as the PickAndSync owner.
- Attempted the previously approved customer preview APK build. EAS accepted and fingerprinted the 108 MB source archive, then rejected the build because this account has exhausted its free Android build quota for the month; the service reported reset on **1 January 2027**. No build artifact or job was produced, and no paid plan was enabled.
- Did not start the host build after the customer build hit the account-wide quota. Current-source APK installation and AVD app-flow QA therefore remain open. The Android emulator is still connected; the native local-build fallback remains blocked by Windows `LongPathsEnabled=0` in a non-administrator shell.

## Vehicle-photo provenance guard — 21 December 2026

- Vehicle create and changed-photo updates now accept only unique, bounded photo URLs matching the API's generated `/uploads/vehicles/<uuid>.jpg` route or the configured Cloudinary project's `packandsync/vehicles/<uuid>.jpg` upload path. Arbitrary third-party URLs, malformed values, duplicate URLs, and more than ten photos are rejected before a vehicle write.
- Unchanged legacy photo sets are preserved during unrelated vehicle edits; replacing a legacy set requires re-uploading through PickAndSync. This avoids breaking existing records while preventing new/replaced arbitrary hotlinks from satisfying the three-photo gate.
- Focused vehicle photo/access/listing tests passed **34/34**; the full workspace passed **78 files / 487 tests** after the final cleanup; the touched controller and new test lint with **0 warnings/errors**; `git diff --check` passed.
- URL provenance does not prove that a photo depicts the submitted vehicle or that the uploader owns it. Existing unchanged legacy photos are not retroactively revalidated; human RC and vehicle review remains required.

## Trip Pakki Hai funnel milestone — 21 December 2026

- Added a privacy-safe `trip_poll_decision_reached` analytics event when an active poll first displays enough Yes votes to meet its target. It fires once per mounted poll view and sends no poll ID, voter name, or budget.
- Updated pilot instrumentation notes to distinguish a share action (`whatsapp`/`copy`) from delivered invitations and opening the expense splitter (`split`) from actually creating a saved trip plan. Counts are directional event counts, not unique-group or delivery proof; pilot outcomes must be reconciled with consented group observations.
- Added focused pure-logic tests for target reached/not reached and malformed/missing counts. Full workspace tests passed **77 files / 478 tests**; frontend production build succeeded; frontend lint exited successfully with **12 existing warnings and 0 errors**. `git diff --check` passed.
- Read-only production reachability check returned HTTP 200 for the Trip Pakki Hai page, API `/health`, and `go.pickandsync.com/.well-known/assetlinks.json`. No poll was created and no production account/data was changed. This does not prove the branch's new event is deployed, full API readiness, or Play-signed Android App Link behavior.

## Phase 2 preparation and current local security baseline — 21 December 2026

- Re-ran the current branch workspace suite: **78 files / 487 tests passed**. This includes unit/route regressions for SQL-shaped IDs, encoded and modified URLs, selected IDOR and mass-assignment cases, and vehicle photo URL provenance. `npm audit --omit=dev` reports **0 known production dependency vulnerabilities**.
- The repository black-box runner has 53 assertions for injection, URL tampering, auth, IDOR, role escalation, payment integrity, headers, and rate limits. It requires a running API and a disposable PostgreSQL database. No disposable DB/server pair is configured in this shell, so the runner was not aimed at the unknown configured environment or production.
- Android virtual device `emulator-5554` is connected. Current-source customer/host APK installation remains blocked: EAS free Android build quota is exhausted until 1 January 2027, and the local Windows native build is blocked by machine-level `LongPathsEnabled=0`; no valid current-source APK was produced in this check. The AVD still remains the required target when builds resume.
- Phase 1 remains open, including current-source native app smoke, authenticated OTP, KYC storage/deletion evidence, legal/privacy review, and Play-signed app-link handoff. Phase 2 is preparation-only: no consented group pilot, complete route-by-role security matrix, staging ZAP/MobSF scan, or activation/retention measurement has been completed. No production attack traffic or writes were performed.

## KYC retention counter correctness — 21 December 2026

- Fixed the hourly retention sweep summary so successful orphan-upload cleanup cannot subtract from and conceal a failed deletion for a reviewed verification document. The underlying document reference remains intact for retry, and the pending-deletion count remains accurate.
- Added a mixed-outcome regression (verification deletion fails while an orphan cleanup succeeds). Focused retention suite passed **10/10**; full workspace passed **78 files / 488 tests**; the two touched files linted cleanly; `git diff --check` passed.
- This improves retention operations reporting only. It does not substitute for a live Cloudinary deletion/retry check, current-source APK QA, or the disposable-database black-box security run; Phase 1 and Phase 2 remain open.

## Read-only production security-header baseline — 21 December 2026

- Public website home and `https://api.pickandsync.com/health` returned HTTP **200**. Both responses included HSTS, Content-Security-Policy, `X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN`, and `Referrer-Policy: no-referrer`.
- This was an ordinary unauthenticated GET only. No injection, URL tampering, authenticated request, or write was sent to production. Header presence is a baseline check, not proof that the policies are complete or that the services are free of vulnerabilities.

## Frontend and app export validation — 21 December 2026

- `npm run build:frontend` succeeded for the website. Vite emitted its existing dynamic/static import chunking warning; the production bundle completed successfully.
- Customer and host Expo web exports both succeeded from the current branch. These prove frontend bundles can be produced; they do not prove native Android startup, responsive device layouts, login/OTP, or live backend flows.
- Native APK and AVD validation remain pending for the current source revision. No release build or Play submission was made.

## Clean-worktree native build retest — 21 December 2026

- Retried current-source customer debug APK generation from a clean detached worktree at revision `51cde4e`, with a complete independent `npm ci`, the discovered Android SDK path, and a fresh Gradle home. The missing React Native settings-plugin implementation was resolved by rebuilding that generated dependency plugin.
- The build then completed Gradle configuration, Android/Kotlin compilation, and native codegen, but failed in `:app:buildCMakeDebug[x86_64]`. Ninja could not create the generated `react-native-safe-area-context` directory under `D:/pnsq/node_modules/...`; the machine still reports `LongPathsEnabled=0`. The same native-path failure was reproduced without Gradle `--configure-on-demand` and with two workers.
- No current-source APK was produced or installed. The existing AVD remains connected, and the user-approved target is still virtual. The build did not touch Play Console or production.
- This confirms the current local Windows build gate. Resolving it requires machine-level long-path support and a Windows restart, or a native build on another OS/CI runner. No machine setting was changed in this turn.

## Emulator build and branch review follow-up — 21 December 2026

- Retried the native customer APK from a one-letter `N:` SUBST drive pointing at the clean worktree. Gradle configuration and most native tasks completed, but React Native placed the canonical `D:/pnsq` node_modules path into generated CMake targets. Ninja failed at the same `react_codegen_safeareacontext` directory. No APK was produced or installed; the connected virtual device remains `emulator-5554`.
- GitHub's comparison against `main` showed this feature branch contains **219 commits / 199 files** beyond `main`. No PR was opened because the accumulated diff is not a scoped, safe review. Changes remain on the pushed feature branch.
- Extended CI's push trigger to include `codex/**` branches so their disposable-database integration/security job can run without opening a broad PR. GitHub Actions run **50790152576** passed both jobs: frontend/backend/customer/host tests and export, plus owned-inspection and disposable-PostgreSQL HTTP/security checks. No production requests or writes were part of the security job.

## Bundled Android QA and security CI — 21 December 2026

- GitHub Actions run [50793314877](https://github.com/techzolotechnology/PackNSync1.0/actions/runs/50793314877) passed all four jobs on `c5c5befa131f2c6e367e5280514bbdef34dd0dc6`. The regular test job reported **70 files / 446 tests** plus **2 files / 21 tests** in its additional test report. The isolated PostgreSQL job passed its manual identity/vehicle review, app-link, migration, transaction, JWT/MFA/private-evidence, and disposable-PostgreSQL API-security steps.
- CI produced Expo-bundled Android `app-release.apk` artifacts for customer and host. They are QA builds using the workflow's debug signing configuration, not Play-signed or production-release packages. Artifacts are downloadable from the linked Actions run; no Play Console upload or release was attempted.
- Installed both artifacts on `emulator-5554` (Android 16/API 36, x86_64 virtual device; the ADB model string is `sdk_gphone64_x86_64`, so this is not identified as a Pixel 7 profile). Both package IDs installed successfully and launched with their bundled JavaScript and no Metro server. `ReactNativeJS: Running "main"` was observed for both; no fatal exception, missing script, or unhandled JS exception appeared in the sampled startup log.
- Captured a stable first-launch offers prompt for the customer app and a stable offers prompt over the host sign-in screen. Accessibility hierarchy confirmed the host modal contains “Your offers”, its sign-in explanation, sign-in action, and close action; an earlier screenshot taken before native rendering settled looked blank, so only the later stable capture is treated as evidence. No credentials, OTPs, KYC documents, real customer data, or real payments were used.
- This closes the narrow “current branch builds install and launch” check only. It does not verify authenticated OTP, offer API response/claim, KYC upload/review/storage/deletion against deployed services, responsive layouts across multiple form factors, Play-signed Android App Links, production deployment, or full user journeys. The security CI is controlled test coverage, not a third-party penetration certification. No SQL injection or URL-tampering probes were sent to production; staging scans and a full route-by-role matrix remain pending. Phase 1 and Phase 2 remain open.

## Security test ownership fix — 21 December 2026

- The root Vitest configuration excluded every `security-tests/*.test.mjs`, which silently left `securityAssertions.test.mjs` out of the standard suite even though it imports Vitest. Narrowed the exclusion to the separate `node:test`-based ZAP target validator only; the assertion-helper suite now runs under Vitest in the regular root test command.
- After the change, `npm test` passed **79 files / 492 tests**, including the four security assertion-helper test cases. `node --test security-tests/validate-zap-target.test.mjs` passed **10/10**, and `git diff --check` passed. These checks verify the test harness and safe-scan target guard; they do not replace the 53-assertion disposable-PostgreSQL API attack suite or authorize production scanning.

## Disposable PostgreSQL API security run — 21 December 2026

- Created a fresh PostgreSQL 18.7 cluster bound to localhost only and a separate disposable database. All **39** Prisma migrations applied before starting the backend with synthetic test credentials and no email provider.
- Ran `security-tests/run-security-tests.mjs` against that local API: **53 passed / 53 total**, covering authentication/session abuse, OTP limits, selected IDOR and role checks, mass assignment, SQL-injection payloads, XSS, modified identifiers/URLs, Trip Pakki Hai privacy and rate limits, payment/webhook tampering, security headers/CORS, private uploads, and oversized bodies.
- Queried the disposable database after the run; users, trips, polls, poll votes, expenses, vehicles, listings, bookings, and verification row counts were all **zero**. The local API and disposable PostgreSQL instance were stopped after the run. No real user data, production/staging traffic, email, payment, or identity document was used.
- `npm audit --omit=dev` reported **0 known production dependency vulnerabilities**. This advisory check and the 53 controlled assertions are not a comprehensive penetration test.
- GitHub Actions run [50796261857](https://github.com/techzolotechnology/PackNSync1.0/actions/runs/50796261857) completed successfully on `a9e6c6b`: standard tests/build, owned-inspection and disposable-PostgreSQL integration/security checks, and both Android QA artifact jobs passed. CI reported 70 files / 446 tests and an additional 2 files / 21 tests in its test reports. The CI APKs are debug-signed QA artifacts; this run does not establish authenticated mobile flows or Play release readiness.
- Phase 1 and Phase 2 remain open. Still pending: authenticated OTP and manual KYC end-to-end validation with safe synthetic documents; production storage deletion/reviewer evidence and legal/privacy review; Play-signed link verification; a complete route-by-role matrix and authorized staging ZAP/MobSF scan; and the consented real-group pilot with activation/retention measurements.

## Sensitive-route unauthenticated-read matrix expansion — 21 December 2026

- Extended the disposable-database HTTP runner with ten unauthenticated GET probes for admin statistics, verification status, customer reports, host listings, rental bookings, trip expenses, saved places, notifications, private offers, and saved AI plans. Every probe returned **401**; no authenticated account was used for these requests.
- Re-ran the complete runner against the loopback API and disposable PostgreSQL 18.7 database with all 39 migrations applied: **63/63 passed**. Re-ran the root Vitest suite: **79 files / 492 tests passed**. `node --check security-tests/run-security-tests.mjs` and `git diff --check` passed.
- Cleanup read-back found **zero** synthetic users, polls, poll votes, or verification rows. The local backend and PostgreSQL process were stopped after the checks. No production/staging requests, writes, or real data were used.
- This adds anonymous-boundary coverage only. Authenticated cross-role authorization is still selective, and the complete route-by-role matrix, approved staging ZAP/MobSF checks, KYC/provider and legal/privacy gates, app-link gate, and consented group pilot remain outstanding.

## Private-report URL authorization probes — 21 December 2026

- Added two authenticated IDOR probes using a synthetic victim report: changing the report ID cannot read its description/messages, and cannot create a reply on it.
- Re-ran the complete black-box suite against the isolated loopback API and a fresh PostgreSQL 18.7 database with all 39 migrations applied: **65/65 passed**, including the new report checks. The runner's cleanup deletes its synthetic users; database deletion cascades the report and its message.
- No production or staging service/data was touched. This remains a focused slice of the route matrix; complete role-by-route coverage, authorized staging ZAP/MobSF scans, and Phase 1 gates remain outstanding.

## Phase 2 route-by-role security preparation — 21 December 2026

- Added [`phase2-security-route-matrix.md`](./phase2-security-route-matrix.md), mapping each mounted API family to its trust boundary, current attack-test evidence, and explicit untested areas. It covers authentication, user profiles, Trip Pakki Hai, trip expenses, rentals, vehicles, rides, KYC, admin child routers, reports, payments, saved places, offers, AI plans, aviation, pricing, subscriptions, waitlist, blog/share, and upload paths.
- The matrix distinguishes selective black-box coverage from complete route coverage. It records SQL injection, URL/ID modification, IDOR, role/MFA, XSS, upload, CSRF/CORS, payment replay, and rate-limit work still needed; it does not claim Phase 2 is complete.
- Current verification: `npm test` passed **79 files / 492 tests**; `npm audit --omit=dev` found **0 known production dependency vulnerabilities**; `git diff --check` passed. These checks validate repository tests/dependency advisories and the documentation diff; they do not replace the previously recorded **65/65** loopback API suite or staging scans.
- The local PostgreSQL server was stopped at this check. No new attack probes were sent. The known disposable-database **65/65** run remains the most recent black-box evidence; no production or staging data was touched.
- Phase 2 remains open pending high-risk route-role coverage, authorized owned-staging ZAP/MobSF runs, and a consented real-group pilot with activation/retention measurement. Phase 1 remains open for its separately listed KYC, link and release evidence.

## Saved-place IDOR and owner-assignment security probes — 21 December 2026

- Added B22 and B23 to the disposable API runner. They attempt to delete another user's saved place by swapping the URL ID and to set the victim's `userId` in a saved-place request body. The victim row remains intact, and a newly created row is owned by the authenticated caller.
- Made the API bind address configurable with `API_HOST`, preserving the hosted default while allowing controlled local security runs to bind to `127.0.0.1`.
- Ran the full loopback API suite against the disposable PostgreSQL 18.7 database with all 39 migrations: **67/67 passed**. After runner cleanup, database inspection found only the baseline `app_settings` row; no synthetic account-owned data remained. API and PostgreSQL were stopped after the run.
- `node --check` passed for the API and runner. The root suite passed **79 files / 492 tests**; `npm audit --omit=dev` reported **0 known production dependency vulnerabilities**; `git diff --check` passed. No production or staging requests were sent.
- Phase 2 remains open: this increases saved-place coverage but does not complete the route-by-role matrix, staging ZAP/MobSF scans, or real-group pilot. Phase 1 gates remain separately open.

## Notification and push-token ownership probes — 21 December 2026

- Added B24–B26 with synthetic records: an attacker changing a victim notification ID cannot mark it read, cannot unregister the victim's push token, and cannot assign a new token to the victim by passing `userId` in the body.
- The API security runner passed **70/70** on the loopback server and disposable PostgreSQL 18.7 database (39 migrations). Post-run database counts for users, notifications, push tokens, saved places and polls were all zero; API and database were stopped.
- The probes verify these specific ownership boundaries only. Offers, all notification routes, and full route-by-role coverage remain open, along with owned-staging ZAP and current-APK MobSF checks. Phase 1 gates and the real-group pilot are still outstanding.

## Assigned-offer claim isolation and test cleanup — 21 December 2026

- Added B27 to check that a customer cannot claim an offer assigned only to another account; the synthetic victim offer remained unclaimed and no attacker recipient row was created.
- The first expanded run surfaced a test-harness cleanup gap: synthetic offers can outlive deletion of their recipients. The runner now tracks and explicitly deletes offers it creates. Removed the one matching test-only offer from the disposable database and verified it was gone before rerunning.
- Re-ran the full local black-box suite: **71/71 passed**. Post-run counts were zero for users, notifications, push tokens, saved places, polls, offers and offer recipients. The local API and PostgreSQL were stopped.
- This is still selected coverage. Full route-by-role tests, owned-staging ZAP, current-APK MobSF, Phase 1 end-to-end gates and the consented group pilot remain open.

## Vehicle read and delete IDOR probes — 21 December 2026

- Added B28 and B29 for changing a private vehicle URL ID to read or delete another user's vehicle. Read returned 404 without the synthetic vehicle marker; delete returned 403 and the victim ownership remained unchanged.
- The disposable PostgreSQL 18.7 API suite passed **73/73** assertions. Post-run counts for users, vehicles and offers were zero; the local API and database were stopped.
- This closes only the vehicle owner read/delete cases. Rental listing/booking visibility, every admin child route, KYC upload edge cases, browser/app scanning and the complete route matrix remain outstanding.

## OTP lifecycle and refresh-token rotation follow-up — 21 December 2026

- Added a local-only `backend/scripts/test-otp-login.mjs` integration check using synthetic `example.com` accounts and console OTP capture. It verifies customer and host registration/login, hashed one-time OTP use, separate client refresh-token fields, refresh rotation and logout cleanup. It requires an explicitly named loopback disposable database and refuses other targets; CI runs it against the isolated integration database.
- The first run exposed a real refresh-token edge case: JWTs created in the same second could be identical because their signed payloads differed only by second-resolution `iat`. Added a random JWT ID (`jti`) to each refresh token and a controller regression assertion. The focused synthetic integration then passed for both clients; the black-box refresh replay test also passed.
- Verification on a fresh local PostgreSQL 18.7 database with the 39 project migrations: black-box security runner **78/78**; synthetic customer/host OTP lifecycle **passed**; root Vitest **79 files / 493 tests**; backend Vitest **70 files / 447 tests**; ZAP-target guard **10/10**; `npm audit --omit=dev` **0 vulnerabilities**; syntax checks and `git diff --check` passed. No production/staging API or real account was used.
- Phase 1 and Phase 2 remain open. The refresh-token finding is fixed and covered, but production email OTP, complete route-by-role coverage, authorized owned-staging ZAP/MobSF scans, app-link fallback on a device without the app, and the consented group pilot remain unverified.

## OTP account-enumeration follow-up — 21 December 2026

- Removed response differences between unknown and existing emails on OTP request, duplicate registration, resend cooldown, OTP delivery failure, wrong/expired code, and banned-account verification. Unknown login addresses receive no email and create no user record; all public request results use the same generic response. Verification failures use the same 401 message.
- Added black-box cases A20–A21. The local disposable PostgreSQL runner passed **86/86**, including A20’s response equality plus no-user-created check, A21’s unknown/wrong-code/banned response equality, and settlement authorization/race cases B35–B40. The OTP controller suite passed **17 tests**; the synthetic customer/host OTP lifecycle integration passed; the full backend suite passed **70 files / 450 tests**; root Vitest passed **79 files / 496 tests**. The 63-model cleanup audit found only baseline `AppSetting=1`; production dependency audit remains at 0 advisories from the prior check.
- No production OTP, customer email, or live account was used. Phase 2 remains open for complete route-by-role coverage, authorized staging ZAP/MobSF scans and remaining trust-boundary cases. Production email delivery is not proven by these local checks.

## Admin MFA concurrency follow-up — 21 December 2026

- A repeated race probe across five synthetic admins reproduced a critical flaw: the same current TOTP could issue two MFA sessions concurrently. Admin MFA verification, backup-code regeneration, and disable flows verified the code and then wrote separately without atomically consuming the step.
- Changed MFA writes to compare-and-swap against the exact previously read TOTP step, secret, enabled state, or backup-code array. Session cookies/tokens are returned only after the atomic verification update succeeds. A22–A24 cover five concurrent TOTP replays, concurrent backup-code generation, and a disable-versus-backup-code race.
- Full local PostgreSQL security suite passed **89/89**. OTP controller suite passed **17 tests**; backend Vitest **70 files / 450 tests**; root Vitest **79 files / 496 tests**. Database cleanup was verified across all 63 Prisma models with only baseline `AppSetting=1` remaining. No production account or live admin was involved.
- Phase 2 remains open: route-role coverage is selective, and owned-staging ZAP/MobSF scans, wider MFA recovery/abuse tests, and other listed gates remain outstanding.

## Admin payout authorization follow-up — 21 December 2026

- Added A25–A27 to test a normal-user read of the admin earnings route, stale-MFA payout rejection, and two concurrent fresh-MFA attempts to release the same synthetic earning.
- The black-box API suite passed **92/92** on a loopback-only API backed by disposable PostgreSQL 18.7 after all 39 migrations. The payout race yielded one success and one conflict; database read-back confirmed `RELEASED`, exactly one 1,234-unit host wallet credit, and exactly one matching ledger row. No real payment provider or production data was used.
- Remaining gaps include the rest of the admin money route matrix, other high-risk routes, browser and native input/upload testing, authorized owned-staging ZAP/MobSF, Phase 1 release gates, and the consented group pilot. Phase 2 remains open.

## Host earnings hold and sweep follow-up — 21 December 2026

- Expanded the admin-money checks to A28–A34: normal-user and stale-MFA hold denial, valid fresh-MFA hold state, normal-user and stale-MFA release-due denial, release-due eligibility and one-time credit, and safe repeat invocation.
- Updated the generated route inventory and security matrix. The disposable suite currently targets admin money endpoints with synthetic records only; the remaining top-up recheck/provider-stub routes still need coverage.
- Phase 2 remains open pending the wider route matrix, browser/upload checks, owned staging scans, and a consented group pilot.

## Admin top-up route authorization follow-up — 21 December 2026

- Added A35–A40 against the stuck-top-up list, single transaction recheck, and bulk recheck endpoints. Normal-user and stale-MFA tokens must be rejected before transaction state changes or provider reconciliation.
- Added A41 and fixed a validation gap: hold reasons must be strings; object-valued input now gets 400 without mutating the earning. A42 verifies an SQL-shaped top-up URL ID is rejected before reconciliation. A30 sends an oversized synthetic hold reason and confirms storage is capped at 300 characters. These probes do not call Cashfree: they verify authorization denial only. Provider integration behavior needs isolated stubs in a separate test.
- Added A43–A48 and D7–D13 for admin blog moderation, pending-story privacy, author-only drafts, script and mass-assignment rejection, and fail-closed behavior when moderation is unavailable. With `OPENAI_API_KEY` explicitly empty, a valid synthetic submission remained private and pending; no external API was called. The full disposable-PostgreSQL suite passed **120/120** and the all-model cleanup audit found only baseline `AppSetting=1`. Browser rendering and rejection/unpublish transitions remain, so Phase 2 is open.
- Offer privacy follow-up (21 December 2026): added B41 and B42 for an attacker reading another user's selected discount through `/api/offers/mine` and `/api/offers/popup`. Downloaded the official EDB PostgreSQL 18.7 Windows binary archive, verified SHA-256 against the published checksum, and created a fresh temporary database with all 39 migrations. The full loopback-only API suite passed **122/122**, including both offer privacy probes; `OPENAI_API_KEY` was empty, no provider calls were enabled, and the post-run audit found only baseline `AppSetting=1` across all 63 Prisma models. The API and database were stopped. This closes only these offer read-isolation cases; Phase 2 remains open for the broader route matrix, upload/browser checks, and authorized staging scans.
- Notification privacy follow-up (21 December 2026): added B43 to request the notification list as a different signed-in synthetic user and assert the victim notification ID and title are absent. Reused the isolated local PostgreSQL 18.7 test database with all 39 migrations. The loopback API suite passed **123/123**; after cleanup, only baseline `AppSetting=1` remained across all 63 models. The API and database were stopped. This covers notification-list isolation only; Phase 2 remains open.
- Notification ownership follow-up (21 December 2026): added B44 with unread victim and caller-owned notifications, then sent the victim's `userId` to `/api/notifications/read-all`. The endpoint changed only the authenticated caller's notification. The full suite passed **124/124** on the isolated PostgreSQL 18.7 database; cleanup again left only baseline `AppSetting=1` across all 63 Prisma models. The loopback API and database were stopped. Phase 2 remains open.
- Profile trip-history privacy follow-up (21 December 2026): added B45 against `GET /api/users/:id/trips`. A different signed-in user could not see the victim's private trip; the victim could see their own trip. The loopback suite passed **125/125** on local PostgreSQL 18.7, with all 39 migrations applied. Cleanup audit found only baseline `AppSetting=1` across all 63 models; API and database stopped afterward. Broader public-profile field and trip-state visibility checks remain.
- Profile contact privacy follow-up (21 December 2026): added B46 against `GET /api/users/:id`; another signed-in user did not receive the victim's email, while the owner did. The full suite passed **126/126** on PostgreSQL 18.7 with all 39 migrations. Cleanup left only baseline `AppSetting=1` across all 63 models, and the loopback API/database were stopped. Phone and emergency-contact fields remain included in the same profile privacy check scope for a future fixture with populated synthetic values.
- Profile contact privacy verification (21 December 2026): added B47 with synthetic phone and emergency-contact canaries. On local PostgreSQL 18.7 with all 39 migrations, the complete black-box suite passed **127/127**; an outsider received neither canary and the profile owner received both fields. After cleanup, only baseline `AppSetting=1` remained across all 63 Prisma models. The loopback API and database were stopped. This verifies this endpoint’s tested roles and fields only; broad route/role coverage, authorized staging scans, and virtual-device app QA remain open.
- Referral ID-tampering check (21 December 2026): added B48 for `/api/users/me/referral?userId=<other-user>`. The caller received their own referral code, never the other user's code. The full local disposable-PostgreSQL suite passed **128/128**; cleanup left only baseline `AppSetting=1` across all 63 models. The loopback API and database were stopped. Phase 2 remains open for broader business subroute, upload, role-matrix, staging-scan, and virtual-device coverage.
- Avatar upload limit check (21 December 2026): added B49 using a synthetic multipart payload one byte above the 5 MiB limit. The mounted local API returned 400 and left the caller's avatar unchanged; no file was written by the memory-storage rejection and Cloudinary was not configured. The full disposable-PostgreSQL suite passed **129/129**, with only baseline `AppSetting=1` across 63 models after cleanup. This verifies oversized-file rejection only; successful image processing and malformed-image handling are covered by existing middleware tests, while broader route/security coverage remains open.
- Business-profile privacy check (21 December 2026): added B50 with a synthetic pending rental-shop profile and requested it through another user's authenticated `/api/users/me/business` endpoint while tampering `userId`. The caller received only their own empty profile. Full local black-box suite passed **130/130**; cleanup left only baseline `AppSetting=1` across 63 Prisma models. The loopback API/database were stopped. Business-profile update version races and admin review role/MFA cases remain untested in this probe.
- Cross-user account deletion check (21 December 2026): added B51 against `DELETE /api/users/:id`. Another authenticated user received 403 and the victim record stayed present. Full local disposable-PostgreSQL suite passed **131/131**; only baseline `AppSetting=1` remained across all 63 models after cleanup. The API and database were stopped.
- Business-profile mass-assignment check (21 December 2026): added B52 with a foreign `userId` in a self-service business-profile update. The endpoint created only the authenticated caller's profile and left the synthetic victim's pending profile unchanged. Full local suite passed **132/132**; cleanup left only baseline `AppSetting=1` across all 63 models. The loopback API and database were stopped.
- Business review authorization check (21 December 2026): added B53–B54. A regular user and an admin with stale MFA were both denied when attempting to approve the synthetic pending shop; status/version/reviewer fields stayed unchanged. The full disposable-PostgreSQL suite passed **134/134**, with only baseline `AppSetting=1` after all-model cleanup. API and database were stopped. A successful review by a fresh-MFA admin and concurrent version-change behavior still need coverage.
- Business review success and separation-of-duties checks (21 December 2026): added B55–B56. Fresh-MFA admin approval advanced the synthetic profile once, saved the reviewer and bounded review note, and self-review was rejected with the admin's own profile unchanged. Full black-box suite passed **136/136**; only baseline `AppSetting=1` remained across 63 models after cleanup. API/database were stopped. Business review version-conflict/race behavior remains open.
- Concurrent business review check (21 December 2026): added B57. Two fresh-MFA review requests raced against version 1; one returned 200, the other 409, and exactly one version-2 terminal decision persisted. The full suite passed **137/137**; cleanup left only baseline `AppSetting=1` among 63 Prisma models. Local services were stopped.
- Avatar content spoof check (21 December 2026): added B58 through the mounted authenticated avatar route using synthetic HTML bytes labeled `image/png`. It returned 400 and the caller's avatar remained unchanged. Full black-box suite passed **138/138**; all-model cleanup left only baseline `AppSetting=1`. API and database were stopped.
- Virtual-device smoke check (21 December 2026): the Pixel 7 AVD (`emulator-5554`, Android 16/API 36) had customer 1.1.3/versionCode 19 and host 1.2.3/versionCode 19 installed. Both launched without a fatal exception; the requested offer popup appeared on host launch and closed; customer and host sign-in email fields both opened the keyboard. OTP entry/verification was not exercised because no synthetic QA mailbox/account was available and no real OTP was requested. Customer Trips displayed a “Trip not found” notice above the normal open-trip list after a retained invalid/stale trip link; needs separate reproduction/fix review. Android resolved `go.pickandsync.com` to the resolver, not directly to the app: installed AVD APK signer `FA:C6:…:3B:9C` does not match the live assetlinks Play fingerprint `DF:49:…:77:B2`, so this local APK cannot verify the production Play app-link behavior. No conclusion about a Play-signed APK is claimed.
- Local release web build (21 December 2026): `npm run build` completed successfully (Prisma Client generation and Vite frontend build). Vite reported one existing chunking warning because `frontend/src/api/index.js` is both statically and dynamically imported; build output was still produced. No Android APK/AAB or Play submission was created in this check.

## Phase 2 continuation: mobile source scan and payment URL downgrade guard — 21 December 2026

- MobSF source scans completed for both mobile apps through the pinned official action. Findings are triaged in [`phase2-zap-local-preview-20261221.md`](./phase2-zap-local-preview-20261221.md); broad static warnings were not treated as proof of exploitable issues.
- Fixed a confirmed payment-navigation weakness: the customer payment WebView now rejects plain HTTP redirects, preventing a secure checkout from downgrading to an unencrypted page. HTTPS Cashfree and issuer redirects remain supported. Added regression tests for HTTP blocking, HTTPS issuer navigation, valid PickAndSync return paths, app callback, and UPI external handling.
- Verification: mobile Node tests passed **12/12**; root Vitest passed **79 files / 496 tests**; `npm run build:web --workspace=apps/mobile` exported successfully (1,048 modules); `node scripts/check-android-permissions.mjs` and `git diff --check` passed. No APK was built or submitted, and no payment was attempted.
- Phase 1 remains open. The user reviewed the affected app screens and approved current-branch QA builds for the Pixel 7 AVD. OTP, KYC, app-link fallback, live offer/payment checks, and authorized staging scans remain outstanding; Phase 2 is not complete.
- Disposable API retest: GitHub CI exposed B25's victim push-token fixture missing before the cross-account unregister probe. The test now upserts that synthetic victim token immediately before the attack, so the assertion checks the endpoint's ownership boundary rather than prior push-service cleanup. On a fresh local PostgreSQL 17 UTF-8 cluster, the black-box security suite passed **138/138**, including B25; expected duplicate-reference rejection was also observed. `prisma:error` output corresponded to that intentional duplicate-reference test, not an uncaught failure. Services were stopped and the database was disposable. CI rerun remains the final confirmation.
- Current-source Android QA follow-up: GitHub Actions run [50855154062](https://github.com/techzolotechnology/PackNSync1.0/actions/runs/50855154062) passed all four jobs on `b3cb1d4`, including the disposable PostgreSQL/API security suite and both debug-signed emulator APK builds. Installed the customer and host artifacts on the Pixel 7 AVD (`emulator-5554`). Both launched with no fatal exception in the sampled logs; both showed the first-launch offer dialog, the customer home and host sign-in screens rendered after closing it, and both email fields opened the software keyboard. The AVD keyboard display setting was enabled for the input check. Both installed packages' requested-permission lists no longer contain `SYSTEM_ALERT_WINDOW`. No OTP was sent, no payment was attempted, and no Play submission occurred. The installed QA signing certificate still differs from the live Play App Links fingerprint, so production HTTPS app-link resolution and website fallback remain unverified.
- Production association and dependency snapshot: public GET of `https://go.pickandsync.com/.well-known/assetlinks.json` returned 200 and associates `com.packandsync.app` with the Play fingerprint `DF:49:…:77:B2`; the AVD debug APK reports `FA:C6:…:3B:9C`. `https://pickandsync.com/.well-known/assetlinks.json` returned 404, so the current association is specifically on the `go.pickandsync.com` share-link host. `npm audit --omit=dev` returned **0 known vulnerabilities**. The live association is syntactically present, but app auto-open and website fallback were not proven end to end on the debug-signed AVD.
- Rental search injection follow-up: added D14 (SQL-shaped location filter must remain a literal and return no listings) and D15 (SQL-shaped listing path ID must return 404). A fresh loopback API/PostgreSQL 17 UTF-8 run passed **140/140** security assertions, including the stabilized B25 push-token isolation fixture. No hosted API was contacted or changed.

## Admin route-gate regression — 21 December 2026

- Added A49 to exercise anonymous, non-admin and admin-without-MFA requests against five direct or mounted admin route families: overview, earnings, inspections, KYC list and pricing. All **15** denied requests returned the expected 401/403 before route handlers could run.
- This is a route-wiring regression using controllable middleware doubles. It does not prove the real JWT/MFA implementation or every admin route; the black-box security route matrix remains incomplete.
- Focused admin route suite passed **3/3**; the full current-source suite passed **79 files / 497 tests**; `git diff --check` passed. CI on the parent commit `d4652ca` had passed all four jobs, including PostgreSQL/HTTP security inspections and both QA APK builds. The A49 change still needs its own CI run.
- CI run `50862876220` passed for commit `fa581a9`, including both exact-source Android QA APKs. The customer APK was installed and launched on Pixel 7 AVD `emulator-5554`; then the host artifact was downloaded, its SHA-256 matched GitHub's artifact digest, and it too was installed and launched on the same AVD. Sampled logcat had no fatal app exception. This is launch smoke evidence only: authenticated flows, production API behavior and Play-signed app-link resolution were not tested.

## Admin route declaration gate coverage — 21 December 2026

- Added A50, which reads the source-derived route inventory generator output and sends anonymous and ordinary-user requests through every `/api/admin/*` method/path declaration. It also sends an admin-without-MFA request through every non-2FA admin declaration. The route harness uses controlled middleware doubles, so it proves gate wiring/order, not production JWT/MFA validation or route-specific state effects.
- Focused admin route suite passed **4/4**; the full workspace suite passed **79 files / 498 tests**; `git diff --check` passed. A50's live disposable-PostgreSQL run is pending CI; local PostgreSQL is unavailable in this environment.
- Phase 2 remains open: endpoint-specific authorization/state coverage, credentialed browser/CORS checks, owned-staging ZAP, APK static analysis, and a consented real-group pilot are not all proven. Phase 1 privacy/legal and production integration gates also remain open.

## Admin user-search input bounds — 21 December 2026

- Hardened `GET /api/admin/users`: search now accepts only a scalar string and is capped at 80 characters; page and limit must be safe positive integers and are bounded to 10,000 and 100. SQL-shaped input remains a literal Prisma `contains` value rather than an ORM object.
- Added A51 for SQL-shaped search, extreme pagination, and repeated/non-numeric query values. Focused admin route suite passed **5/5**; the full-suite and current CI result are recorded in the Phase 2 continuation checkpoint below. No production data was used.

## Phase 2 continuation checkpoint — 22 December 2026

- The focused Trip Pakki Hai route suite passed **12/12** locally. It checks invalid and SQL-shaped invitation IDs, encoded path traversal, route-ID/body-ID substitution, invalid and script-shaped vote fields, guest-key hashing, private vote fields, rate limits, and poll vote transaction boundaries.
- Added mocked controller ownership regressions for a foreign saved-itinerary ID across read, edit, delete, and nested-stop edit/delete. The focused itinerary controller suite passed **18/18**; the full workspace suite now passes **79 files / 504 tests**. These tests prove the controller rejects a foreign owner before mutation, but they are not black-box PostgreSQL/API probes.
- GitHub Actions run [50868963178](https://github.com/techzolotechnology/PackNSync1.0/actions/runs/50868963178) passed for `62ffda7`, including the disposable PostgreSQL/API security suite, synthetic manual-review and trip-link integration checks, and customer/host Android QA artifact builds. The CI security runner covers the SQL-injection and URL/ID-tampering cases listed above plus broader API role, ownership, state and privacy probes. No production attack traffic was sent.
- Expanded A52 to include private AI chat search/detail as well as admin inspection, KYC, RC and aircraft document/review routes. GitHub Actions run [50878367831](https://github.com/techzolotechnology/PackNSync1.0/actions/runs/50878367831) passed all four jobs on `991082f`: all **28 / 28** anonymous/non-admin requests to those 14 routes received expected 401/403 gates. Added B59 for a pending synthetic trip member trying to approve their own request and remove the organizer via URL ID changes; both attempts were denied and the membership/organizer state remained unchanged in the disposable PostgreSQL check. The inventory maps 87 of 251 route declarations to black-box cases; 164 still lack an endpoint-specific mapping.
- Added B60 and B61 for private invite rotation/trip binding and organizer announcement write/delete boundaries. The PostgreSQL/HTTP job in run [50880520448](https://github.com/techzolotechnology/PackNSync1.0/actions/runs/50880520448) passed B60; the PostgreSQL/HTTP job in run [50881642520](https://github.com/techzolotechnology/PackNSync1.0/actions/runs/50881642520) passed B61 on `4e40adf`. B62 uses synthetic HTML bytes marked as PNG on the identity-document endpoint; PostgreSQL/HTTP job in run [50882930039](https://github.com/techzolotechnology/PackNSync1.0/actions/runs/50882930039) passed, with a 400 and no verification or cleanup record. Current inventory maps 91 of 251 route declarations to black-box cases; 160 remain without endpoint-specific mapping. The Android QA artifact matrix from the latest run is not yet complete.
- On AVD `emulator-5554` (Android reports generic `sdk_gphone64_x86_64`, not a Pixel 7 image), customer `1.1.3 (19)` and host `1.2.3 (19)` QA builds were installed. Trip Pakki Hai rendered its guest poll form inside the customer app's website WebView. No poll was submitted, so no production poll record was created. Android reports the customer app's `go.pickandsync.com` link domain as verified; this debug-signed build is not proof that Play-signed link handoff or browser fallback works on a second device.
- The test gate is stronger now, but Phase 2 is **not complete**. The 251-route inventory still has unprobed route/role and side-effect rows; the admin all-route test is a controlled middleware harness; an owned staging target for ZAP was not established in this check; and real-group activation/retention has not been measured. Phase 1 production privacy, app-link fallback and end-to-end release gates also remain open. Do not infer a security certification or user traction from these checks.

## Phase 2 continuation checkpoint — 22 December 2026 (current-source follow-up)

- Added B63 for synthetic payment authorization: a normal user cannot read admin payments or refund a payment, and an admin with stale MFA cannot refund. The test confirms the seeded synthetic payment remains `succeeded` after denied requests. Route inventory generation now maps 93 of 251 declarations to explicit black-box cases; 158 remain unmapped.
- GitHub Actions run [50884404388](https://github.com/techzolotechnology/PackNSync1.0/actions/runs/50884404388) passed all four jobs on `344c3ece74695b0c4c7e39fc24bbb4793bdfc05d`: workspace install/lint/build, PostgreSQL and HTTP inspections, and both Android QA APK jobs. The customer artifact SHA-256 is `ba02304f861861e94df0c768cefa86e16499b385f073583ac764bdf368470ed8`; the host artifact SHA-256 is `23df1d9321d7561dda48ca41ca0bab39a27dd61cd0cf0d3221b4bf18fe6e15ed`.
- The exact-run customer and host APKs were downloaded, installed and launched on `emulator-5554`. `adb` reported customer `com.packandsync.app` version `1.1.3 (19)` and host `com.pickandsync.host` version `1.2.3 (19)`. Both reached their resumed main activities; a sampled logcat check found no fatal app exception. The emulator identifies as `sdk_gphone64_x86_64`, Android 16, not a physical Pixel 7. This is basic startup smoke evidence only; no authenticated, OTP, KYC, payment, or app-link flow was exercised.
- Local EAS builds remain blocked by the account's monthly Android build allowance; no paid plan was started. GitHub Actions artifacts supplied these QA packages instead. They are not Play submissions.
- Phase 2 remains **not complete**. Endpoint-by-endpoint authorization and state-effect coverage is partial (158 route declarations lack a mapped black-box case), credentialed browser/CORS cases and owned-staging ZAP are still pending, and there is no consented real-group pilot or activation/retention evidence. Phase 1 privacy, production KYC/storage, and Play-signed app-link gates also remain open. Continue only with local fixtures, disposable databases, or explicitly approved staging; do not probe production or claim certification.

## Phase 2 continuation checkpoint — 22 December 2026 (trip ledger and admin offers)

- Added B64 for admin offer listing, preview, creation, and ending: regular-user and stale-MFA attempts were denied, no offer rows were created, and the assigned synthetic offer and wallet remained unchanged. Added B65 for trip expense ledger/balance membership: an approved organizer could read the synthetic ledger while a pending member could not read ledger or balance data, including by changing expense IDs.
- B64 and B65 passed in disposable PostgreSQL/HTTP GitHub Actions checks. Run [50888839599](https://github.com/techzolotechnology/PackNSync1.0/actions/runs/50888839599) showed B65 passing, then failed later because the suite's shared API rate-limit bucket caused unrelated E3–E5 wallet probes to return 429. Isolated those wallet probes on their own synthetic forwarded-IP bucket in commit `283c355`. Run [50889604466](https://github.com/techzolotechnology/PackNSync1.0/actions/runs/50889604466) completed successfully: workspace install/lint/build, disposable PostgreSQL/HTTP checks, and both Android QA APK builds passed. The customer APK artifact is 14.6 MB (SHA-256 `ad20dd6c85209fa1d620f8925b6661c8d8c91b464cc7ac12845056c96adb8430`); host is 13 MB (SHA-256 `3bb5767e637a18dfba9ca7cefaf1b9ec8c430ec0001d2907d933b0672d2723bd`). Browser security policy blocked downloading these artifacts, so these exact-run APKs have not been installed or smoke-tested.
- Local verification for the rate-limit fixture change: root Vitest **79 files / 504 tests passed**, `node --check security-tests/run-security-tests.mjs` passed, and `git diff --check` passed. The run is test-only and uses synthetic accounts and a disposable database.
- Added B66 for admin role changes (privilege/MFA/SQL-ID/value/self-demotion), B67 for account bans (privilege/MFA/SQL-ID/type/self/peer-admin and refresh-token revoke/restore), and B68 for wallet promo grants (privilege/MFA/SQL-ID/value/state). Added all three endpoint mappings to the source-derived route inventory.
- The first CI attempt exposed test-suite rate-limit interference: unrelated requests shared a source-IP bucket, yielding false 429s. The runner now assigns a distinct synthetic IP to independent probes; stable IPs remain for tests that deliberately check throttling or same-client behavior. Root Vitest **79 files / 504 tests**, `node --check`, route inventory generation, and `git diff --check` passed after this fix.
- GitHub Actions run [50894583102](https://github.com/techzolotechnology/PackNSync1.0/actions/runs/50894583102) passed all four jobs on `98ec4af`: **151/151 disposable PostgreSQL/API assertions** (including B66–B68), workspace build, and both debug-signed QA APK builds. Artifact digests: customer `38ed19317d0663b5301d4694704c49b87eb23c8000bab83980e54ce64510cb28`; host `70ec6d3652d7ae4062ca42cc8affbfc8e3cba0ae369dad47ad606216ad6c7e91`. Artifact ZIPs are available on the run page. AVD install/launch remains unverified because the artifact API requires authentication and the browser download page was blocked by policy; no APK is being described as device-tested. No Play submission or production probe was made.
- B69 now passes for private waitlist reads: anonymous, ordinary-user, and stale-MFA access is denied; SQL-shaped pagination falls back safely; extreme pagination is capped; and private results are marked `no-store`. F6 passes credentialed browser CORS preflight and cookie refresh for the exact site origin while rejecting hostile and opaque-origin cookie writes.
- Added B70 for admin broadcast creation: anonymous, ordinary-user, stale-MFA, and SQL-shaped audience attempts are rejected, and the disposable database confirms no broadcast or matching notification side effects.
- GitHub Actions run [50898094188](https://github.com/techzolotechnology/PackNSync1.0/actions/runs/50898094188) passed all four jobs on `f19ecf2`: **154/154 disposable PostgreSQL/API assertions**, workspace install/lint/build, and both customer/host debug-signed QA APK builds. Customer artifact SHA-256: `1137741f0c66eca11def939ac749a6cb996018712acaa819a2f18b929bf21030`; host artifact SHA-256: `9c7fa11ab455d7b2791b52e8df176f6673c3f6da7bc0a3f2502e9af06f7fedbb`. The APK artifacts are not Play submissions. GitHub's artifact download link returned a browser client block, so these exact APKs have not been installed on the AVD yet.
- Root Vitest passes **79 files / 504 tests**; syntax checks and `git diff --check` pass. The route inventory maps **104 of 251** declarations to explicit black-box cases; **147 remain unmapped**. Phase 2 remains open: staging ZAP/MobSF, broader endpoint/role and side-effect coverage, authenticated mobile journeys, and a consented group pilot with activation/retention measurement remain outstanding. Phase 1 production privacy/KYC storage and Play-signed app-link checks also remain open. No production probing, security certification, real payment transaction, or production deployment was performed.
