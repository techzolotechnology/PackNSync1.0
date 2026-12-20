# PickAndSync standalone business goal — six gated phases

**Goal:** Make PickAndSync a trusted, focused group-trip coordination product, prove repeat use with real groups, and grow only after evidence of demand.

## Gate 0 — Required product changes

- [x] Backend and website support manual Aadhaar/PAN sides, driver licence sides, and host RC review with private storage, consent, admin MFA, audit trail, and retention cleanup.
- [x] Require at least three vehicle photos before RC approval/listing.
- [x] App-originated trip links have a distinct Android App Link route and website fallback; website shares remain website URLs.
- [x] Set the next Android release metadata above the installed production builds (version code 19; customer 1.1.3, host 1.2.3). Both test-signed APKs installed on the Pixel 7 AVD with separate `.phaseone` package names.
- [x] Deploy Cloudflare route and Android `assetlinks.json` using the configured Play App Signing SHA-256 certificate. The live association and redirect checks pass. Device association with a Play-signed release remains unverified.
- [ ] Review affected screens with the owner before any release build or Play submission. The current approval covers local QA only.
- [ ] Complete qualified privacy/legal review of Aadhaar collection, masking, retention, and reviewer access before production KYC rollout, using the [production review checklist](./kyc-production-review-checklist.md).
- [ ] Verify document storage and deletion behavior against the production storage account, not only mocked tests.
- [x] Add in-app document capture/upload and review status for supported document types in the signed-in customer and host apps. Aadhaar masking editor is now wired into both app screens and server-side masking is applied before private storage; Android device upload with synthetic documents remains unverified and production collection remains gated.
- [x] Make admin document decisions durable before deleting private images. Reviewed images cannot be fetched through the reviewer endpoint, and failed deletions retain references for scheduled retry. Backend suite now passes 307/307; production storage and deletion still need direct verification.

## Phase 1 — Production and release reliability

- [ ] Merge the implementation PR only after review and gates above.
- [ ] Deploy website, backend, and share Worker; verify live health, migrations, short links, Android association file, and website fallback.
- [ ] Owner reviews affected Android screens, then separately authorizes a build; install and test app links on devices with and without the app.
- [ ] Verify KYC upload, restricted reviewer access, approval/rejection, deletion, retention job, and notifications with synthetic documents in staging.
- [ ] Record outages, crash-free sessions, response latency, and support incidents. Do not call the phase complete while a release or live check is pending.

### Phase 1 device and share checks

- Guest customer navigation, map, planning screens and equal split (₹1,250 / 2) exercised on device. Host sign-in and registration screens opened. Signed-in flows remain unverified.
- Before the backend deployment, the device share sheet showed a website link for a public trip. After PR #73 reached production, the same QA APK's share sheet showed the API app link with `openApp=1`. No message was sent. Opening that link in a Play-signed app remains unverified.
- Run `node cloudflare/share-links/check-live.mjs PUBLIC_TRIP_ID` from the repository root. On 19 Dec 2026, all eight live checks passed again using the first ID returned by the public `/api/trips?limit=1` endpoint. This covers live API share URLs, redirects, website fallback, Android intent and the association file; it does not prove Android opens the Play-signed app. Render currently uses the API's `openApp=1` fallback because `SHARE_BASE_URL` is unset.
- Test opening an invitation on a second Android phone with a Play-signed customer build installed, then test the website fallback on a phone without that app. The local QA suffix cannot prove production domain verification.

## Phase 2 — Prove the group decision product

- [ ] Keep the core promise focused: help a group decide whether, when, and how much a trip costs before anyone commits.
- [ ] Test the shortest path from trip idea to invite, responses, clear decision, and usable itinerary/split with moderated usability sessions.
- [ ] Remove confusing steps and measure completion; do not infer usefulness from page views alone.

### Phase 2 security verification track

- [x] Add a unit check that SQL-shaped trip-search input is passed to Prisma as a literal filter value; no raw SQL is built from the query string.
- [x] Source-scan backend raw SQL callsites: no `$queryRawUnsafe` exists, and every `$executeRawUnsafe` call reads a fixed repository migration file; request-bound SQL values use tagged Prisma templates.
- [x] Add a route check that an encoded path-traversal attempt in a private-document URL returns 404 and never reaches private object storage.
- [x] Keep the existing CI security cases for D1 SQL injection and D4–D6 poll input, invitation-ID tampering, guest-key hashing, and cross-key privacy.
- [x] Run `security-tests/run-security-tests.mjs` against a local API backed by a disposable standard PostgreSQL database. It seeds and removes records and sends auth rate-limit traffic; never run it against production.
- [x] Review and retest the covered high and critical cases across authorization/IDOR, URL/ID tampering, mass assignment, injection, stored XSS, payment integrity, private document routing, and Trip Pakki Hai poll access. The hardened runner reported zero high/critical failures across 35 listed cases.
- [ ] Exercise website and both Android clients against the same cases on a Pixel 7 AVD, including app-link parsing and malformed IDs. Preserve the reviewed UI and use synthetic data only.
- [ ] Record test run IDs, device/build identifiers, findings, and retest evidence before closing Phase 2.

**Phase 2 gate:** the group-decision usability path and the disposable-database security suite must pass; all high/critical findings must be fixed and retested. A missing disposable database, failed host APK build, or unreviewed release screen keeps the gate open.

## Phase 3 — Real-group pilot

- [ ] Recruit a small consented pilot of real trip groups; label each cohort and collect feedback without manufacturing users or activity.
- [ ] Measure invitation-to-response conversion, decision completion, time to decision, trip follow-through, and 30-day return by cohort.
- [ ] Fix the largest observed drop-off and repeat the pilot before claiming retention.

## Phase 4 — Trust, safety, and operations

- [ ] Exercise reporting, blocking, moderation, account deletion, support escalation, document access audits, and incident response.
- [ ] Verify privacy notices and deletion/retention behavior with qualified review; keep identity documents out of analytics and ordinary admin summaries.
- [ ] Set service health, backup/restore, alerting, and abuse-response procedures; record evidence and unresolved risks.

## Phase 5 — Focused distribution and measurement

- [ ] Build useful, non-duplicative group-trip pages and improve indexing, Core Web Vitals, and structured metadata.
- [ ] Attribute app/web shares and referrals with privacy-conscious source tags; measure landing-to-activation rather than raw impressions.
- [ ] Run small channel experiments and retain only channels that bring activated groups at a sustainable cost.

## Phase 6 — Sustainable monetization and expansion

- [ ] Validate willingness to pay with interviews and transparent, optional offers before adding friction to the core group decision flow.
- [ ] Measure conversion, refunds, support burden, and repeat usage by cohort; verify payment settlement independently.
- [ ] Expand geography/features only after repeat group use and reliable unit economics are demonstrated.

## Current evidence and limits (20 Dec 2026)

- Share-link and manual-verification implementation is in open draft PR [#72](https://github.com/techzolotechnology/PackNSync1.0/pull/72). Its committed head (`e43fa73`) matches this worktree's HEAD, and GitHub reports both current-head checks successful. The OCR/runtime and evidence-note changes in this worktree are uncommitted and not in the PR; local checks do not substitute for production KYC evidence.
- Rechecked live: `https://api.pickandsync.com/health`, `/health/ready`, `/api/trips?limit=1`, and `https://pickandsync.com/` returned HTTP 200; `/health/ready` returned `{"status":"ready"}` after independent PR #74 deployed. The Cloudflare share Worker passed all eight checks with a real public trip ID, including `assetlinks.json`, browser fallback and Android intent. The app-aware route is live; actual Android app opening remains unverified.
- Earlier physical Motorola QA resolved the share intent to Chrome, and its QA-suffixed package cannot prove Play-signed domain association. The Pixel 7 AVD run below supersedes the earlier no-APK result for customer first-launch QA; production-domain handoff remains unverified.
- A customer release APK built locally and was installed on the Pixel 7 AVD with the QA-only package `com.packandsync.app.phaseone`, version code 19/name 1.1.3. First launch, the startup offers sheet, dismissal, and the home screen were checked; no fatal Android/React Native log entry appeared. The AVD had no network route during this run, so live OTP, API, and share-link actions were not tested.
- Follow-up Pixel 7 AVD check on 20 Dec 2026: Android Wi-Fi was validated and could reach the API host. The customer app loaded the public trip list; the guest splitter calculated ₹1,200 / 2 as ₹600 each without login; the map rendered Gurugram and tiles. Enabling Nearby Vehicles returned the empty state “No matching rentals near Gurugram for these dates,” with no app crash. This verifies a public empty result, not a vehicle listing or authenticated path.
- The x86_64 host QA APK reopened on the same AVD with the offer popup visible and no fatal Android/React Native error. The popup was not claimed; OTP/authenticated host listing actions remain untested.
- The first host QA APK was arm64-only and crashed on the x86_64 Pixel 7 AVD (`couldn't find DSO to load: libreactnative.so`). Rebuilt it locally for x86_64, verified `lib/x86_64/libreactnative.so` in the APK, installed it successfully as `com.pickandsync.host.phaseone` (versionCode 19/name 1.2.3), and confirmed branded sign-in, offer-sheet dismissal, create-account screen, and keyboard rendering. No fatal Android/React Native log entry appeared after relaunch. The build used CMake 3.30.5 and the local Gradle property `expo.android.cmakeObjectPathMax=240` to avoid Windows Ninja path-length failures. The customer QA APK remains installed as `com.packandsync.app.phaseone` (versionCode 19/name 1.1.3); first launch, offer-sheet dismissal, home, sign-in, and keyboard rendering were checked. The emulator had no usable network route, so neither app's live OTP/API/KYC flow was verified. No Play submission occurred.
- Verification suite rerun on 20 Dec 2026: root `npm test` passed 348 Vitest tests, 15 Damage AI Inspection Node tests, and 48 repository Node tests; backend subset includes 45 files and 310/310 passing. Four new security-runner contract tests pass. Host app tests passed 21/21 and host lint exited successfully. SQL-shaped search input, encoded private-document path traversal, and changed Trip Pakki Hai invitation-ID checks pass. The earlier PGlite TCP run produced PostgreSQL prepared-statement collisions (`42P05`) and is invalid as API security evidence. It has been superseded by the separate standard PostgreSQL run recorded below; production was not used for attack traffic.
- These checks do not replace authenticated UI, device-upload, production storage/deletion, or Play-signed app-link checks. Phase 1 remains open, so Phase 2 is prepared but not complete.
- Manual verification code and UI exist. The browser Aadhaar editor exports a separate JPEG and samples its black masks; the API requires mask geometry, reapplies opaque masks, then checks a bounded lossless image for QR codes and OCR-visible 12-digit sequences before private storage. The backend suite covers synthetic cases, and a separate local OCR smoke check recognized a synthetic test number without printing the number. Detection is only a backstop; OCR can miss sensitive content. Authenticated browser use with synthetic documents and production storage/access/deletion remain untested. Native Aadhaar masking is implemented in both apps but device upload is unverified. Production Aadhaar handling remains gated on qualified privacy/legal review and storage evidence; the [KYC checklist](./kyc-production-review-checklist.md) is not legal approval.
- Previous phase checks recorded frontend 17/17, customer app 7/7, host app 21/21; customer and host web exports passed; frontend lint had 12 warnings and no errors; `git diff --check` passed. Root test discovery was corrected to run Vitest and Node test suites separately; the full root command now passes as recorded above. The Windows installer built successfully before the bundled OCR language model change.
- Current `npm audit --omit=dev` reports three moderate `minimatch` findings in the installed dependency tree, including the Expo fingerprint toolchain; the full workspace audit also has development/build-tool findings. `npm view minimatch version` reports 11.0.19, while the installed Expo fingerprint dependency resolves to 10.2.6. No forced override or breaking Expo downgrade was applied. Recheck the lockfile/audit and resolve compatible dependency updates before closing release engineering; no claim of a clean audit is made.
- Security runner reliability was improved: it now requires a valid seeded-token/API/database preflight, mass-assignment checks require successful authenticated writes and exact unchanged fields, the XSS case fails when trip creation/preview fails, wallet balance reads must both succeed, and cleanup failure makes the runner exit nonzero. `node --check security-tests/run-security-tests.mjs` and `git diff --check` pass. The hardened runner then completed against disposable standard PostgreSQL as recorded below.
- Standard PostgreSQL security verification completed on 20 Dec 2026 using a fresh local throwaway PostgreSQL 18.7 cluster on loopback, database `pickandsync_security`, and all 37 Prisma migrations. After adding a 60-per-minute per-IP limit to the public Trip Pakki Hai poll endpoint, the hardened runner completed **35/35 passed, 0 failed** (critical/high/medium/low: 0). The run used a local-only JWT secret, disabled background sweeps, and `CASHFREE_MOCK=false`; no production host or data was contacted. Cleanup succeeded. It covers the listed black-box API cases, not every browser/mobile attack path or every possible authorization edge case.
- Regression verification on 20 Dec 2026: root `npm test` passed 348 Vitest tests, 15 Damage AI Inspection tests, and 48 repository Node tests; targeted backend share/Trip Pakki Hai/private-document tests passed 25/25; Cloudflare share-link tests passed 10/10; `git diff --check` and `node --check security-tests/run-security-tests.mjs` passed. Mobile deep-link parser tests are included in the root suite: normal and legacy trip links, malformed invite encoding, unrelated origins, and payment-return parsing.
- The Pixel 7 AVD is still attached and the earlier customer/host QA app evidence remains valid. A new Android implicit app-link launch could not be performed in this check; the installed QA package is locally signed, so it cannot establish the production Play-signing domain association. Phase 1’s Play-signed app-link verification remains pending.
- Live share-link verification rerun on 20 Dec 2026 using a public trip ID returned by the production API: all 8 checks passed (API fallback intent/browser, browser fallback, Android intent and fallback, Play app-association file, website share behavior on Android, API website link, and direct Android link). The Pixel AVD is connected, but its window is outside the computer-use capture monitor; two capture attempts failed. No new device-side security result is claimed.
- Phase 2’s **security suite gate is now satisfied for its listed cases**, including new poll mass-assignment, ID substitution, guest-key scope, and rate-limit checks. Phase 2 itself remains open: moderated group usability sessions and end-to-end website/customer/host client security exercise are still pending. No real-user pilot or usability evidence was fabricated.
- Aadhaar scan now uses a bundled English language model, a reused serialized OCR worker, and a private OS-temp model cache; automated runtime integration test with synthetic images passed, and no repository model artifact is produced. No real identity document was used.
- Phase 1 remains open. Later phases need real groups, real pilot evidence, and production operational measurements; they cannot be marked complete from code inspection alone.
