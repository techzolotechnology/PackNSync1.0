# Phase 1 Pixel 7 AVD QA

Date: 2026-12-23

## Environment

- Android virtual device: `Pixel_7_API_36` (Android 16, emulator-5554)
- No physical-device testing was used.
- No Play Console submission or production rollout was performed.

## Customer app

- Debug APK built from the current QA branch and installed: `com.packandsync.app`, version `1.1.2` (version code 20).
- First launch appeared blank because Metro was not running. After starting the local Expo dev server and forwarding port 8081, the app rendered successfully.
- Captured home screen: `artifacts/phase1-qa/customer-pixel7.png`.
- Visible home content includes the Trip Pakki Hai entry and the existing bottom navigation.
- React Native emitted deprecation warnings for `SafeAreaView` and `ImageBackground`; no fatal JS or Android exception appeared during this startup capture.
- This verifies a development-client startup and home screen only. It does not verify authenticated flows, trip links across installed apps, KYC uploads, or production API behavior on-device.

## Host app

- Host debug APK built and installed: `com.pickandsync.host`, version `1.2.2` (version code 20), package `targetSdk 36`. The installed APK was confirmed with `aapt` and `adb pm path`.
- The native build initially failed because Ninja mirrored an overlong Windows source path for `react-native-safe-area-context`. A temporary short-path junction for that dependency allowed CMake/Ninja to compile; the original dependency directory was restored after the build. No app or Gradle configuration was changed to work around it.
- Host startup rendered the current sign-in screen on the AVD without a fatal runtime exception after restoring the normal dependency path.
- The first keyboard capture showed the focused email field covered by the Android keyboard. `AuthScreen` now uses Android `KeyboardAvoidingView` height behavior. Retest showed the email field and caret remain visible and accept typed text with the keyboard open. No OTP was requested or sent.
- Captures: `artifacts/phase1-qa/host-pixel7.png`, `artifacts/phase1-qa/host-pixel7-keyboard-input.png`, `artifacts/phase1-qa/host-pixel7-rebuilt.png`, and `artifacts/phase1-qa/host-pixel7-keyboard-rebuilt.png`.
- Host Expo web export also completed. This is secondary to, and not a replacement for, the native AVD check.
- After the JavaScript keyboard adjustment, the first Gradle retry ran out of space on C: (0 bytes free). Redirecting Gradle cache and temporary files to D: and explicitly setting the Android SDK path resolved the build blocker. `:app:assembleDebug` then passed for both `arm64-v8a` and the AVD's `x86_64` ABI. The x86_64 APK was installed and launched on the Pixel AVD; `Running "main"` appeared with no fatal exception in the captured log window. A rebuilt screenshot confirms the email field stays visible while the keyboard is open and accepts synthetic text.

## Android share-link association

- The installed customer app declares and the AVD reports verified association for `go.pickandsync.com`; the app's manifest path prefix is `/a/t/`.
- An explicit Android VIEW intent for a synthetic `/a/t/<id>` link launched `com.packandsync.app` and rendered the Trip Invite screen. The fake ID correctly displayed “Trip not found”; no real trip data was used. Capture: `artifacts/phase1-qa/customer-trip-invite-link.png`.
- Read-only production Worker checks returned 302 for a website `/t/<id>` link to `https://pickandsync.com/trips/<id>`, and returned an Android `intent://` URL for `/a/t/<id>` with the same website URL encoded as `browser_fallback_url`.
- The AVD's user selection currently marks the verified domain as disabled, so automatic implicit Android dispatch and fallback through an actual no-app-installed browser flow have not been proven end to end. Do not count the full link requirement complete based on manifest, explicit intent, or Worker response alone.

## Security / Phase 2 readiness

- Phase 2 test design is recorded in `docs/PHASE-2-READINESS.md`, including SQL injection-shaped inputs, ID/URL tampering, authorization/IDOR, XSS, CSRF, rate limits, payload/resource abuse, and isolated staging-only ZAP checks.
- Existing backend automated suite was previously recorded at 322 passing tests across 54 files; those tests are not a substitute for authenticated AVD or staging DAST coverage.
- Rerun on 2026-12-23: `npm test` passed 322 tests across 54 files.
- Read-only production readiness checks on 2026-12-23: `/health` returned 200 and `/health/ready` returned 200 (`SELECT 1` succeeded through Prisma). Unauthenticated `/api/verifications/status`, `/api/admin/verifications`, and a synthetic admin verification-asset request returned 401; a synthetic non-existent legacy `/uploads/verification` URL returned 404. These checks do not prove migration history or signed-in document review.
- Do not fuzz or run destructive security probes against production. Phase 2 penetration checks must use local or isolated staging data and accounts.

## Gate

Phase 1 remains open. Native customer and host launch screens are verified on the Pixel AVD, but authenticated customer/host journeys with synthetic accounts, authenticated KYC/admin review, migration/deployment verification, and end-to-end Android app-link dispatch with website fallback still need evidence. Phase 2 remains prepared and gated. Builds now pass with Gradle cache/temp redirected to D:, although C: remains full. No changes have been pushed while Phase 1's remaining gates are unresolved.
