# PickAndSync standalone business goal — six gated phases

**Goal:** Make PickAndSync a trusted, focused group-trip coordination product, prove repeat use with real groups, and grow only after evidence of demand.

**Current status:** Phase 1 remains active. The proposed KYC changes are in open draft PR [#72](https://github.com/techzolotechnology/PackNSync1.0/pull/72) and are not live. The separate share Worker is deployed and currently passes its live route checks.

## Gate 0 — Required product changes

- [x] Backend and website support manual Aadhaar/PAN sides, driver licence sides, and host RC review with private storage, consent, admin MFA, audit trail, and retention cleanup.
- [x] Require at least three vehicle photos before RC approval/listing.
- [x] App-originated trip links have a distinct Android App Link route and website fallback; website shares remain website URLs.
- [x] Set the next Android release metadata above the installed production builds (version code 19; customer 1.1.3, host 1.2.3). Test-signed QA APKs are prepared with separate `.phaseone` package names; installation and screen review are still pending because ADB currently detects no device.
- [x] Deploy Cloudflare route and Android `assetlinks.json` using the configured Play App Signing SHA-256 certificate. The live association and redirect checks pass. Device association with a Play-signed release remains unverified.
- [ ] Owner review of affected Android screens is incomplete. Show the actual screens and obtain separate build approval before any Play submission.
- [ ] Complete qualified privacy/legal review of Aadhaar collection, masking, retention, and reviewer access before production KYC rollout, using the [production review checklist](./kyc-production-review-checklist.md).
- [ ] Verify document storage and deletion behavior against the production storage account, not only mocked tests.
- [x] Add in-app document capture/upload and review status for supported document types in the signed-in customer and host apps. Aadhaar masking editor is now wired into both app screens and server-side masking is applied before private storage; Android device upload with synthetic documents remains unverified and production collection remains gated.
- [x] Make admin document decisions durable before deleting private images. Reviewed images cannot be fetched through the reviewer endpoint, and failed deletions retain references for scheduled retry. Backend suite passes 308 tests; production storage and deletion still need direct verification.

## Phase 1 — Production and release reliability

- [ ] Merge the implementation PR only after review and gates above.
- [ ] Deploy the PR's website/backend changes after review and legal gate; verify production migrations and KYC behavior. The existing website/API health endpoints and separately deployed share Worker are currently healthy, with live link/fallback checks passing.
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

- Share-link and manual-verification implementation is in open draft PR [#72](https://github.com/techzolotechnology/PackNSync1.0/pull/72), head `b0c6f608b8b7ec331bc1288b87092aa00ac9db07`. GitHub Actions run 303 passed, including the Linux frontend build, app checks, host Android bundle, and PostgreSQL-backed synthetic manual-review and trip-link integration tests.
- Rechecked live on 20 Dec: `https://api.pickandsync.com/health`, `/health/ready`, `/api/trips?limit=1`, and `https://pickandsync.com/` returned HTTP 200. The Cloudflare share Worker passed all eight live checks, including `assetlinks.json`, browser fallback and Android intent. The app-aware route is live; actual Android app opening remains unverified.
- Live share-link verification rerun on 20 Dec 2026: all eight checks passed against a currently public trip, covering API-generated website/app links, Android intent fallback, browser fallback, website-originated share behavior and the Play app association file. This verifies the live redirect configuration and certificate association response, not that Android opens the installed Play-signed app; a connected device remains necessary for that check.
- Earlier in this session ADB detected a Motorola Edge 60 Fusion on Android 17 and QA customer package `com.packandsync.app.phaseone` at version code 19 (1.1.3). Android reported domain state `1024` for `go.pickandsync.com`; a read-only intent query resolved to Chrome. The QA-suffixed package is not the production package in `assetlinks.json`, so this does not verify a Play-signed app link. Current ADB enumeration shows no connected phone, so device QA remains pending. The customer QA APK built successfully from the short-path worktree as `com.packandsync.app.phaseone` version 1.1.3 and is signed with the Android debug certificate; it is not a production/Play build. The host QA APK has now built successfully from a physical short-path copy with ARM64-only native libraries. Both QA APKs are signed with the Android debug certificate and use package IDs `com.packandsync.app.phaseone` (1.1.3) and `com.pickandsync.host.phaseone` (1.2.3), version code 19. They are available in `C:/Users/hp/Downloads/PickAndSync-Phase1-QA/`. They are not production/Play builds. ADB still lists no connected phone; neither has been installed or reviewed on-device. No Play submission is authorized.
- Latest checks: local backend 307/307, frontend 17/17, customer app 7/7 and host app 21/21; clean `npm ci`, frontend production build, customer/host web exports, host lint, Android JS exports and `git diff --check` passed. GitHub CI also passed app checks, host Android bundle and both PostgreSQL-backed integration scripts. Frontend lint has 12 existing warnings and no errors. These checks do not replace authenticated UI, device-upload, production storage or Play-signed app-link checks.
- Manual verification code and UI exist. The browser Aadhaar editor exports a separate JPEG and samples its black masks; the API requires mask geometry, reapplies opaque masks, then checks a bounded lossless image for QR codes and OCR-visible 12-digit sequences before private storage. The backend suite covers synthetic cases, and a separate local OCR smoke check recognized a synthetic test number without printing the number. Detection is only a backstop; OCR can miss sensitive content. Authenticated browser use with synthetic documents and production storage/access/deletion remain untested. Native Aadhaar masking is implemented in both apps but device upload is unverified. Production Aadhaar handling remains gated on qualified privacy/legal review and storage evidence; the [KYC checklist](./kyc-production-review-checklist.md) is not legal approval.

### Evidence refresh — 20 December 2026

- After the owner reported reconnecting and unlocking the phone, `adb devices -l` still returned no devices and Windows listed no Motorola/Android/ADB device. The QA APKs remain uninstalled; affected app screens and authenticated upload have not been reviewed on-device.
- PR #72 remains open and draft at head `e48cebd39e8a83079f8aeaccf85b6104057186c8`. The latest code-changing commit `1d4e21f` has passing CI run 305; `e48cebd` only updates the review checklist and passed `git diff --check`.
- UIDAI's current published regulations require an OVSE to verify UIDAI's digital signature in the secure QR before accepting Aadhaar as proof of identity. The current manual masked-image review does not verify that signature. The production checklist now records this risk and requires counsel to determine the applicable route; production Aadhaar collection stays gated. See [UIDAI's current regulations](https://uidai.gov.in/images/The_Aadhaar_Authentication_and_Offline_Verifications_Regulations_2021-_Clean_copy-30122025.pdf) and [January 2026 offline verification handbook](https://www.uidai.gov.in/images/OVSE_Playbook.pdf).
- New KYC/RC requests now use in-memory multipart handling: the backend masks/checks Aadhaar before streaming the processed image to private storage and clears source/output buffers. Native app originals are still transmitted to the backend over HTTPS before masking. UI notices and the privacy policy now say so accurately; client-side native masking remains a data-minimization improvement to evaluate.
- Phase 1 remains open. Outstanding gates: owner screen review and separate build approval, Android device/link QA, qualified privacy/legal route approval, and production-storage synthetic upload/access/deletion evidence. No Play submission or production KYC rollout has occurred.
- Backend and frontend production dependency audits report zero vulnerabilities. Electron, Electron Builder, Vite and Vitest were upgraded; the tar dependency used by Electron packaging and node-gyp is resolved to 8.1.10, eliminating the high advisory. The complete workspace audit still reports 17 moderate advisories in development/build dependencies, including Electron packaging, Expo fingerprint and ESLint tooling. These remain an unclosed release-engineering gate.
- Aadhaar scan now uses a bundled English language model, a reused serialized OCR worker, and a private OS-temp model cache; automated runtime integration test with synthetic images passed, and no repository model artifact is produced. No real identity document was used.
- Phase 1 remains open. Later phases need real groups, real pilot evidence, and production operational measurements; they cannot be marked complete from code inspection alone.

### Evidence refresh — 20 December 2026 (latest)

- PR #72 remains open and draft at head `60a027d92d4aeadf639364bc4c5a5464b42a6592`. Both `Owned inspections · PostgreSQL and HTTP` and `Install · Lint · Build` pass on this revision. The Cloudinary streaming-upload fixture was corrected; the PostgreSQL-backed synthetic manual-review and trip-link integration scripts pass locally against a disposable database.
- A public-trip privacy audit found that trip detail responses exposed pending/rejected membership records to visitors. The endpoint now returns approved members plus the viewer's own request, and retains all request states only for organizers/admins. Six controller tests cover visitor, invitee, requester, organizer, and admin access; the backend suite passes 312 tests.
- A storage-failure audit found that an image could become an untracked private Cloudinary object if its database write and immediate deletion both failed. A durable opaque cleanup reservation is now created before upload and removed atomically with the verification row; failed commits retain the reservation for retry. Synthetic tests cover the failure and abandoned-upload cutoff. The migration/schema validate, and the backend suite now passes 315 tests.
- Rechecked the live API health and readiness endpoints and website root: all returned HTTP 200. The live trip-link checker passed all 8 assertions for API/website links, Android intent fallback, browser fallback, and Play association metadata. This does not prove the app opens on a physical device.
- After the owner reported reconnecting and unlocking the Motorola, `adb devices -l` still returned no devices. Windows PnP also reported no present Motorola/Android/ADB device. The QA APKs exist in `C:/Users/hp/Downloads/PickAndSync-Phase1-QA/`, but neither has been installed or reviewed on-device in this check. No Play submission is authorized.
- The production KYC path remains unverified: no synthetic upload, reviewer access, provider deletion, retention cleanup, or production database/storage exercise has been run. Do not enable collection until qualified legal/privacy review chooses an Aadhaar-compliant path and the owner approves the exact notices and flow.
- PR #72 contains the proposed KYC/frontend/backend changes and is not merged or deployed. The live website/API checks above describe the currently deployed service only; they are not evidence that the proposed KYC behavior is live.
- Durable orphan cleanup was pushed in `f12a6c00ed21c47010654f80e5a360e58a914dfa`: every private Cloudinary upload now has a database cleanup reservation before network upload, and the verification record plus reservation handoff are atomic. Failed immediate deletes remain queued for retry; interrupted uploads older than one hour are swept. Local focused KYC/retention tests pass (19), the full backend suite passes (315), root Vitest passes (353), Prisma schema validation passes, and fresh PostgreSQL migration/integration scripts pass. GitHub CI passed both jobs on this commit. CI reported a Node 20 deprecation warning and a non-fatal git exit-128 annotation in the integration job; no check failed.
- Rechecked after the owner said the phone was connected and unlocked: `adb devices -l` still lists no device. Physical app screen, native capture/upload, and installed-app deep-link checks remain unverified.
- Virtual-device QA update — 20 December 2026: installed Android SDK emulator, API 36 Google APIs x86_64 system image and JDK 17; created and booted a Pixel 7 AVD at 1080×2400. Installed both existing QA APKs. Customer QA app launched and rendered its guest home/offer UI; the screenshot is at `C:/Users/hp/AppData/Local/Temp/pns-customer-home-avd.png`. Host QA app crashes on the x86_64 AVD during React Native startup with `couldn't find DSO to load: libreactnative.so`. APK inspection confirms the customer APK includes x86_64 native libraries while the host QA APK contains only `arm64-v8a`; this is an emulator/QA artifact architecture mismatch and does not establish a failure on ARM64 phones. An ARM64 AVD cannot run on this x86_64 host. Host virtual-device screen QA therefore remains open pending a compatible QA artifact; follow the repo's screen-preview and per-build approval requirement before producing it.
- Virtual-device and preview refresh — 20 December 2026: the Pixel 7 AVD is online as `emulator-5554` (Android 16, x86_64). Rechecked the live share flow against a public trip: all eight assertions passed, including API-generated app link, intent fallback, website fallback, and the Play app association response. Customer mobile tests pass 7/7; focused backend share and verification tests pass 27/27. Synthetic phone-size previews cover customer Home, Trips, quick/trip expense splitting, Bookings, Wallet, Rentals, Map, sign-in/OTP, Account, and Verification. Captured native customer Home, Trips, Rent, Map, Bookings, and Wallet baselines at `C:/Users/hp/AppData/Local/Temp/pns-customer-six-tabs-before.png`. All six show status-bar icons over the brand header; bottom-navigation labels overlap the Android gesture area. The Map tab remained on its loading spinner for at least five seconds; Android logs also report a WebView renderer crash, though the release-device impact is unknown. The local safe-area fix passes mobile tests but still needs emulator verification. No customer QA APK was built because explicit approval is pending after screen review. The host QA APK is installed as `com.pickandsync.host.phaseone` version 1.2.3, but launch on this x86_64 AVD crashes before rendering with `couldn't find DSO to load: libreactnative.so`; the installed APK lacks x86_64 React Native libraries. A host-only EAS `emulator` profile now requests ARM64 and x86_64 libraries; EAS JSON schema validation and profile resolution pass, but the build artifact remains unverified and host screen QA still needs owner review/approval before building. No Play submission was made. Phase 1 remains open.

### Latest virtual-device and code review — 20 December 2026

- User preference recorded: use an Android virtual device for future device testing. ADB currently sees Pixel 7 AVD `emulator-5554`; no physical-device test is required for this phase.
- Customer safe-area and map-renderer fallback changes are local and unbuilt. Existing customer and host QA apps remain on the AVD; the customer screen baseline still documents the overlap and map spinner. No native APK was produced because the goal requires the owner to review all affected screens before approving a build.
- KYC review confirmed admin routes require authentication and admin MFA; private document retrieval and approve/reject actions require recent MFA. Review-list responses are already `private, no-store`. Uploads are limited to one 6 MB image, image bytes are sanitized, Aadhaar masks are reapplied and checked before authenticated private storage, and raw buffers are cleared. Mocked tests do not prove production storage/deletion behavior.
- Added a forward migration `20261220130000_manual_review_rejection_copy` so legacy rejected Aadhaar/DL submissions no longer show the obsolete Cashfree Secure ID instruction. Historical migrations were left unchanged.
- Current checks: backend 315/315; customer 7/7; host 21/21. Customer Expo web export passed. Frontend lint has 0 errors and 12 existing warnings. `git diff --check` passed. Prisma CLI validation needs placeholder `DATABASE_URL` and `DIRECT_URL` values because this local shell has no database environment configured; no database connection or migration execution was attempted. Phase 1 remains open pending screen review/build approval, legal/privacy review, production storage exercise, and Play-signed app-link testing.
