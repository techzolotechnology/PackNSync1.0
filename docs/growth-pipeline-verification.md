# Growth workspace verification

**Date:** 2026-12-28
**Base:** main at a148655 (2026-12-22).
**Branch:** feature/admin-growth-pipeline.
**Scope:** Only the new marketing/admin growth module; no production deploy, external outreach, ad spend or live data.

## Verified locally

- 10 Node unit tests passed: CSV quoting, window/filter and count validation, duplicate imports, separate historical baseline, ranking, tag generation, forced draft import, approval/rejection, common contact-detail rejection, safe repeat generation, unknown action rejection, aggregate campaign import.
- 5 growth HTTP tests passed with synthetic JWTs, the existing real admin role/MFA middleware and mocked Prisma. Three existing shared-profile admin MFA tests also passed. This verifies normal access-control requirements for the new marketing endpoints, not a full application security audit.
- Fresh disposable PostgreSQL: applied the growth workspace migration SQL, saved JSON state, checked revision guarding, ran real activation aggregate query with overlapping organisers/members and excluded draft/cancelled/pending records.
- Fresh disposable PostgreSQL + real Prisma + Express HTTP: validated the complete local marketing route with synthetic accounts, unauthorized user rejection, missing MFA rejection, two distinct activated users from synthetic records, persistence across reads, draft approval, stale revision conflict, and two real audit records.
- Prisma schema validation passed. Prisma Client generation passed. Vite production build passed. Git diff whitespace check passed.
- Only synthetic test data and a loopback database were used; the disposable servers were stopped. Existing database and original checkout were not touched.

## Still required before production
- Run the actual admin screen in an authorised staging browser and complete the real authenticator flow (browser connection timed out when attempting the isolated synthetic UI fixture). Verify overview button, dashboard interaction, mobile layout, and live permission configuration. No browser verification is being claimed.
- Check production configuration retains MFA, verify deployment environment and perform migration in staging before approval to deploy. No production migration, push or deployment occurred.
- Connect or import correctly scoped Search Console/analytics reports. Campaign stats are manual aggregate imports and not automatic attribution. No live analytics/AI API is wired; operator export/import is the controlled assistant workflow.
- Review existing dependency warnings separately; the current lockfile was not upgraded. No comprehensive dependency or application security audit is claimed.
