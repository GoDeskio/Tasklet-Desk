# Tasklet Desk

Cross-platform Electron desktop client for Tasklet. Its primary window opens Tasklet’s **actual hosted dashboard** in a secure, isolated browser session so Tasklet owns the live agent rail, threads, channels, automations, knowledge, connections, and other dashboard behavior. A separate local window manages optional device permissions.

## What works

- **Real Tasklet dashboard:** Opens `https://tasklet.ai/login` with no Node.js integration, no Desk preload, context isolation, sandboxing, and HTTPS-only navigation. The hosted dashboard supplies the genuine navigation and account behavior rather than a visual imitation.
- **Account workspaces:** Add, rename, and switch between up to 12 account profiles on this device. Each profile has a separate persistent browser-cookie partition and a separate OS-encrypted MCP OAuth state. Each account must sign in and authorize itself. Existing single-account encrypted OAuth credentials are migrated from earlier builds.
- **Workspace switching:** Select an account from the native Workspaces menu or the system tray. Each account opens its own Tasklet dashboard window/session. Removing a profile clears that profile’s saved Desk credentials and dashboard cookies on this device; it does not delete the Tasklet account or its cloud data.
- **Optional Tasklet actions:** In the local Desk window, users may connect to Tasklet’s remote MCP service (`https://api.tasklet.ai/mcp`), review its action catalog, and invoke an action with JSON inputs. Potentially destructive actions receive a second confirmation.
- **Internet updates:** Packaged Windows and Linux AppImage builds check for published releases over any internet connection, including Wi-Fi or mobile data. The user chooses when to download and install. Linux `.deb` updates use the package manager. macOS builds need manual replacement until signed/notarized update builds are available. A release must exist before any updater can find a newer version.
- **Local folder access:** Browse only folders explicitly selected through the operating-system picker.
- **Network access:** Approve one exact hostname/IP and port before a TCP connectivity check. No subnet scans or background connections.
- **Screen capture:** Disabled by default. A one-time preview stays local and is not saved or sent.
- **Audit trail:** Local permission changes and access attempts are retained on this device; file contents and network payloads are not logged.
- **Branding:** Windows/macOS/Linux icons, tray icon, favicon, and interface icons.
- **App label:** The local sidebar and desktop windows display “Tasklets by: GoDesk.” The published Tasklet website retains its own hosted UI and account-controlled navigation.
- **Appearance:** The Desk interface uses a restrained navy/slate palette with a subtle texture and a manual light/dark switch. The selection persists on this device and does not depend on the operating system’s theme.

## Cloud and device boundaries

The same Tasklet account’s cloud threads, agents, and platform features are managed by Tasklet and follow that account across devices. Desk does not sync local permissions or its local activity log. Account profiles and dashboard cookies are device-specific; add/sign in to each account on each device. People using their own operating-system login do not inherit your saved profiles. The switcher does not share accounts or grant other people access; use Tasklet’s own sharing controls for that.

Tasklet owns agent-wide memory and scheduled automations. Its guide describes memory as learning asynchronously across that agent’s threads; existing agents may need memory enabled in their Advanced settings. Memory stays isolated per agent. A daily all-cloud work summary must be configured through Tasklet’s automation features; Desk cannot read every cloud thread or schedule summaries on Tasklet’s behalf. The dashboard opened by Desk provides Tasklet’s genuine per-agent/thread context views.

The local permission center authorizes **Tasklet Desk itself only**. It does not expose folders, screens, shell, keyboard/mouse, or LAN to Tasklet cloud agents. A separate authenticated local MCP bridge and secure public connection would be required for remote local-device access; Desk does not start a tunnel or expose a server.

## Development

Requirements: Node.js 22+, npm, and a desktop OS. On Linux, Electron’s native system libraries and a Secret Service keyring are recommended.

```sh
npm ci
npm run typecheck
npm test
npm run dev
```

## Build installers

```sh
npm run dist:win    # Windows NSIS installer
npm run dist:mac    # macOS DMG
npm run dist:linux  # Linux AppImage + .deb
```

Each platform branch runs a native GitHub Actions build when updated. Download the installer from that branch’s Actions run artifact: Windows `.exe` from `main`, macOS `.dmg` from `macos`, and Linux AppImage/`.deb` from `linux`. Pushing a `v*` version tag builds all three platforms and publishes the installers plus update metadata as a GitHub Release. Branch build artifacts alone are not updater releases. Builds are unsigned; macOS notarization and Windows code signing require publisher certificates and are not configured. Unsigned builds can trigger operating-system warnings.

## Security notes

- Electron renderer runs with context isolation, sandboxing, and Node integration disabled. The preload exposes a small allowlisted IPC surface.
- OAuth client registration, state, PKCE verifier, and tokens use Electron `safeStorage`. If OS encryption is unavailable, credentials remain in memory for that session and are not written in plaintext.
- Local preferences and the audit trail live in the per-user application-data folder. Network grants are exact host/port pairs; folder grants are canonicalized and checked against their approved roots.
- No broad network scanner, arbitrary shell, automatic screen upload, or background access is included.

## Version

1.1.0 — opens Tasklet’s real dashboard, adds isolated account workspaces and opt-in Windows/Linux AppImage update checks, and retains the local permission center and corrected branding.
