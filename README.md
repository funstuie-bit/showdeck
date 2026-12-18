<p align="center">
  <img src="assets/icon-512.png" alt="BACKSTAGE" width="96">
</p>

<h1 align="center">BACKSTAGE</h1>

<p align="center">
  <strong>Local-first creator studio for live streamers.</strong><br>
  Overlays, scenes, thumbnails, TikTok LIVE &amp; OBS control, 2D-physics stream games, and spike-scoring clip tools — running 100% on your machine. No account, no cloud, no telemetry.
</p>

<p align="center">
  <a href="https://github.com/funstuie-bit/backstage/releases"><img src="https://img.shields.io/badge/Download-macOS%20%2F%20Windows-e63946?style=for-the-badge" alt="Download"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-232632?style=for-the-badge" alt="MIT License"></a>
  <img src="https://img.shields.io/badge/Network-127.0.0.1%20Only-198754?style=for-the-badge" alt="127.0.0.1 Only">
</p>

<br>

![BACKSTAGE Live Panel](docs/screenshots/live-panel.png)

---

## Install

* **macOS (Apple Silicon & Intel):** Download the `.dmg` from [**GitHub Releases**](https://github.com/funstuie-bit/backstage/releases), drag **BACKSTAGE.app** to **Applications**, and open it. *(Before Apple notarization, right-click → Open on first launch.)*
* **Windows:** Download the `.zip` from [**GitHub Releases**](https://github.com/funstuie-bit/backstage/releases), extract, and double-click **Start BACKSTAGE.bat**.

Once open, connect your TikTok `@handle`, optional [EulerStream](https://eulerstream.dev) API key, or **OBS WebSocket** right inside the **Live Panel** — or click **Rehearse in Mock Mode** to try everything offline. Quit anytime with the **Stop the BACKSTAGE server** button on the Launchpad.

<details>
<summary><strong>Developers: Run from source, CLI flags, Homebrew &amp; packaging</strong></summary>

<br>

**Run from source (Node 20+ or Bun):**
```sh
./scripts/start.sh --mock
```
Or pass flags directly (CLI flags override `backstage.conf`):
```sh
node bridge/src/index.js --handle yourhandle --key <eulerstream-key> --obs 127.0.0.1:4455
```

**Run tests (145 unit & integration tests):**
```sh
node --test bridge/tests/
```

**Build installers / Homebrew / Apple notarization:**
* Local macOS `.dmg`: `sh scripts/package.sh 0.4.0`
* Automated cross-platform releases: push a `v*` tag (`.github/workflows/release.yml`)
* Homebrew Cask & Apple Developer signing guide: [docs/INSTALL-AND-SIGNING.md](docs/INSTALL-AND-SIGNING.md)

</details>

---

## Gallery

<table>
  <tr>
    <td width="50%">
      <img src="docs/screenshots/home-launchpad.png" alt="Home Launchpad"><br>
      <sub><strong>Home Launchpad</strong> — pre-stream checklist, recent session logs &amp; quick rehearsal</sub>
    </td>
    <td width="50%">
      <img src="docs/screenshots/overlay-editor.png" alt="Overlay Editor"><br>
      <sub><strong>Overlay, Scene &amp; Thumbnail Editors</strong> — 20 presets, 7 bundled fonts, resize handles, snap guides &amp; text FX</sub>
    </td>
  </tr>
  <tr>
    <td width="50%">
      <img src="docs/screenshots/games-giftdrop.png" alt="2D Physics Gift Drop"><br>
      <sub><strong>Live Overlay Games</strong> — Like Race &amp; 2D-physics Gift Drop with live preview</sub>
    </td>
    <td width="50%">
      <img src="docs/screenshots/clips-spikes.png" alt="Clips Hype-Spike Waveform"><br>
      <sub><strong>Clips Planner</strong> — clickable hype-spike waveform &amp; plain-text ffmpeg cut scripts</sub>
    </td>
  </tr>
  <tr>
    <td width="50%">
      <img src="docs/screenshots/brand-kit.png" alt="Brand Kit"><br>
      <sub><strong>Brand Kit</strong> — colors, logo &amp; 6 social handles synced live to OBS &amp; editors</sub>
    </td>
    <td width="50%" align="center">
      <img src="docs/screenshots/overlay-vertical-tiktok.png" alt="9:16 Vertical TikTok OBS Overlay" width="240"><br>
      <sub><strong>9:16 TikTok OBS Overlay</strong> — live alerts, confetti &amp; safe-zone alignment guide</sub>
    </td>
  </tr>
</table>

---

## What's Inside

| Tool | What it does |
| :--- | :--- |
| **Launchpad** | Pre-stream checklist (Brand, Source, OBS, Rules), one-click Mock Mode, and recent session logs. |
| **Brand Kit** | Channel name, tagline, logo, accent/text colors & 6 social handles — dynamically themes the studio and syncs live to OBS. |
| **Overlay / Scene / Thumbnail** | Shared visual editor with 20 overlay presets, scene templates, live chroma/wall keying, 7 bundled creator fonts, corner resize handles, snap guides, text outline/shadow/pill FX, and 16:9 / 9:16 PNG export. |
| **Live Panel** | Persistent session counters & continuous gift/comment rules (sound, TTS, OBS scene switch, goal bump, on-stream alerts + confetti), OBS Scene Deck, StreamDeck-style custom soundboard (keys `1–9`) + panic mute, featured comments, and a visual OBS Widget Builder. |
| **OBS Overlay & Games** | Transparent 1920×1080 or 1080×1920 (`?layout=vertical`) browser source synced live over WebSocket, plus Like Race & 60fps 2D-physics Gift Drop mini-games. |
| **Clips, Post & Calendar** | Visual hype-spike waveform + `ffmpeg` cut scripts, multi-platform character/ad-safety post checker, and drag-and-drop weekly calendar with `.ics` export. |
| **Safety** | Plain-text Mac/Linux/Windows port-audit scripts to verify BACKSTAGE stays strictly loopback-only. |

---

## Security & Honest Limits

* **Loopback-only by construction:** The bridge hard-refuses to bind anything except `127.0.0.1`, enforces loopback `Origin` + `X-Requested-With` on control routes, and keeps all static/sound/session serving path-traversal safe. Nothing leaves your machine except the TikTok LIVE connection itself.
* **TikTok LIVE protocol:** Uses an unofficial community connector quarantined in `bridge/src/tiktok.js`. Free-tier room lookups can be IP-gated by TikTok; an EulerStream API key makes connects reliable.
* **No keystroke injection:** `do:keys` rule actions are intentionally disabled so a rule can never type into arbitrary OS windows.

---

## License

MIT — see [LICENSE](LICENSE).
