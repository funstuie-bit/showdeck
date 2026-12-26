<p align="center">
  <img src="assets/icon-512.png" alt="SHOWDECK" width="96">
</p>

<h1 align="center">SHOWDECK</h1>

<p align="center">
  <strong>Local-first creator &amp; producer studio for live streamers.</strong><br>
  Native macOS desktop app with a dedicated second-screen **Creator Monitor** + private **Producer Cues**, multi-platform chat (TikTok LIVE, YouTube Live, Twitch, Kick &amp; Chrome/Brave relay for Instagram/Facebook/Rumble), Viewer Loyalty &amp; Ranks, Stream Analytics, OBS automation, Spin Wheel, Subathon Timer, Live Polls, Giveaways, GIF/video alerts &amp; clip tools — running 100% locally on your machine. No account, no cloud, no telemetry.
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

* **macOS (Apple Silicon & Intel):** Download the `.dmg` from [**GitHub Releases**](https://github.com/funstuie-bit/showdeck/releases), drag **SHOWDECK.app** to **Applications**, and open it. *(Before Apple notarisation, right-click → Open on first launch.)* Runs inside a **native macOS desktop window** (no leftover browser tabs!) with a **`S.`** menu bar icon and multi-window pop-out **Creator Monitor** — closing the window or pressing `⌘Q` shuts everything down cleanly.
* **Windows:** Download the `.zip` from [**GitHub Releases**](https://github.com/funstuie-bit/showdeck/releases), extract, and double-click **Start SHOWDECK.bat**.

SHOWDECK opens in **Standby**. The Launchpad checklist stays in place as chat messages arrive. Follow the built-in 5-minute walkthrough on the Launchpad (or [docs/TESTING-GUIDE.md](docs/TESTING-GUIDE.md)) to try **Demo Mode**, connect your **TikTok** `@handle`, **YouTube Live**, **Twitch**, **Kick**, or **OBS WebSocket**, or quit anytime from the **⏻ Quit SHOWDECK** button in the bottom-right bar. Want **Instagram Live, Facebook Live, or Rumble** chat too? Load the bundled [extension/](extension/README.md) folder in Chrome or Brave in 3 clicks.

Creator Monitor keeps the current chat rows and scroll position when polls or goals update. Changing the highlight rules or channel colours still refreshes the chat.

<details>
<summary><strong>Developers: Run from source, CLI flags, local ingest API, Homebrew &amp; packaging</strong></summary>

<br>

The editor shares unchanged images across its 100 undo states. To measure memory after 100 layer moves, run `node scripts/bench-history.cjs` with Playwright and Chromium installed.

**Run from source (Node 20+ or Bun):**
```sh
./scripts/start.sh --mock
```
Or pass flags directly (CLI flags override `showdeck.conf`):
```sh
node bridge/src/index.js --handle yourhandle --youtube @yourhandle --twitch yourtwitch --kick yourkick --key <eulerstream-key> --obs 127.0.0.1:4455
```

Live polls, giveaways, featured messages and producer cues update in memory. Settings changes still save immediately to `showdeck-state.json`. Run `node scripts/bench-state.mjs` to measure settings writes during 1,000 simulated votes.

**Push external chat/events locally (YouTube, custom bots, browser extensions):**
```sh
curl -X POST http://127.0.0.1:7777/api/ingest \
  -H "Content-Type: application/json" \
  -d '{"platform":"youtube","type":"comment","user":"sam","text":"hello from youtube!"}'
```

**Run unit & integration tests:**
```sh
node --test bridge/tests/
```

**Benchmark live loyalty updates** with `node scripts/bench-loyalty.mjs` (Node 24+). This starts an isolated bridge with 1,000 to 100,000 synthetic viewers, measures status and like requests, and checks that every like delivers a leaderboard update. The bridge keeps up to 100 leaders in memory and rebuilds the list after a leader redeems a reward or loses points.

**Build installers / Homebrew / Apple notarisation:**
* Local macOS `.dmg`: `sh scripts/package.sh 0.10.0`
* Automated cross-platform releases: push a `v*` tag (`.github/workflows/release.yml`)
* Homebrew Cask & Apple Developer signing guide: [docs/INSTALL-AND-SIGNING.md](docs/INSTALL-AND-SIGNING.md)

**Benchmark polls and giveaways** with `node scripts/bench-engagement.mjs`. It measures 200 new entries and their JSON snapshots with up to 100,000 existing participants. Polls update counts as votes change. The giveaway preview shows the first 50 entrants and the draw includes everyone.

</details>

---

## Gallery

<table>
  <tr>
    <td width="50%">
      <img src="docs/screenshots/creator-monitor.png" alt="Second-Screen Creator Monitor with Private Producer Cue"><br>
      <sub><strong>Creator Monitor (2nd Screen)</strong> — distraction-free talent screen with huge chat, live stats, gifts rail, spotlighted comments &amp; private Producer Cues. Dedicated monitor and OBS windows skip unused leaderboard updates to keep chat responsive.</sub>
    </td>
    <td width="50%">
      <img src="docs/screenshots/overlay-chat-poll.png" alt="Multi-Platform OBS Overlay with Live Chat, Poll & Giveaway"><br>
      <sub><strong>OBS Overlay</strong> — multi-platform Live Chat Box (<code>TT</code>/<code>TW</code>/<code>KK</code>/<code>YT</code>), Live Polls, Giveaways, Multi-Goals &amp; Featured Comments</sub>
    </td>
  </tr>
  <tr>
    <td width="50%">
      <img src="docs/screenshots/games-giftdrop.png" alt="Spin Wheel, Subathon Timer & Stream Games"><br>
      <sub><strong>Interactive Games &amp; Timers</strong> — weighted Spin Wheel, Subathon Timer, Like Race &amp; 2D-physics Gift Drop with a faster live leaderboard</sub>
    </td>
    <td width="50%">
      <img src="docs/screenshots/analytics-loyalty.png" alt="Stream Analytics & Viewer Loyalty Dashboard"><br>
      <sub><strong>Stream Analytics &amp; Viewer Loyalty</strong> — multi-session charts, platform mix, best hours, live viewer ranks with in-place point updates &amp; <code>!redeem</code> rewards</sub>
    </td>
  </tr>
  <tr>
    <td width="50%">
      <img src="docs/screenshots/clips-spikes.png" alt="Clips Hype-Spike Waveform"><br>
      <sub><strong>Clips Planner</strong> — clickable hype-spike waveform with faster scrubbing through long sessions &amp; plain-text ffmpeg cut scripts</sub>
    </td>
    <td width="50%" align="center">
      <img src="docs/screenshots/overlay-vertical-tiktok.png" alt="9:16 Vertical TikTok OBS Overlay" width="240"><br>
      <sub><strong>9:16 TikTok OBS Overlay</strong> — GIF/video alerts, confetti &amp; safe-zone alignment guide</sub>
    </td>
  </tr>
</table>

---

Leaving Home, Live Panel, Creator Monitor or a layer editor now releases that view’s shortcuts, timers and subscriptions while the live session keeps running. To check memory use across repeated visits, install Playwright and Chromium and run `node scripts/bench-navigation.cjs`.

## What's Inside

The Overlay, Scene and Thumbnail editors move and resize the selected layer in place, so dragging stays responsive even in scenes with many layers.

| Tool | What it does |
| :--- | :--- |
| **Launchpad** | Pre-stream checklist (Brand, Source, OBS, Rules), one-click Mock Mode, and recent session logs. |
| **Brand Kit** | Channel name, tagline, logo, accent/text colours & 6 social handles — dynamically themes the studio and syncs live to OBS. Goal changes, poll votes and timer updates reuse the logo already on each screen. Reconnecting restores the full Brand Kit. |
| **Overlay / Scene / Thumbnail** | Shared visual editor with 20 overlay presets, scene templates, live chroma/wall keying, 7 bundled creator fonts, corner resize handles, snap guides, text outline/shadow/pill FX, and 16:9 / 9:16 PNG export. |
| **Live Panel (Producer Desk)** | Clean 4-tab workspace (**Producer Desk**, **Engage & Moderation**, **Rules & OBS**, **Connections & OBS**) with unified multi-platform feed (**TikTok LIVE**, **YouTube Live**, **Twitch**, **Kick**, Chrome/Brave relay for **Instagram/Facebook/Rumble**), live **Viewers**, **Stream Clock**, **TikTok PK Battle** tug-of-war bar & coin drops, chat search & auto-highlights, incremental chat and like updates during busy streams, private **Producer → Creator Cues**, one-click comment spotlight & ban, Soundboard (`1–9`), Live Polls (`!vote`), Giveaways (`!enter`), GIF/WebM/MP4 media alerts, moderation, TTS, continuous rules engine, and **1-click Settings Backup & Restore** (`.json`). |
| **Creator Monitor** | Dedicated second-screen pop-out window (`#/monitor`, `⌘M` on Mac) facing the live creator — native **Always-on-Top (`📌 Pin`)** & **Compact** mode for single-screen floating, huge scalable chat (no `liked x1` noise) with auto-highlights (questions `?`, mentions, big gifts, coin drops), live chat search, keyboard shortcuts (`/` search, `J` jump to latest, `Esc` dismiss, `P` pin, `C` compact), live viewers + stream clock + PK Battle bar, gifts/followers thank-you rail, spotlighted viewer comment, and private **Producer Cues** that never appear on OBS. |
| **Games & Timers** | Transparent 1920×1080 or 1080×1920 (`?layout=vertical`) OBS browser sources for **Spin Wheel** (`?game=wheel`), **Subathon Timer** (`?game=timer` — auto-adds time on follows/subs/diamonds), **Like Race** (`?game=likerace`), and 60fps **2D-physics Gift Drop** (`?game=giftdrop`). |
| **Analytics & Loyalty** | Multi-session stream charts for the latest 30 session logs (diamonds, chat trend, platform mix, best hours to stream, clickable session links to Clips) with faster refreshes for large histories by reusing unchanged summaries in memory, plus persistent local **Viewer Points, Ranks & `!redeem` Rewards** (auto-triggers OBS alerts or Spin Wheel). |
| **Clips, Post & Calendar** | Visual hype-spike waveform + `ffmpeg` cut scripts, multi-platform character/ad-safety post checker, and drag-and-drop weekly calendar with `.ics` export. |
| **Safety** | Plain-text Mac/Linux/Windows port-audit scripts to verify SHOWDECK stays strictly loopback-only. |

---

## Thumbnail wall keying

The plain-wall keyer now fills connected rows of pixels to reduce memory use and speed up tolerance adjustments on large photos.

## Security & Honest Limits

* **Loopback-only by construction:** The bridge hard-refuses to bind anything except `127.0.0.1`, enforces loopback `Origin` + `X-Requested-With` on control routes, validates custom audio/media extensions, and keeps all file serving path-traversal safe.
* **TikTok LIVE protocol:** Uses an unofficial community connector quarantined in `bridge/src/tiktok.js`. Free-tier room lookups can be IP-gated by TikTok; an EulerStream API key makes connects reliable.
* **No keystroke injection:** `do:keys` rule actions are intentionally disabled so a rule can never type into arbitrary OS windows.

---

## License

MIT — see [LICENSE](LICENSE).
