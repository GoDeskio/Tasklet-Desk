# Tasklet Desktop

Cross-platform Electron desktop companion for Tasklet. It connects to Tasklet through the official remote MCP endpoint and lets the user choose which agents to authorize on Tasklet’s OAuth screen. It also includes an optional, local-only permission center.

## Platform branches

- `main` builds the Windows NSIS installer.
- `macos` builds the macOS DMG.
- `linux` builds the Linux x64 AppImage and `.deb` package.

Each branch runs its own GitHub Actions build on pushes. Installers are available from that branch’s Actions run artifacts. Builds are unsigned until publisher certificates and notarization are configured.

## What works

- **Tasklet sign-in:** OAuth authorization through Tasklet’s documented MCP service (`https://api.tasklet.ai/mcp`). The app never asks for or stores a Tasklet password. Agent access is chosen at Tasklet’s consent screen and remains subject to Tasklet’s own permissions and approval rules.
- **Tasklet actions:** Reads the authorized MCP action catalog and invokes a selected action with user-reviewed JSON input. Potentially destructive actions get an additional confirmation step.
- **Local folder access:** The user selects specific folders through the operating system’s directory picker. The app can browse names under those roots; other paths are blocked.
- **Network access:** The user approves an exact host/IP and port before the app can make a simple TCP connectivity check. No subnet scans or background connections.
- **Screen capture:** Disabled by default. A one-time screen preview is shown locally and is not saved or sent.
- **Audit trail:** Local permission changes and access attempts are retained on the device; file contents and network payloads are not logged.
- **Branding:** App icons for Windows/macOS/Linux, tray icon, favicon and Lucide interface icons.

## Important boundary

The local permission center currently authorizes **Tasklet Desktop itself only**. It does **not** expose your computer to Tasklet’s cloud agents. Remote agent access to local folders, screen, shell, or LAN would require a separate, authenticated local MCP bridge and a secure public connection; this app does not start a tunnel or expose a local server. Shell execution, keyboard/mouse control, and whole-disk access are intentionally not enabled.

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

Linux x64 AppImage and `.deb` installers are included in `release/`. Run the AppImage directly after making it executable, or install the Debian package with `sudo apt install ./release/tasklet-desktop_1.0.0_amd64.deb`. Windows NSIS and macOS DMG targets are configured in the GitHub Actions workflow, which builds on each platform’s native runner. After the source is in a GitHub repository, push a version tag such as `v1.0.0` to build all three and attach them to a GitHub Release. Initial builds are unsigned; macOS notarization and Windows code signing require the publisher’s certificates and secrets. Unsigned builds can trigger operating-system warnings.

## Security notes

- Electron renderer runs with context isolation, sandboxing, and Node integration disabled. The preload exposes a small allowlisted IPC surface.
- OAuth client registration, state, PKCE verifier, and tokens use Electron `safeStorage`. If OS encryption is unavailable, credentials remain in memory for that session and are not written in plaintext.
- Local preferences and the audit trail live in the per-user application-data folder. Network grants are exact host/port pairs; folder grants are canonicalized and checked against their approved roots.
- No broad network scanner, arbitrary shell, automatic screen upload, or background access is included.

## Version

1.0.0 — first native desktop companion release candidate; Linux x64 installers built, Windows/macOS packaging configured but not yet run.
