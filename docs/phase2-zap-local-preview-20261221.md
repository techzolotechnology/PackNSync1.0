# Phase 2 ZAP local preview findings — 21 December 2026

## Scope and method

- Used OWASP ZAP Core 2.17.1 from the official `zaproxy/zaproxy` GitHub release.
- Verified downloaded `ZAP_2.17.1_Core.zip` against the release asset SHA-256: `2701b3e6b2df74d6c68af6aa3a1bbe0185eb3ba56c304fd48e921c4beefa5070`.
- Scanned only the local production frontend build served by Vite Preview at `http://127.0.0.1:4173/`. The API was not running, and the browser-based frontend was not executed by ZAP's spider. No staging or production host was contacted.
- Used spider plus passive rules only. No active attack scan was run. ZAP discovered 99 local URLs; SPA fallback paths caused multiple copies of the same header finding.

## Findings

ZAP reported 472 alert instances, which reduce to six distinct alert types because the same HTML response was reachable through many client-side routes:

| ZAP risk | Finding | What this local result means |
| --- | --- | --- |
| Medium | Missing Anti-clickjacking Header | Vite Preview did not attach an HTTP `X-Frame-Options` header. The production host's response was not tested. The current HTML CSP is a meta policy, which cannot enforce `frame-ancestors`. |
| Medium | CSP: Failure to Define Directive with No Fallback | The HTML meta CSP leaves directives without an applicable fallback. Review the effective production response policy before changing it. |
| Medium | CSP: `style-src` allows `unsafe-inline` | Present in the current HTML policy. Removing it safely needs an inline-style inventory and likely app changes; a blind removal can break rendered UI. |
| Medium | Sub Resource Integrity Attribute Missing | Bundled same-origin scripts/styles have no integrity attribute. This is a supply-chain hardening opportunity, not evidence that an attacker can alter those local assets. |
| Low | `X-Content-Type-Options` Header Missing | Vite Preview did not emit `nosniff`; production response headers remain unknown. |
| Informational | Modern Web Application | Informational framework/SPA classification, not a vulnerability. |

The alert totals are not six independent vulnerabilities per route: 77 repeated HTML-route alerts each were generated for several response-level rules, plus repeated asset and static-file observations.

## Decision and follow-up

- Android manifest review found `android.permission.SYSTEM_ALERT_WINDOW` in both installed QA packages. Neither app source calls an overlay API. Added Expo `android.blockedPermissions` entries for both apps and a config check (`node scripts/check-android-permissions.mjs`). The current installed APKs still contain the permission; a new native build and merged-manifest inspection are required to verify removal. That build is held for the user's required screen review and explicit approval.
- MobSF CLI was not run: Docker is unavailable, and installing the official `mobsfscan` source scanner in a temporary Python 3.12 environment stalled while downloading its pinned Semgrep engine from PyPI. No MobSF scan result is claimed.
- Do not patch production security headers from this preview-only result. The GitHub Pages deployment path and current Vite preview do not demonstrate the headers sent by the live site, so a local finding cannot establish production exposure.
- Next required evidence is an authorized ZAP passive/baseline scan against an owned staging hostname and a direct check of that staging origin's response headers. The repository's staging target guard must remain enabled. No staging hostname was available during this run.
- MobSF review of current Android packages, complete API route-by-role coverage, and the Phase 1 KYC/link/release gates also remain open. This scan does not complete Phase 2 and is not an independent penetration-test certification.

