# PickAndSync standalone business goal — six gated phases

**Goal:** Make PickAndSync a trusted, focused group-trip coordination product, prove repeat use with real groups, and grow only after evidence of demand.

## Gate 0 — Required product changes

- [x] Backend and website support manual Aadhaar/PAN sides, driver licence sides, and host RC review with private storage, consent, admin MFA, audit trail, and retention cleanup.
- [x] Require at least three vehicle photos before RC approval/listing.
- [x] App-originated trip links have a distinct Android App Link route and website fallback; website shares remain website URLs.
- [x] Set the next Android release metadata above the installed production builds (version code 19; customer 1.1.3, host 1.2.3). This is config only; no build has started.
- [ ] Deploy Cloudflare route and valid Android `assetlinks.json` using the Play App Signing SHA-256 certificate. The certificate is now configured in the Worker vars, but is not live.
- [ ] Review all affected mobile screens with the owner; receive explicit approval before starting any Android build or Play submission.
- [ ] Complete qualified privacy/legal review of Aadhaar collection, masking, retention, and reviewer access before production KYC rollout, using the [production review checklist](./kyc-production-review-checklist.md).
- [ ] Verify document storage and deletion behavior against the production storage account, not only mocked tests.

## Phase 1 — Production and release reliability

- [ ] Merge the implementation PR only after review and gates above.
- [ ] Deploy website, backend, and share Worker; verify live health, migrations, short links, Android association file, and website fallback.
- [ ] Owner reviews affected Android screens, then separately authorizes a build; install and test app links on devices with and without the app.
- [ ] Verify KYC upload, restricted reviewer access, approval/rejection, deletion, retention job, and notifications with synthetic documents in staging.
- [ ] Record outages, crash-free sessions, response latency, and support incidents. Do not call the phase complete while a release or live check is pending.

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

- Share-link and manual-verification code is in open draft PR [#72](https://github.com/techzolotechnology/PackNSync1.0/pull/72). GitHub Actions passed for the app/config update; the latest documentation-only checklist update is awaiting CI.
- Worker tests pass 10/10 and `wrangler deploy --dry-run` succeeds with the public Play App Signing certificate fingerprint configured.
- Live `https://go.pickandsync.com/.well-known/assetlinks.json` returns `302` to the website root, and the app-share route also returns `302` to the root. Cloudflare sign-in is required to publish the Worker; deployment has not happened.
- ADB sees customer and host apps installed at Android version code 18 (customer 1.1.2; host 1.2.2). The customer app does not resolve `go.pickandsync.com` to the installed app yet. Both manifests now reserve version code 19 for the next build. No new build has been started; owner screen review and explicit build approval are required first.
- Manual verification code and UI exist, but production Aadhaar handling is gated on legal/privacy review and real storage/access/deletion verification.
- The reviewer handoff checklist is prepared at [kyc-production-review-checklist.md](./kyc-production-review-checklist.md); it records implementation facts and questions, not legal approval.
- Later phases need real groups, real pilot evidence, and production operational measurements. They cannot be marked complete from code inspection alone.
