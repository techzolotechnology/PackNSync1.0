# PickAndSync Host App: Next Tasks

Status date: 2026-12-12
Current feature branch: `feature/trip-readiness-rental-trust`  
Current implementation: feature branch changes pending verification and PR

This list covers the next work after adding Host app review, confirmation, and dispute actions for existing vehicle inspection evidence.

## P0 — Release the current feature safely

- [ ] Review and merge the feature branch through a pull request.
- [ ] Deploy the shared backend and additive `20261212120000_bilateral_inspections` migration before releasing the branch.
- [ ] Deliver the Host app JavaScript update through a compatible EAS Update or a new Android build.
- [ ] Run a staging booking with separate host and renter accounts. Confirm the host can see only evidence for their own booking.

**Acceptance:** paid-booking inspection evidence loads for its host, and unrelated accounts cannot read photos or submit responses.

## P1 — Let hosts record their side of the handover

- [x] Extend the inspection model and API to store distinct renter and host evidence for each pickup/return stage.
- [x] Keep the schema additive and preserve the legacy report fields so existing bookings remain readable.
- [x] Add Host pickup and return evidence capture using the same six-view checklist.
- [x] Include condition notes, optional odometer/fuel values, explicit consent, compressed-photo limits, and pending-review status.
- [x] Let each party review and confirm the other party’s evidence or dispute it without overwriting either report.
- [x] Keep photos and acknowledgements as records for human review; they do not decide liability, fees, refunds, or insurance claims.

**Acceptance:** each stage can retain both parties’ attributable, immutable evidence; old reports remain readable; both parties can review, confirm, or dispute without losing evidence.

## P1 — Keep inspection reports current and reliable

- [x] Load the inspection report each time the Host opens it and provide an explicit Refresh action.
- [x] Show empty/loading/error/session and private-image retry states.
- [x] Use the Host API client’s refreshed authorization headers for protected photo requests.
- [x] Test mixed legacy/new inspection records, including saved renter evidence before host capture.
- [x] Add tests for party ownership, cross-confirmation, disputes, and protected evidence-image access.

**Acceptance:** after either party submits or confirms evidence, reopening or refreshing shows the latest server state; unauthorized image requests fail.

## P2 — Device pilot and operational signals

- [ ] Exercise pickup, return, confirmation, and dispute on a physical Android phone with a staging booking and synthetic evidence.
- [ ] Check camera/gallery permissions, rotation, small screens, large text, slow network, and interrupted uploads.
- [x] Track aggregate-only inspection-started, evidence-submitted, both-sides-confirmed, and dispute-opened events. Keep evidence and personal details out of analytics.
- [ ] Pilot with a small number of hosts and review incomplete handovers and support reports before broad rollout.

**Acceptance:** a host can complete the handover flow on-device; evidence and image access remain private; pilot issues have owners and follow-up decisions.

**Environment follow-up:** ADB is not installed/available in this workspace, so the physical Android pilot remains pending. The additive `20261212120000_bilateral_inspections` migration also needs to deploy before the feature can run against production data.

## Not included in this release

Automated damage liability, wallet deductions, payout decisions, and insurance determinations remain out of scope. Keep these decisions in the existing human-review process.
