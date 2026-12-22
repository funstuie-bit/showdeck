# SHOWDECK — 5-Minute Producer & Creator Test Script

Follow these steps to test SHOWDECK v0.8.0 as a **Stream Producer / Admin** running a live show with a second-screen **Creator Monitor**.

---

## 1. Install & Open (Native Mac App)

1. Download **`SHOWDECK-0.8.0-macos-arm64.dmg`** (Apple Silicon) or **`x64.dmg`** (Intel) from [GitHub Releases](https://github.com/funstuie-bit/showdeck/releases).
2. Drag **SHOWDECK.app** into **Applications** (replace the older version) and open it *(right-click → Open on first launch)*.
3. **Check:**
   - Opens inside its own **native macOS window** (no browser tab opened!).
   - Dock icon stops bouncing right away; clicking the Dock icon brings the SHOWDECK window to the front.
   - Starts calmly in **STANDBY** with zero demo spam.

---

## 2. Open the Second-Screen Creator Monitor

1. Click **Live Panel** in the left sidebar.
2. Click the blue **`🖥 Open Creator Monitor`** button in the top-right (or press **`⌘M`**).
3. **Check:** A **second native macOS window** pops open (**SHOWDECK — Creator Monitor**). Drag it to a second screen (or side-by-side) — notice the clean, giant typography with `A-` / `A+` zoom and `⛶ Fullscreen`.

---

## 3. Test Producer Controls → Creator Monitor Live Sync

1. On Screen 1 (**Producer Desk**), click **▶ Try Demo Mode** (or type any live TikTok `@handle` and click **Connect TikTok LIVE**).
2. Watch **Creator Monitor** on Screen 2 update instantaneously:
   - Clean, large live chat flows in (no `liked x1` spam!).
   - Gifts & new followers appear on the right rail so the creator never misses thanking anyone.
   - Diamonds, Goal %, Likes, Follows, and Top Gifter update live in the top strip.
3. **Spotlight a viewer comment:** Click **`★`** next to any chat message on Producer Desk → it pins straight to the top of the Creator Monitor. Click **Hide from overlay** to unpin it.
4. **Block a troll:** Click **`🚫`** next to any commenter → they are dimmed on your desk and blocked from appearing on the Creator Monitor and OBS.
5. **Send a private Producer Cue:** In the **Producer → Creator Cue** card on the right, type `"Wrap up in 5 mins!"` (or click any quick-cue pill) → watch the glowing **PRODUCER CUE** banner flash across the Creator Monitor *(private to the creator — never shown on OBS!)*. Click **Clear** to dismiss it.
6. Click **■ Stop Demo Mode** (or **■ Disconnect `@handle`**) in the left sidebar — confirm both windows return cleanly to standby.

---

## 4. Explore the Clean Workspace Tabs

In **Live Panel**, flip through the 4 tabs so nothing clutters your desk while live:
- **Producer Desk** — daily live screen (Chat, Stats, Private Cues, Soundboard).
- **Engage & Moderation** — Polls (`!vote`), Giveaways (`!enter`), Loyalty, GIF/video alerts, Moderation & TTS.
- **Rules & OBS Overlay** — Gift automation rules & OBS Browser Source URL builder.
- **Connections & OBS** — Twitch, Kick, YouTube Live, Chrome/Brave extension, and OBS WebSocket.

---

## 5. Quit Cleanly (Zero Leftover Windows or Tabs)

Close the main **SHOWDECK** window (red button), OR press **`⌘Q`**, OR right-click the Dock icon → **Quit**, OR click **`S.`** in the Mac menu bar → **Quit SHOWDECK**.
- **Check:** Both the main window AND the Creator Monitor window close immediately, the Dock icon disappears, and the local server stops completely — no browser tabs left behind.
