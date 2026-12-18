# PickAndSync standalone business goal — six gated phases

**Goal:** Make PickAndSync a trusted, focused group-trip coordination product, prove repeat use with real groups, and grow only after evidence of demand.

## Gate 0 — Required product changes

- [x] Backend and website support manual Aadhaar/PAN sides, driver licence sides, and host RC review with private storage, consent, admin MFA, audit trail, and retention cleanup.
- [x] Require at least three vehicle photos before RC approval/listing.
- [x] App-originated trip links have a distinct Android App Link route and website fallback; website shares remain website URLs.
- [x] Set the next Android release metadata above the installed production builds (version code 19; customer 1.1.3, host 1.2.3). Both test-signed APKs installed alongside production on the Motorola with separate .phaseone package names.
- [x] Deploy Cloudflare route and Android `assetlinks.json` using the configured Play App Signing SHA-256 certificate. The live association and redirect checks pass. Device association with a Play-signed release remains unverified.
- [ ] Review affected screens with the owner before any release build or Play submission. The current approval covers local QA only.
- [ ] Complete qualified privacy/legal review of Aadhaar collection, masking, retention, and reviewer access before production KYC rollout, using the [production review checklist](./kyc-production-review-checklist.md).
- [ ] Verify document storage and deletion behavior against the production storage account, not only mocked tests.
- [x] Add in-app document capture/upload and review status for signed-in customer and host apps, using their own sessions. Customer and host web exports pass; host lint and tests pass. Phone submission with synthetic documents remains unverified while ADB shows no connected device.
- [x] Make admin document decisions durable before deleting private images. Reviewed images cannot be fetched through the reviewer endpoint, and failed deletions retain references for scheduled retry. Backend suite passes 293/293; production storage and deletion still need direct verification.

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

## Current evidence and limits (17 Dec 2026)

- Share-link and manual-verification code is in open draft PR [#72](https://github.com/techzolotechnology/PackNSync1.0/pull/72), head `7b0fb2aa764257bb766822f6fc1a396f54e3886b`. Both GitHub Actions checks passed on this revision; the PR is not merged and has not been deployed.
- Local customer deep-link tests pass 5/5, including malformed URL encoding. Backend verification controller, admin review, verification state, and retention tests pass 15/15. Worker tests pass 10/10 and `wrangler deploy --dry-run` succeeds with the public Play App Signing certificate fingerprint configured.
- Rechecked live: `https://go.pickandsync.com/.well-known/assetlinks.json` and `https://go.pickandsync.com/a/t/phase1-live-probe` both return `302` to `https://pickandsync.com/`; the Android association file and app-aware route are therefore not live. Cloudflare authentication is required to publish the Worker. `https://api.pickandsync.com/health` timed out in this check; this is not evidence that the API is healthy or down.
- ADB currently reports no connected devices. Earlier inspection found customer and host apps installed at Android version code 18 (customer 1.1.2; host 1.2.2), but app-link behavior cannot be retested while disconnected. Both manifests reserve version code 19. No new build has been started; owner screen review and explicit build approval are required first.
- Manual verification code and UI exist, but production Aadhaar handling is gated on qualified legal/privacy review and real storage/access/deletion verification using synthetic documents. The reviewer handoff checklist at [kyc-production-review-checklist.md](./kyc-production-review-checklist.md) records implementation facts and questions, not legal approval.
- Phase 1 remains open. Later phases need real groups, real pilot evidence, and production operational measurements; they cannot be marked complete from code inspection alone.
