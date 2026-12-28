# PickAndSync – broader application security review

Date: 28 December 2026
Review branch: `fix/security-full-app-review`
Base: `b167432597bc60a892fa89a0581063f2874e8a6a` (the already-published priority hardening branch). No merge, production deployment, real customer data, live payment, or production configuration change was performed for this review.

## Changes
- Dependency advisories: updated vulnerable direct and transitive packages across the monorepo, including backend, web, mobile build dependencies and Electron; aligned the backend container with the project's declared Node engine. The final npm lockfile audit reports zero known advisories at the time of review (including development dependencies). This is not a guarantee of absence of unknown vulnerabilities.
- Authentication and sessions: refresh-token rotation has unique IDs and conditional database writes; web and customer mobile refresh flows isolate stale responses from newer sessions and prevent parallel refresh races. Native customer requests avoid unintended cookie authentication. Secure token persistence is serialized.
- Realtime chat: validate message payloads, bound event rates and expire authenticated connections; recheck typing access and invalidate room membership when a user is removed or banned. Clients reconnect with current credentials.
- File uploads: verify image bytes, enforce dimensions/size, re-encode images to strip metadata, use private intermediate storage, clean rejected files, and limit multipart fields. Verification/OCR upload paths are bounded.
- Identity verification: disable simulated verification and automatic OCR approval in production, with explicit unsafe configuration rejected.
- Payment boundaries: validate Stripe intent currency/amount and associated trip; avoid exposing provider errors; restrict customer payment WebView navigation and unsafe protocols/mixed content. No live payment provider calls were made.
- Desktop: explicit renderer sandboxing and restrictive navigation for local and external URLs. SMTP: production TLS requirement and file/URL attachment access disabled.

## Local validation
- 49 selected backend/web/customer-mobile suites: **314 tests passed** (Vitest 5.1.2).
- Host mobile: **21 tests passed** across 2 suites.
- Desktop navigation policy: **2 tests passed**.
- Total across these independent runs: **337 passing tests**, with no failures in the selected suites.
- Disposable loopback PostgreSQL with synthetic accounts: actual Prisma schema and HTTP route regression checks passed for MFA role attenuation, private profile/vehicle/listing redaction, cookie-origin enforcement, and atomic TOTP/recovery-code updates. No real payment handler was invoked.
- Prisma client generation, frontend production build, and local Android JavaScript/Hermes bundle export for both Customer and Host passed. Electron builder CLI starts; an actual Windows installer was not built.
- Clean npm install and final dependency scan; no known npm advisory flags. The root test runner is explicitly installed to support the monorepo scripts.

## Release gates
This is a broad source-level review and focused automated verification, not an exhaustive penetration test or certification of the deployed application. Before releasing:
1. Validate on staging with actual configured authenticator, admin roles, customer and host sessions, cross-account access and realtime membership changes.
2. Run signed-device Android and iOS flows (login, refresh, deep links, upload, payment redirects); verify legitimate payment bank/UPI return flows with the provider sandbox. Confirm active Stripe currencies and Cashfree configuration.
3. Build and test the Windows Electron installer on Windows; verify intended domains and checkout navigation.
4. Validate actual production-origin, TLS/proxy, secrets, database permissions, storage access, backup/restore and deployment configuration separately. A public dependency scan cannot attest those settings.
5. Review dependency major-version upgrades and staging smoke tests before merging. Remaining application-specific or out-of-scope tests and workflows require separate execution.
