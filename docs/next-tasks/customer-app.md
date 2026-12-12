# PickAndSync Customer App: Next Tasks

Status date: 2026-12-12
Current feature branch: `feature/trip-readiness-rental-trust`  
Current implementation commit: `a873783`

This list covers the next work after adding private trip budget readiness to the website and Customer app. Complete items in priority order.

## P0 — Release the current feature safely

- [ ] Review and merge the feature branch through a pull request.
- [ ] Deploy the additive trip-readiness and `20261212120000_bilateral_inspections` Prisma migrations before enabling the new API routes and handover flow.
- [ ] Deploy the backend and website, then deliver the Customer app JavaScript update through a compatible EAS Update or a new Android build.
- [ ] Smoke-test with an organizer and approved members in a non-production/staging trip before the public rollout.

**Acceptance:** the readiness endpoint works after deployment; existing trip records and budgets remain unchanged; no readiness data is exposed to non-participants.

## P1 — Fix participant-only entry in the Customer app

- [x] Show “Check budget fit” only to the trip organizer and approved members. The trip list returns an access boolean and the Customer app hides the action for other users.
- [x] Refresh membership state after organizer approval and explain that a pending join must be refreshed before budget fit appears.
- [x] Give non-members a clear Join / Request pending step instead of exposing the participant-only endpoint error.

**Acceptance:** a non-member cannot submit or read readiness and sees a clear next step; an approved member can open and submit it.

## P1 — Add backend access and validation coverage

- [x] Add route/controller coverage for organizer and approved-member access, and rejection for pending, left, and unrelated users.
- [x] Cover whole-number amount bounds, response upsert, and trips without an estimate.
- [x] Verify aggregate counts use approved memberships only.
- [x] Verify the fit count stays hidden below three responses and appears at three, while only the requesting user’s ceiling is returned.

**Acceptance:** tests exercise the API boundary and prove no other member’s budget value is returned.

## P2 — Validate the traveler experience and measure demand

- [ ] Test the flow on a narrow Android device and a larger font scale: open a trip, enter/edit a limit, and read the aggregate without clipped controls.
- [ ] Check loading, offline, retry, and missing-estimate states.
- [x] Track aggregate-only readiness-open, response-saved, and successful-join events. No budget, trip, or user identifiers are included.
- [ ] Add a rental-detail-open event when a dedicated detail view exists; the current Customer app presents listings inline and has no separate detail screen.
- [ ] Pilot with a small Haryana/Delhi NCR group and record whether budget readiness changes join or rental intent.

**Environment follow-up:** Android device smoke testing is still pending because ADB is unavailable in this workspace; staging approval and a test device are needed for the pilot.

**Acceptance:** the flow is usable on a real phone, analytics contain no budget ceiling, and the pilot yields a decision to continue, adjust, or stop.

## Not included in this release

Automatic collection of trip payments or rental costs is not part of budget readiness. The current amount is a group-planning estimate, not a quote or guarantee.
