# BACKSTAGE

<p align="left">
  <img src="assets/icon-512.png" alt="BACKSTAGE App Icon" width="76" align="left" hspace="14">
  <strong>Local-first creator studio for live streamers.</strong><br>
  Brand kit, overlays, scenes, thumbnails, a persistent live control panel wired to TikTok LIVE &amp; OBS, 2D-physics stream mini-games, a spike-scoring clip planner, post checker, content calendar, and port-safety tools. Everything runs on your machine. No account, no cloud, no telemetry.
</p>

<br clear="left"/>

## Install (No Terminal Needed)

* **macOS (Apple Silicon & Intel):** Download the latest `.dmg` from [**GitHub Releases**](https://github.com/funstuie-bit/backstage/releases), drag **BACKSTAGE.app** into **Applications**, and double-click. *(First launch before Apple notarization: right-click → Open once.)*
* **Windows:** Download the latest `BACKSTAGE-*-windows-x64.zip` from [**GitHub Releases**](https://github.com/funstuie-bit/backstage/releases), unzip, and double-click `Start BACKSTAGE.bat`.
* **Homebrew (macOS):** Formula ready at [packaging/homebrew/backstage.rb](packaging/homebrew/backstage.rb) — see [docs/INSTALL-AND-SIGNING.md](docs/INSTALL-AND-SIGNING.md) for releasing & Apple Developer notarization.

## Screenshots

### Home Launchpad & Pre-Stream Checklist
![BACKSTAGE Home Launchpad](docs/screenshots/home-launchpad.png)

### Live Panel — Stream/OBS Connect, Stats, Featured Comments & Soundboard
![BACKSTAGE Live Panel](docs/screenshots/live-panel.png)

### Visual Overlay Editor — 20 Presets, Resize Handles, Snap Guides & Text FX
![BACKSTAGE Overlay Editor](docs/screenshots/overlay-editor.png)

### Live Overlay Games — 2D Physics Gift Drop & Real-Time Preview
![BACKSTAGE Games Gift Drop](docs/screenshots/games-giftdrop.png)

### Clips Planner — Visual Hype-Spike Waveform & FFmpeg Cut Scripts
![BACKSTAGE Clips Hype Spikes](docs/screenshots/clips-spikes.png)

### Brand Kit — Synced Live to OBS & All Editors
![BACKSTAGE Brand Kit](docs/screenshots/brand-kit.png)

### 9:16 Vertical TikTok OBS Overlay — Live Alerts, Confetti & Safe-Zone Guide
<p align="center">
  <img src="docs/screenshots/overlay-vertical-tiktok.png" alt="BACKSTAGE 9:16 Vertical TikTok OBS Overlay" width="360">
</p>

## Run from Source (Dev Quickstart)

Works with Node 20+ or Bun (`bun.sh`):

    ./scripts/start.sh --mock

Open http://127.0.0.1:7777. The mock bridge serves the UI and fakes a live
event stream, so you can rehearse overlays, rules, sounds, and games without
going live.

## Real TikTok LIVE & OBS (No terminal editing needed)

You can start the bridge with no flags (`node bridge/src/index.js`) and connect
directly from the **Live Panel** UI:

- Enter your TikTok `@handle`, optional EulerStream API key (`eulerstream.dev`),
  or toggle **Mock Mode** on the fly—and check **remember** to persist settings
  to `backstage.conf`.
- Connect **OBS WebSocket v5** (`127.0.0.1:4455`) from the UI with automatic
  reconnect, live **Scene Deck** buttons, and real OBS scene dropdowns inside
  your gift rules.

CLI flags still work and override `backstage.conf`:

    node bridge/src/index.js --handle yourhandle --key <eulerstream-key> --obs 127.0.0.1:4455

## No terminal at all

The release zip (built by `scripts/package.sh`) carries `BACKSTAGE.app`:
double-click it, the bridge starts and your browser opens at the app by itself.
The Home Launchpad has a "Stop the BACKSTAGE server" button so quitting needs
no Terminal either.

## What is in here

- **ui/**: the app. Plain ES modules, no build step, no external fetches.
  - **Home Launchpad (`#/home`)**: pre-stream checklist (Brand, Source, OBS,
    Rules), one-click Mock Mode rehearsal, recent session logs, and tool grid.
  - **Brand Kit (`#/brand`)**: channel name, tagline, accent & text colors,
    channel logo, and all 6 social handles—synced to the bridge (`/state`) so
    OBS browser sources stay live-synced automatically.
  - **Overlay (`#/overlay`)**, **Scene (`#/scene`)**, and **Thumbnail (`#/thumb`)**:
    powered by a shared visual layer editor (`core/editor-shell.js`) with
    4-corner resize handles, magnetic center/thirds snap guides, arrow-key
    nudging, wheel scaling, `Cmd/Ctrl+D` duplicate, text FX (outline stroke,
    drop shadow, pill backdrop), 16:9 & 9:16 TikTok canvas toggle with safe-zone
    guides, 20 live-preview overlay presets, scene templates, and live chroma /
    wall keying in Thumbnail.
  - **Live Panel (`#/live`)**: runs on a persistent session singleton so
    counters and gift rules keep firing even while you switch tabs. Includes
    stream/OBS quick-connect, OBS Scene Deck, custom drag-and-drop **Soundboard**
    with hotkeys `1–9` and a **STOP ALL AUDIO** panic button, gift/comment rules
    (sound, TTS, OBS scene, goal bump, and on-stream OBS alert cards + confetti),
    star/hide Featured Comments, and a visual **OBS Widget Builder** with live
    preview.
  - **OBS Overlay (`#/overlay-live`)**: transparent 1920×1080 or 1080×1920
    (`?layout=vertical`) browser source. Syncs brand, goal, games, alerts, and
    featured comments in real time over WebSocket. Supports `?widgets=...`,
    `?theme=light`, `?layout=vertical`, `?safezone=1`, `?game=likerace`, and
    `?game=giftdrop` (60fps 2D gravity/bounce physics + screen shake + confetti).
  - **Games (`#/games`)**: configure Like Race & Gift Drop (live-synced to OBS),
    copy full OBS URLs (16:9 or 9:16), and rehearse against an embedded live
    preview.
  - **Clips (`#/clips`)**: load a recording + pick any recent bridge session log
    with one click, see diamond & chat hype spikes plotted on a clickable visual
    waveform above the scrubber, align timecodes, and generate plain-text
    `ffmpeg` `.bat`/`.sh` cut scripts (or fallback realtime 9:16 capture).
  - **Post (`#/post`)**, **Calendar (`#/calendar`)**, and **Safety (`#/safety`)**:
    multi-platform character limit & ad-safety checker, drag-and-drop weekly
    stream calendar with `.ics` export, and plain-text port-audit scripts.
- **bridge/**: local Node/Bun server serving `ui/`, `/events` WebSocket,
  `/state` live sync (`backstage-state.json`), `/featured` relay, `/api/connect`,
  `/api/obs`, `/api/sessions`, and `/api/sounds` + `/sounds/`.
- **sessions/**: one JSONL log per run, timestamped, ready for Clips.

## Security posture

The bridge binds `127.0.0.1` only, hard-coded: both the CLI and the server
refuse any other bind and exit. Mutating control routes require loopback Origin
and `X-Requested-With: backstage`. The static, session, and sound file servers
are path-traversal safe and allowlist extensions strictly. No inbound port is
ever exposed to the LAN.

Run `scripts/safety-check.unix.sh` (Mac/Linux) or
`scripts/safety-check.windows.ps1` (Windows) to verify every listening port on
your machine.

## Honest limits

- The TikTok LIVE connection is an unofficial community protocol, not an API
  TikTok publishes or promises. When it breaks, `bridge/src/tiktok.js` is the
  one file to fix. Free-tier room lookups are IP-gated by TikTok; an
  EulerStream key makes connects reliable and costs money at volume.
- Keystroke injection (`do:keys`) is intentionally disabled so a bug in a rule
  can never type into arbitrary OS windows.
- The realtime 9:16 capture in Clips records in real time; the `ffmpeg` cut
  script is the primary path.

## Tests

    node --test bridge/tests/

## Data & Privacy

Settings, brand kits, rules, and layouts stay strictly on your machine
(`localStorage`, `backstage-state.json`, `backstage.conf`, `sounds/`,
`sessions/`). Nothing leaves your machine except the TikTok LIVE connection
itself.

## License

MIT — see [LICENSE](LICENSE).
