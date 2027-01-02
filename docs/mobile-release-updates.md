# Android release updates

The optional update banner compares the Android app's native version code with the public first-party manifest at https://pickandsync.com/mobile-releases.json. It is dismissible and opens only the fixed Google Play listing. No forced update or automatic installation.

Before building: verify the Play Console's highest uploaded code for each app, and commit both app.json versions. Run the asset inventory guard and Android exports.

Only after a release is publicly available on Google Play, update the applicable versionCode in frontend/public/mobile-releases.json, deploy the website and verify the production JSON. Never advertise a queued, draft, review-only, or unavailable version. Customer and Host are independently versioned. The manifest currently records the verified code 19 public releases; code 20 includes this feature but code 19 cannot retroactively show the prompt.
