# PickAndSync mobile release UI

The user approved the Android version code 15 UI for both apps. Keep this UI for every build and Play Console deployment until the user explicitly requests a UI change. Version code 15 identifies the visual reference. Assign the appropriate new version code to each new release.

| App | Approved release | Reference source |
| --- | --- | --- |
| Customer (`apps/mobile`) | 1.0.13 (15) | `1ce08fae277bd7910e26679900a656fb310e7795` |
| Host (`apps/host-mobile`) | 1.1.13 (15) | `b7e709458e57a05447cba6045d7c8f855681b646` |

Keep each app's approved layouts, typography, backgrounds, 3D artwork and icons, and tab order. Customer has Home, Trips, Rent, Map, Bookings and Wallet. Host has Home, Fleet, Bookings, Calendar and Earnings.

## Android testing preference

Use an Android virtual device (AVD/emulator) by default for future Android app installation, UI review and flow testing. Use a physical device only if the virtual device cannot exercise a hardware-specific behavior; state that limitation before switching.

Before each Android build, compare the candidate UI with the approved reference. Show the user a phone size preview of every screen in each app that will be built, including screens behind sign-in. Use a local preview or an existing development client and demo data to prepare the screenshots. After showing the screens, ask whether to build and wait for the user's explicit approval for that candidate. Every new build needs approval after its previews, even when the original request already asked to build or deploy. If any screen cannot be shown, report the blocker and keep the build paused.

Before uploading or rolling out an AAB in Play Console, verify that it came from the reviewed commit and visually check the release candidate on a phone or emulator against the reference. At minimum, review Customer Home and Trips, Host Dashboard and Bookings, and the navigation in both apps. If the UI differs without user approval or the visual check cannot be completed, hold the rollout and report the blocker.
