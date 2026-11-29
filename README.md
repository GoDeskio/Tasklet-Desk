# Tasklets by: GoDesk — mobile companion

Cross-platform Expo / React Native companion for Android and iPhone. The Dashboard opens the hosted Tasklet service; this repository does not implement a new Tasklet backend or reproduce private cloud APIs.

## What this app does

- Opens the real Tasklet dashboard in a guarded HTTPS WebView; known sign-in providers remain available for authentication.
- Offers responsive navigation, light/dark themes, device-local workspace labels, and a local activity log.
- Provides explicit, user-started OS permission flows for a camera preview, short microphone test, speaker tone, selected documents, contact names, one-time foreground location, and local notifications.
- Hands off phone calls and SMS to the system dialer/composer. It does not silently place calls or send messages.
- Stores preferences and the minimal activity log on the device. No captured media, selected file, contact, location, or activity data is sent to Tasklet by this app.

## Important platform limits

Permissions are scoped to this mobile app; they do not grant access to Tasklet cloud agents. iOS and Android do not permit an ordinary companion app to silently control other apps, enumerate all installed apps, read the SMS inbox/call history, use arbitrary all-files access, or remotely control the device. File access is limited to user-selected documents; no private-LAN scan or network firewall feature is included. Screen sharing requires a separate OS-mediated flow and is not included here.

Workspace names are labels stored on this device—not separate authenticated sessions. The dashboard WebView shares its sign-in cookies, so sign out before switching accounts. Cloud Tasklet data follows the Tasklet account when signed into that account on another device. Agent-wide memory and scheduled summaries are Tasklet platform features, not implemented by this app.

## Run and verify

Use Node.js and npm, then run `npm ci`, `npm run typecheck`, `npm test`, and `npm run export`. `npm run export` checks native Android and iOS JavaScript bundles; it is not an installable IPA/APK and does not replace testing on real devices. Native builds require Android SDK tooling or Xcode. An iPhone-distributable IPA requires Apple signing credentials and provisioning; those credentials are not included in this source.

Before release, test sign-in/SSO and all permission-denial and permission-revocation paths on supported Android and iOS devices, and complete store privacy disclosures and review.
