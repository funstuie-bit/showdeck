# SHOWDECK — 5-Minute Test Script

Follow these steps in order to test every part of SHOWDECK without guessing.

---

## 1. Install & Open (macOS)

1. Download **`SHOWDECK-0.7.0-macos-arm64.dmg`** (Apple Silicon) or **`x64.dmg`** (Intel) from [GitHub Releases](https://github.com/funstuie-bit/showdeck/releases).
2. Drag **SHOWDECK.app** into **Applications**.
3. First launch only *(until Apple notarisation is enabled)*: right-click **SHOWDECK.app** → **Open** → **Open**.
4. **What you should see:**
   - The Dock icon stops bouncing right away (no stuck bounce).
   - A small **`S.`** icon appears in your top Mac menu bar.
   - Your browser opens to **SHOWDECK Launchpad** cleanly in **STANDBY** (no demo spam auto-starting!).
   - Clicking the Dock icon or **`S.`** in the menu bar re-opens SHOWDECK anytime.

---

## 2. Set Your Channel Look (30 seconds)

1. Click **Brand Kit** in the left sidebar.
2. Enter a channel name, pick an accent colour, and optionally drop a logo.
3. Watch the studio accent glow update immediately across the whole app.

---

## 3. Try Offline Demo Mode — and Stop It (1 minute)

1. Go to **Live Panel** (or click **▶ Try Demo Mode** on the Launchpad).
2. Click **▶ Try Demo Mode** — a bright amber **Demo Mode Active** banner appears at the top (and in the left sidebar).
3. Test the controls while Demo Mode runs:
   - Click any **Soundboard** pad (or press keys `1`–`3`).
   - Click **`★`** next to any chat message to spotlight it as a **Featured Comment** — click **Hide from overlay** to remove it.
   - Try the **Chat & Gifts** / **Chat Only** / **All (incl. likes)** pills at the top-right of the Live Feed.
4. Click **■ Stop Demo Mode** (either in the top banner OR right under `SHOWDECK.` in the left sidebar).
   - **Check:** Demo stops immediately, sidebar returns to **STANDBY**, and fake stats clear cleanly.

---

## 4. Connect a Real TikTok LIVE Stream — and Disconnect (1 minute)

1. Find any live TikTok handle (e.g. `@yourhandle` or any currently live creator).
2. In **Live Panel**, type the handle into `@tiktok_handle` and click **Connect TikTok LIVE**.
   - **Check:** A green **Connected to `@handle`** banner appears, previous Demo stats are zeroed out cleanly, and real live chat appears in the feed (with `liked x1` spam hidden by default under **Chat & Gifts**).
3. Click **■ Disconnect `@handle`** (in the green banner OR in the left sidebar) to leave the stream cleanly.

---

## 5. Test OBS Overlays & Games (1 minute)

1. Open **Games** in the sidebar.
2. Click **Spin Now!** under **Spin Wheel** and watch the embedded live preview spin and burst confetti.
3. Click **Copy URL** next to **Spin Wheel** (or **OBS Overlay Widget Builder** in **Live Panel**).
4. *(Optional, if OBS Studio is open)* Add a **Browser Source** in OBS (`1920×1080`), paste the copied URL, and click **Spin Now!** or **▶ Start** on the Subathon Timer — it animates live inside OBS.

---

## 6. Check Analytics & Quit Cleanly (30 seconds)

1. Open **Analytics** in the sidebar to view your recorded session stats, platform mix, and **Viewer Loyalty & Ranks** (`!points` and `!redeem`).
2. To **quit SHOWDECK completely**, use **any** of these three ways:
   - Click **⏻ Quit SHOWDECK** in the bottom-right footer bar (click once to arm, once to confirm), **OR**
   - Click **`S.`** in your top Mac menu bar → **Quit SHOWDECK**, **OR**
   - Right-click **SHOWDECK** in the Dock → **Quit** (or press `⌘Q`).
3. **Check:** The server stops, the Dock icon and `S.` menu bar icon disappear cleanly, and nothing is left running in the background.
