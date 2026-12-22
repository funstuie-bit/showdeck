<p align="center">
  <img src="assets/icon-512.png" alt="SHOWDECK" width="96">
</p>

<h1 align="center">SHOWDECK</h1>

<p align="center">
  <strong>Local-first creator studio for live streamers.</strong><br>
  Multi-platform chat (TikTok LIVE, YouTube Live, Twitch, Kick &amp; Chrome/Brave relay for Instagram/Facebook/Rumble), Viewer Loyalty &amp; Ranks, Stream Analytics, OBS automation, Spin Wheel, Subathon Timer, Live Polls, Giveaways, GIF/video alerts, overlays &amp; clip tools — running 100% on your machine. No account, no cloud, no telemetry.
</p>

<p align="center">
  <a href="https://github.com/funstuie-bit/showdeck/releases"><img src="https://img.shields.io/badge/Download-macOS%20%2F%20Windows-e63946?style=for-the-badge" alt="Download"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-232632?style=for-the-badge" alt="MIT License"></a>
  <img src="https://img.shields.io/badge/Network-127.0.0.1%20Only-198754?style=for-the-badge" alt="127.0.0.1 Only">
</p>

<br>

![SHOWDECK Live Panel](docs/screenshots/live-panel.png)

---

## Install

* **macOS (Apple Silicon & Intel):** Download the `.dmg` from [**GitHub Releases**](https://github.com/funstuie-bit/showdeck/releases), drag **SHOWDECK.app** to **Applications**, and open it. *(Before Apple notarisation, right-click → Open on first launch.)* Includes a native Mac launcher with a **`S.`** menu bar icon — click the Dock icon anytime to reopen, and press `⌘Q` or **Quit SHOWDECK** to shut down cleanly.
* **Windows:** Download the `.zip` from [**GitHub Releases**](https://github.com/funstuie-bit/showdeck/releases), extract, and double-click **Start SHOWDECK.bat**.

Once open, SHOWDECK starts cleanly in **Standby** — follow the built-in 5-minute walkthrough on the Launchpad (or [docs/TESTING-GUIDE.md](docs/TESTING-GUIDE.md)) to try **Demo Mode**, connect your **TikTok** `@handle`, **YouTube Live**, **Twitch**, **Kick**, or **OBS WebSocket**, or quit anytime from the **⏻ Quit SHOWDECK** button in the bottom-right bar. Want **Instagram Live, Facebook Live, or Rumble** chat too? Load the bundled [extension/](extension/README.md) folder in Chrome or Brave in 3 clicks.

<details>
<summary><strong>Developers: Run from source, CLI flags, local ingest API, Homebrew &amp; packaging</strong></summary>

<br>

**Run from source (Node 20+ or Bun):**
```sh
./scripts/start.sh --mock
```
Or pass flags directly (CLI flags override `showdeck.conf`):
```sh
node bridge/src/index.js --handle yourhandle --youtube @yourhandle --twitch yourtwitch --kick yourkick --key <eulerstream-key> --obs 127.0.0.1:4455
```

**Push external chat/events locally (YouTube, custom bots, browser extensions):**
```sh
curl -X POST http://127.0.0.1:7777/api/ingest \
  -H "Content-Type: application/json" \
  -d '{"platform":"youtube","type":"comment","user":"sam","text":"hello from youtube!"}'
```

**Run tests (164 unit & integration tests):**
```sh
node --test bridge/tests/
```

**Build installers / Homebrew / Apple notarisation:**
* Local macOS `.dmg`: `sh scripts/package.sh 0.7.0`
* Automated cross-platform releases: push a `v*` tag (`.github/workflows/release.yml`)
* Homebrew Cask & Apple Developer signing guide: [docs/INSTALL-AND-SIGNING.md](docs/INSTALL-AND-SIGNING.md)

</details>

---

## Gallery

<table>
  <tr>
    <td width="50%">
      <img src="docs/screenshots/overlay-chat-poll.png" alt="Multi-Platform OBS Overlay with Live Chat, Poll & Giveaway"><br>
      <sub><strong>OBS Overlay</strong> — multi-platform Live Chat Box (<code>TT</code>/<code>TW</code>/<code>KK</code>/<code>YT</code>), Live Polls, Giveaways, Multi-Goals &amp; Featured Comments</sub>
    </td>
    <td width="50%">
      <img src="docs/screenshots/games-giftdrop.png" alt="Spin Wheel, Subathon Timer & Stream Games"><br>
      <sub><strong>Interactive Games &amp; Timers</strong> — weighted Spin Wheel, Subathon Timer, Like Race &amp; 2D-physics Gift Drop</sub>
    </td>
  </tr>
  <tr>
    <td width="50%">
      <img src="docs/screenshots/analytics-loyalty.png" alt="Stream Analytics & Viewer Loyalty Dashboard"><br>
      <sub><strong>Stream Analytics &amp; Viewer Loyalty</strong> — multi-session charts, platform mix, best hours, persistent viewer ranks &amp; <code>!redeem</code> rewards</sub>
    </td>
    <td width="50%">
      <img src="docs/screenshots/overlay-editor.png" alt="Overlay Editor"><br>
      <sub><strong>Overlay, Scene &amp; Thumbnail Editors</strong> — 20 presets, 7 bundled fonts, resize handles, snap guides &amp; text FX</sub>
    </td>
  </tr>
  <tr>
    <td width="50%">
      <img src="docs/screenshots/clips-spikes.png" alt="Clips Hype-Spike Waveform"><br>
      <sub><strong>Clips Planner</strong> — clickable hype-spike waveform &amp; plain-text ffmpeg cut scripts</sub>
    </td>
    <td width="50%" align="center">
      <img src="docs/screenshots/overlay-vertical-tiktok.png" alt="9:16 Vertical TikTok OBS Overlay" width="240"><br>
      <sub><strong>9:16 TikTok OBS Overlay</strong> — GIF/video alerts, confetti &amp; safe-zone alignment guide</sub>
    </td>
  </tr>
</table>

---

## What's Inside

| Tool | What it does |
| :--- | :--- |
| **Launchpad** | Pre-stream checklist (Brand, Source, OBS, Rules), one-click Mock Mode, and recent session logs. |
| **Brand Kit** | Channel name, tagline, logo, accent/text colours & 6 social handles — dynamically themes the studio and syncs live to OBS. |
| **Overlay / Scene / Thumbnail** | Shared visual editor with 20 overlay presets, scene templates, live chroma/wall keying, 7 bundled creator fonts, corner resize handles, snap guides, text outline/shadow/pill FX, and 16:9 / 9:16 PNG export. |
| **Live Panel** | Unified multi-platform feed (**TikTok LIVE** + native **YouTube Live** + anonymous **Twitch** IRC + **Kick** Pusher + Chrome/Brave relay for **Instagram/Facebook/Rumble** + `/api/ingest`), multi-goals (Diamonds, Followers, Likes), **Live Polls** (`!vote`), **Giveaway / Raffle Picker** (`!enter` with gifter luck boost), **GIF/WebM/MP4 Media Alert Library**, **Moderation** (one-click block user, word filter, link blocker, featured auto-hide), **TTS voice & local URL controls**, continuous rules engine (sound, TTS, media alerts, OBS scenes, timed **OBS source toggles & filters**, Spin Wheel trigger), StreamDeck soundboard (keys `1–9`) + panic mute, and a visual **OBS Widget Builder** with 3 chat box themes (`cards`, `minimal`, `neon`). |
| **Games & Timers** | Transparent 1920×1080 or 1080×1920 (`?layout=vertical`) OBS browser sources for **Spin Wheel** (`?game=wheel`), **Subathon Timer** (`?game=timer` — auto-adds time on follows/subs/diamonds), **Like Race** (`?game=likerace`), and 60fps **2D-physics Gift Drop** (`?game=giftdrop`). |
| **Analytics & Loyalty** | Lifetime multi-session stream charts (diamonds, chat trend, platform mix, best hours to stream, clickable session links to Clips) plus persistent local **Viewer Points, Ranks & `!redeem` Rewards** (auto-triggers OBS alerts or Spin Wheel). |
| **Clips, Post & Calendar** | Visual hype-spike waveform + `ffmpeg` cut scripts, multi-platform character/ad-safety post checker, and drag-and-drop weekly calendar with `.ics` export. |
| **Safety** | Plain-text Mac/Linux/Windows port-audit scripts to verify SHOWDECK stays strictly loopback-only. |

---

## Security & Honest Limits

* **Loopback-only by construction:** The bridge hard-refuses to bind anything except `127.0.0.1`, enforces loopback `Origin` + `X-Requested-With` on control routes, validates custom audio/media extensions, and keeps all file serving path-traversal safe.
* **TikTok LIVE protocol:** Uses an unofficial community connector quarantined in `bridge/src/tiktok.js`. Free-tier room lookups can be IP-gated by TikTok; an EulerStream API key makes connects reliable.
* **No keystroke injection:** `do:keys` rule actions are intentionally disabled so a rule can never type into arbitrary OS windows.

---

## License

MIT — see [LICENSE](LICENSE).
