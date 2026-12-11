# PickAndSync Customer App: Next Tasks

Status date: 2026-12-11  
Current feature branch: `feature/trip-readiness-rental-trust`  
Current implementation commit: `a873783`

This list covers the next work after adding private trip budget readiness to the website and Customer app. Complete items in priority order.

## P0 — Release the current feature safely

- [ ] Review and merge the feature branch through a pull request.
- [ ] Deploy the additive `trip_budget_readiness` Prisma migration before enabling the new API routes.
- [ ] Deploy the backend and website, then deliver the Customer app JavaScript update through a compatible EAS Update or a new Android build.
- [ ] Smoke-test with an organizer and approved members in a non-production/staging trip before the public rollout.

**Acceptance:** the readiness endpoint works after deployment; existing trip records and budgets remain unchanged; no readiness data is exposed to non-participants.

## P1 — Fix participant-only entry in the Customer app

- [ ] Show “Check budget fit” only to the trip organizer and approved members. The current trip-card list shows it to any signed-in user, while the API correctly rejects non-participants.
- [ ] Refresh the trip’s membership state after a join request is approved so the action appears without a confusing error.
- [ ] Give users who are not yet members a clear join/request explanation instead of an endpoint error.

**Acceptance:** a non-member cannot submit or read readiness and sees a clear next step; an approved member can open and submit it.

## P1 — Add backend access and validation coverage

- [ ] Add route/controller tests for organizer and approved-member access, and rejection for pending, left, and unrelated users.
- [ ] Cover whole-number amount bounds, updating an existing response, and trips without a per-person estimate.
- [ ] Verify that readiness from users who are no longer approved does not count toward the group summary.
- [ ] Verify the group fit count stays hidden below three approved responses and appears at three, while each person can see only their own ceiling.

**Acceptance:** tests exercise the API boundary and prove no other member’s budget value is returned.

## P2 — Validate the traveler experience and measure demand

- [ ] Test the flow on a narrow Android device and a larger font scale: open a trip, enter/edit a limit, and read the aggregate without clipped controls.
- [ ] Check loading, offline, retry, and missing-estimate states.
- [ ] Track only privacy-safe funnel events: readiness opened, response saved, join completed, and rental detail opened. Do not send individual budget amounts to analytics.
- [ ] Pilot with a small Haryana/Delhi NCR group and record whether budget readiness changes join or rental intent.

**Acceptance:** the flow is usable on a real phone, analytics contain no budget ceiling, and the pilot yields a decision to continue, adjust, or stop.

## Not included in this release

Automatic collection of trip payments or rental costs is not part of budget readiness. The current amount is a group-planning estimate, not a quote or guarantee.
