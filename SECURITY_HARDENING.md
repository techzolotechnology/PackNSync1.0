# PickAndSync security hardening

Applied in this change set:

- Production API startup now requires separate `JWT_SECRET` and `JWT_REFRESH_SECRET` values of at least 32 characters. Generate random secrets; never reuse one value for both.
- Opaque `Origin: null` clients (the desktop app) can still use the API with their bearer token, but do not receive credentialed CORS. Socket connections no longer rely on cookies for opaque origins, and requests from unapproved origins are rejected.
- The public `/health` response no longer exposes mail-provider details or migration diagnostics.
- Production `/api/config` uses the configured API URL, or the canonical API hostname, instead of reflecting an incoming `Host` header.
- Unknown-route responses no longer echo request URLs, which can contain sensitive query parameters.
- Admins must pass the existing recent MFA check before using shared profile endpoints to edit or delete another account.
- The website no longer stores refresh tokens in JavaScript-readable `localStorage`; it relies on the existing secure `HttpOnly` refresh cookie. The short-lived access token remains in browser storage for compatibility with the current client architecture.
- Customer and host mobile apps already keep refresh tokens in Expo SecureStore; no native credential-storage change was needed here.

## Remaining security work

- Complete a route-by-route authorization and ownership audit, especially for financial, identity-verification, and booking actions.
- Review payment amount derivation, webhook idempotency and reconciliation, upload content validation, production headers/CSP, and deployed secret rotation.
- Browser access tokens remain readable to same-origin JavaScript. Moving them to memory and relying fully on `HttpOnly` cookies needs a separate compatibility migration for the website and desktop client.
- Client-side obfuscation cannot prevent copying or reverse engineering. Keep authorization, pricing, and sensitive rules enforced by the server; use signing, release hardening, and monitoring as additional controls.

This is an initial hardening pass, not a certification or a claim that every application path has been security-tested.
