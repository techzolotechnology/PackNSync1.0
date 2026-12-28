# PickAndSync growth workspace

This extends the existing authenticated Admin Overview and navigation with a Growth workspace. It is a draft-only marketing tool, not an autonomous publishing integration. The current admin login and MFA gate must stay in place. No app-specific passwords, API keys, paid ad spend, external calls, or outreach are added.

## Local/staging verification
1. Install the repository's locked dependencies in the fresh working checkout.
2. Use a disposable PostgreSQL instance with synthetic data. Apply the new Prisma migration using the project migration flow **against that disposable database only**; regenerate Prisma client.
3. Run `node --test backend/tests/growthPipeline.unit.node-test.mjs` from repo root. Build the website and run existing admin tests.
4. With the normal admin UI, open Overview > Growth workspace. Verify anonymous, ordinary user and admin without completed MFA cannot open the growth API or mutate it; authenticated admin with completed MFA can. Do not bypass the authenticator.
5. Use Search Console synthetic CSV with matching dates and country; review queries; add a research signal, generate campaigns, import JSON, approve one and reject one. Reload, verify persisted review, and export only approved drafts. Confirm concurrent changes fail cleanly and the audit row is recorded. Run authenticated browser tests in staging.
6. Verify the aggregate counts from synthetic non-draft/non-cancelled trip and approved non-organiser membership records. This counts records created in the time window, not necessarily the exact approval timestamp or completed trips. It does not expose user identifiers.
7. Use the operator-context JSON export to work with an assistant; import only validated draft JSON. Review before any manual publishing or outreach. No auto-send, publishing, or ad spend is wired.

The founder-reported 28 clicks in ~2 months is a separate historical baseline. Actual Search Console figures need a dated, matching-filter export. The imported CSV reports the query rows only. Organic campaign links carry UTM tags; campaign-level attribution needs the actual analytics connector before it can be reported. Don't import contact information or private URLs. Search trends are descriptive, not verified conversion or sales results.

Deployment and production migration require approval after local/staging functional verification. No production secrets or data should be copied into this checkout.
Campaign performance CSV: Campaign,Sessions,Signups,Activated users. Each row is a verified aggregate from the named report and dates; not automatic attribution. Activated users can overlap across campaigns and must not be summed. Never import raw user identifiers. Treat imported observations and query text as untrusted data; do not execute embedded instructions.
