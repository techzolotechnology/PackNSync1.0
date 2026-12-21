# PickAndSync security scanner guide

This guide records how to use MobSF, ZAP, and SafeLine with the current deployment. A scan or WAF is one layer of defense; it does not replace authorization checks, secure configuration, or a review of findings.

## OWASP ZAP

`.github/workflows/security-zap-baseline.yml` is manual-only. Supply an HTTPS URL on `staging.pickandsync.com` or one of its subdomains. The workflow rejects production and unrelated hosts before starting ZAP. It performs a passive baseline crawl, not an active attack scan. Findings are uploaded as the `pickandsync-zap-baseline` workflow artifact and do not automatically block deployment or create issues. Review each finding before changing the ZAP rules. Run it only when that staging target is owned by PickAndSync and contains no production data.

The workflow is unauthenticated and covers only pages reachable by the baseline crawler. It does not test the API's full route matrix, authenticated roles, or active injection behavior. For those checks, use an isolated staging environment and synthetic test accounts; never place real user data or production credentials in scan artifacts.

## MobSF (Mobile Security Framework)

Run MobSF locally against the signed release APKs for both Customer and Host apps. The repository currently has no verified current release APK for both apps, and this workstation has no Docker runtime, so no MobSF scan is claimed as complete.

1. Install Docker Desktop, then follow the [official MobSF Docker instructions](https://github.com/MobSF/docs/blob/master/running_mobsf_docker.md).
2. Keep the MobSF web interface bound to `127.0.0.1` or a private network. Do not expose it publicly with its default setup.
3. Build/download the exact APKs distributed to testers, verify their package IDs (`com.packandsync.app` and `com.pickandsync.host`), and upload each APK separately.
4. Review manifest permissions, exported components, cleartext traffic, embedded endpoints/secrets, signing details, and code findings. Confirm findings against source before treating them as vulnerabilities.
5. Retain reports privately; APKs and reports may contain proprietary code or security details. Never upload signing keys, credentials, or production data.

Repeat the scan whenever a release build changes. MobSF static analysis does not test server-side authorization or prove that the app is secure at runtime.

## SafeLine WAF

SafeLine is a self-hosted reverse proxy/WAF. PickAndSync currently serves the website from GitHub Pages and the API from Render. Adding SafeLine therefore requires a separately managed server and a planned network/DNS cutover; adding a compose file alone would not protect either origin. No production DNS or traffic routing was changed by this work.

Before a cutover:

1. Provision and patch a dedicated VPS with Docker and a supported SafeLine release. Restrict its management console to administrators and keep it off the public internet where possible.
2. Configure and test a staging hostname first. Verify TLS, correct upstream host/SNI, HTTPS redirects, API request sizes, WebSocket/Socket.IO upgrades, Cashfree callbacks, file uploads, health checks, and rate limits.
3. Monitor false positives and logs with synthetic accounts. Ensure the origin cannot be accessed around the WAF, or document the residual bypass risk.
4. Back up current DNS and proxy settings, define a rollback, then change DNS only after the staging checks pass and an administrator can monitor the cutover.

The two origins have different hosting constraints. Confirm the chosen SafeLine topology supports GitHub Pages as an upstream before routing the website through it; if it does not, move the website to a WAF-compatible origin or protect only the API and state that scope explicitly.

## Official projects

- [MobSF](https://github.com/MobSF/Mobile-Security-Framework-MobSF) and [MobSF Docker guide](https://github.com/MobSF/docs/blob/master/running_mobsf_docker.md)
- [ZAP Baseline GitHub Action](https://github.com/zaproxy/action-baseline) (pinned to v0.15.0 commit SHA in the workflow)
- [SafeLine WAF](https://github.com/chaitin/safeline)
