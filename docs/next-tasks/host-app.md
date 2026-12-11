# PickAndSync Host App: Next Tasks

Status date: 2026-12-11  
Current feature branch: `feature/trip-readiness-rental-trust`  
Current implementation commit: `a873783`

This list covers the next work after adding Host app review, confirmation, and dispute actions for existing vehicle inspection evidence.

## P0 — Release the current feature safely

- [ ] Review and merge the feature branch through a pull request.
- [ ] Deploy the shared backend and the additive trip-readiness migration before releasing the branch; the inspection review UI uses existing inspection endpoints and tables.
- [ ] Deliver the Host app JavaScript update through a compatible EAS Update or a new Android build.
- [ ] Run a staging booking with separate host and renter accounts. Confirm the host can see only evidence for their own booking.

**Acceptance:** paid-booking inspection evidence loads for its host, and unrelated accounts cannot read photos or submit responses.

## P1 — Let hosts record their side of the handover

- [ ] Extend the inspection model and API to store distinct renter and host evidence for each pickup/return stage. Today each stage has one immutable snapshot, so adding host capture directly would conflict with renter evidence.
- [ ] Keep the schema change additive and preserve the current report shape for existing bookings and previously recorded evidence.
- [ ] Add pickup and return evidence capture to the Host app using the six-view checklist already used by the Customer app.
- [ ] Include condition notes, optional odometer/fuel values, explicit consent, photo-size validation, and clear pending-review status.
- [ ] Let each party review the other party’s evidence and confirm or dispute it without overwriting either record.
- [ ] Keep the existing policy clear: confirmations and photos record reports; they do not decide liability, fees, refunds, or insurance claims.

**Acceptance:** each stage can retain both parties’ attributable, immutable evidence; old reports remain readable; both parties can review, confirm, or dispute without losing evidence.

## P1 — Keep inspection reports current and reliable

- [ ] Refresh the inspection report whenever a host opens it or taps a visible Refresh action. The current screen caches the first response and can show stale confirmations or photos.
- [ ] Show clear empty, loading, offline, expired-session, and image-load retry states.
- [ ] Verify private image requests continue to work after the Host session refreshes its access token.
- [ ] Test mixed old/new inspection records, including a booking with renter evidence already saved before host capture is released.
- [ ] Add tests for host ownership, renter/host confirmation, dispute validation, and protected evidence-image access.

**Acceptance:** after either party submits or confirms evidence, reopening or refreshing shows the latest server state; unauthorized image requests fail.

## P2 — Device pilot and operational signals

- [ ] Exercise pickup, return, confirmation, and dispute on a physical Android phone with a staging booking and synthetic evidence.
- [ ] Check camera/gallery permissions, rotation, small screens, large text, slow network, and interrupted uploads.
- [ ] Track privacy-safe events for inspection started, evidence submitted, both sides confirmed, and dispute opened. Do not include photo contents, plate numbers, renter names, or contact details in analytics.
- [ ] Pilot with a small number of hosts and review incomplete handovers and support reports before broad rollout.

**Acceptance:** a host can complete the handover flow on-device; evidence and image access remain private; pilot issues have owners and follow-up decisions.

## Not included in this release

Automated damage liability, wallet deductions, payout decisions, and insurance determinations remain out of scope. Keep these decisions in the existing human-review process.
