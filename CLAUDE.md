# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

CBT Teladan is an Electron-based kiosk exam application for SMA Negeri 1 Yogyakarta. It loads the exam website (`https://cbtteladan.com`) in a locked-down browser with anti-cheat controls, then injects a custom taskbar overlay into the page.

## Commands

```bash
# Install dependencies
npm install

# Run in development
npm start

# Build installers
npm run build:win        # Windows NSIS installer (.exe)
npm run build:mac        # macOS DMG (x64 + arm64)
npm run build:linux      # Linux AppImage + .deb
npm run build:all        # All platforms
```

Build output goes to the `dist/` folder. Icons must be placed in `build/` (`icon.ico` for Windows, `icon.png` for macOS/Linux) before building.

CI/CD runs via GitHub Actions (`.github/workflows/build.yml`) on `v*` tag pushes or manual dispatch, producing a GitHub Release with Windows and macOS artifacts.

## Architecture

The core is three source files (`main.js`, `preload.js`, `taskbar.js`), plus modules added in 5.1.0 that keep
`main.js` manageable and are unit-testable without Electron:

- `apps-guard.js` — list of apps that must be closed before the exam (browsers, Office/PDF only; background apps
  such as chat/remote desktop are deliberately NOT checked) and process scanning per OS (`tasklist` / `ps`). The app
  never closes other apps itself; the student does. Pure (injected `run`, no shell). `precheck.html` shows the status
  as a warning only (5.2.3): the start button stays enabled and `precheck-launch-exam` no longer blocks on open apps.
- `camera-analysis.js` — pure face-analysis rules (eyes closed via eye aspect ratio, head turned via nose
  position, face count) and `decideFinding` (≥2 consistent frames), random 1–5 min delay, speed adaptation.
- `camera-monitor.js` + `detector.html`/`detector.js`/`detector-preload.js` — hidden window that runs the
  bundled `vendor/face-api.js` + `models/` (tiny detector + tiny landmarks) over a `cbt-local://` protocol with
  all network blocked. `taskbar.js` captures 2–3 small frames from the preview video and sends them via IPC;
  only a finding string comes back. **Images are never written to disk or sent to the server.**
- Tests: `node --test` (`test/*.test.js`).

The original three files:

### `main.js` — Electron main process
- Creates a kiosk-mode `BrowserWindow` (fullscreen, alwaysOnTop, no frame) that loads `EXAM_URL`
- Registers global shortcuts to block system keys (Alt+Tab, Win key, etc.)
- Listens for display events to detect secondary monitors and covers them with opaque black overlay windows (`blockSecondaryDisplays`)
- Handles all IPC channels called by the taskbar: `get-wifi-info`, `get-wifi-networks`, `connect-wifi`, `get-battery-info`, `request-refresh`, `request-exit`, plus `camera-analyze`, `apps-scan`, `apps-close`, `cbt-exit-ack`
- WiFi info uses platform-specific CLI commands: `netsh` (Windows), `system_profiler SPAirPortDataType` (macOS — `airport` was deprecated in 14.4+), `nmcli` (Linux)
- Battery info uses: `WMIC` (Windows), `pmset` (macOS), `/sys/class/power_supply/BAT0` (Linux)
- Injects `taskbar.js` into every page via `webContents.executeJavaScript()` on `did-finish-load`
- Secret exit sequence: Ctrl+C then Ctrl+B within 2 seconds. On the exam page it is forwarded to the taskbar (`cbt-exit-request`) so the same flow runs (confirmation, then the exit key); the native dialog is only used outside the exam page or when the taskbar does not acknowledge within 1.5 s

### `preload.js` — Context bridge (renderer security layer)
- Runs in the renderer process before page scripts
- Blocks Alt, Meta/Win, Escape, PrintScreen, F11, F12 at the DOM capture phase
- Exposes `window.cbtTaskbar` via `contextBridge.exposeInMainWorld`, which proxies all IPC calls to main

### `taskbar.js` — Injected UI (runs inside the exam webpage)
- Self-contained IIFE injected into the exam site's DOM; guards against double injection via `document.getElementById("cbt-taskbar")`
- Creates a fixed 44px bottom taskbar with: app branding, WiFi button + panel, battery status, clock, Refresh button, Exit button
- All CSS uses `!important` to override the exam site's styles
- The WiFi panel lists available networks and has an inline password prompt for connecting to new networks
- Exit confirmation uses SweetAlert v2 if `Swal` is available on the exam site, otherwise falls back to a custom CSS modal
- A `MutationObserver` watches for SweetAlert modals from the exam site and lowers the taskbar's z-index (`cbt-modal-active` class on `<body>`) so exam modals appear above the taskbar

## Key Design Constraints

**Client identification**: Main process appends `CBTTeladan/<version>` to the User-Agent (Electron already adds `cbt-teladan/<version>`) and adds `X-CBT-Client` / `X-CBT-Version` HTTP headers, but only for requests to the exam domain (`cbtteladan.com`) to avoid triggering CORS preflight on CDN/image domains. The version comes from `package.json` via `app.getVersion()`; the server can enforce a minimum version for students.

**Request signing (v5+)**: The same requests also get `X-CBT-Timestamp` and `X-CBT-Signature` (hex HMAC-SHA256 of the timestamp string, see `signature.js`; identical in the Android app and verified by the server's `StudentAccessPolicy::hasValidSignature`). The key is written to the git-ignored `app-secret.js` at build time by `scripts/write-secret.js` from the `CBT_APP_SECRET` environment variable (a GitHub Actions secret in CI); tag builds fail without it. Never commit the key.

**Navigation locking**: `will-navigate` and `setWindowOpenHandler` in main.js restrict all navigation and popups to the exam domain only, except `about:blank` (needed by some JS libraries before scripting).

**No code signing**: `hardenedRuntime: false`, `identity: null`, `signAndEditExecutable: false` — builds are unsigned.

**No build tooling beyond electron-builder**: No TypeScript, bundler, or test framework. Changes are plain JavaScript.

## Update notice

`precheck-update` (main.js) fetches `https://cbtteladan.com/app-update` (public JSON set by the
admin in Aplikasi Siswa: `desktop.latest`/`desktop.url`, `minimum`) and compares with
`app.getVersion()` using `update-check.js` (`node --test`; keep it identical to Android's
`UpdateCheck.kt`). The precheck page shows a card; taskbar.js gets `__CBT_UPDATE__` ("1"/"0") for a
small marker. The download URL never crosses to the renderer: `open-update-url` opens only the
https URL main stored. Failures are silent. `update-check.js` must stay in `build.files`.
**Unduh & Pasang (5.2.0):** `self-update.js` downloads the installer from the hard-coded GitHub release
(`github.com/setiawansopan/cbtteladan-frontend`, https + host allowlist checked on every redirect), verifies SHA-256
against the release's `SHA256SUMS.txt` (generated in the workflow's release job), then installs (Windows NSIS `/S`,
Linux AppImage replace, macOS opens the DMG). IPC `update-install` is precheck-only and installs only the version
main stored from `/app-update`. Keep `self-update.js` in `build.files`; release asset names must match `assetName()`.

## Exit key (5.1.0)

When an exam requires it, closing the app (taskbar Exit button or the secret shortcut) needs a key from the
proctor. `taskbar.js` calls `GET /siswa/exit-key/required` then `POST /siswa/exit-key/verify` (session cookie +
XSRF header). 401/403/419 mean not logged in / not a student: exit allowed. Network or 5xx errors block the exit
and offer "Coba lagi" (the key cannot be checked offline). 429 locks the input with a countdown. The key is
verified by the server and never stored in the app. It deters leaving early; it is not tamper-proof (a student
can still kill the process from the OS).

## Camera detection (5.1.0)

Findings sent to `POST /siswa/exams/{id}/violation`: `cam_sleep`, `cam_not_focused`, `cam_multiple_faces`,
`cam_no_face` (server logs them without counting toward the violation limit). Thresholds in `camera-analysis.js`
(`EYE_CLOSED_EAR`, `TURN_THRESHOLD`, `MIN_FACE_RATIO`) were checked against sample photos only; adjust with
real classroom data. `taskbar.js` mirrors the delay constants of `camera-analysis.js` (a test keeps them equal).
Keep every new packaged file in `build.files` in `package.json` (a test checks the detector files).
