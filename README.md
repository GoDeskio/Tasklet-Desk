# Tasklets by: GoDesk — native mobile client

This Expo / React Native project is being changed from a hosted-dashboard WebView into a native client for Tasklet’s remote MCP service (`https://api.tasklet.ai/mcp`). The mobile UI, navigation, action forms, device-access screens, settings, and account-workspace switcher are native React Native views; the hosted Tasklet website is not embedded.

## Sign-in and account storage

- Sign-in is started through Tasklet’s MCP OAuth flow in a secure browser session. The app does not collect Tasklet or Google passwords.
- OAuth client registration, tokens, PKCE verifier, discovery data, and OAuth state are kept in `expo-secure-store`, namespaced to the selected account workspace. Non-secret labels and appearance settings stay in AsyncStorage.
- The OAuth client registers an ephemeral loopback callback (`http://127.0.0.1:<port>/oauth/callback`) using the same redirect pattern as the desktop client. A short-lived native listener binds only to device loopback, accepts one exact callback with the current OAuth state, and is closed after the attempt. The authorization code is never placed in the app-link return link or callback page.
- The MCP SDK's PKCE flow needs secure random bytes and SHA-256. The app installs a small Web Crypto compatibility surface backed by Expo's native crypto module before loading the SDK; this has passed TypeScript and Metro export checks but is not yet verified in a device runtime.
- Account workspaces have separate local credentials. Existing WebView cookies are not migrated; each account must authorize once in its workspace.
- “Sign out” closes the connection and deletes this app’s local credentials. This code does not establish that the Tasklet authorization service revokes the server-side grant; users can manage that separately in Tasklet Settings → Connections.

## Native Tasklet surface and limits

After connection, the app lists actions exposed to the account by Tasklet’s MCP service and builds native input forms from each action’s schema. Results are shown in the app. Tasklet controls which agents are accessible; calls use those agents’ existing permissions and may consume credits or require approval.

Before any remote action call, the user must confirm in a separate OS-native confirmation prompt. Optional fields are omitted unless explicitly entered or selected; required values, booleans, enum choices, JSON objects/arrays, and integers are validated locally. The device activity log records the action name and outcome but never form inputs or results. This local confirmation does not replace any approval enforced by Tasklet or an agent.

The native user dashboard is being shaped around the desktop reference navigation (new thread, channels, automations, knowledge, connections, more, pinned items, and threads) with touch-adapted layouts. Its sections are populated only from operations actually exposed by the signed-in account's MCP tool list. Actions are grouped from their tool names, titles, and descriptions; grouping is a presentation heuristic, not evidence that a full hosted feature is implemented. If a section has no matching operation, it reports that honestly rather than simulating the feature. The current action forms remain available as a generic catalog. Thread pins are stored locally per account workspace.

This is not yet full parity with the Tasklet website. The MCP service currently available to this account does not necessarily expose hosted features such as channels, automations, knowledge, connections management, or every chat/history control. The UI only enables functions backed by a live MCP operation and implemented natively; unsupported operations remain explicit gaps.

The desktop companion opens Tasklet's real hosted dashboard in a separate, isolated browser window; this native mobile app does not embed that site. A link on the Dashboard tab opens the hosted dashboard in the system browser (which may have a separate sign-in session). Native app preferences, account workspaces, device-access controls, and the local activity log are grouped under Settings, with General, Device access, and Activity sections.

The native shell follows the desktop companion's persistent sidebar/content layout at larger widths and switches to touch-sized bottom navigation on phones. Tasklet action cards flow into a two-column card layout on wide screens and a single-column list on phones. These are responsive native layouts; they do not claim to reproduce the hosted web dashboard's full feature set.

Device permissions remain user-started and OS-mediated. They do not grant a cloud agent access to phone data. The device-access page links to operating-system app settings so users can review or revoke grants. Activity is stored locally and capped at 100 entries; it is not a complete cloud-agent audit log. Files are selected through the system picker; Android additionally supports user-selected folders for a local count-only test. Folder selection is not implemented on iPhone in this build.

The app cannot silently install or update itself; Android distribution/update behavior must use a supported Play Store or user-confirmed signed APK path. iPhone installation and updates require Apple signing and TestFlight/App Store distribution. The Android application ID is intentionally `ai.tasklet.godesk.mobile.client` so a test install can sit beside the older `ai.tasklet.godesk.mobile` wrapper without uninstalling it or risking its local data. It is a separate app identity, not an in-place migration. CI APKs are debug-key-signed for testing and are not a dependable update channel; a stable signing key and supported distribution channel must be configured before repeatable data-preserving upgrades can be tested. The iPhone CI output is an unsigned Simulator-only app, not an iPhone installer. Do not uninstall an existing app to bypass an upgrade-signature conflict.

## Verification

Run `npm ci`, `npm run typecheck`, `npm test`, and `npm run export`. Native builds require Android SDK tooling or Xcode. JavaScript export and CI packaging do not prove that OAuth redirects work against Tasklet, an account remains signed in after process restart, logout revokes server-side access, or the app works on a physical device. The user has reported successful Tasklet sign-in and a successful `list_agents` request on a prior native Android test build. The latest local dashboard-navigation changes have not yet been built or installed; restart persistence, separate-account isolation, complete workflows, and iPhone runtime remain unverified.
