# SHOWDECK — 5-Minute Producer & Creator Test Script

Follow these steps to test SHOWDECK **v0.10.0** as a **Stream Producer / Admin** running a live show with a second-screen (or pinned floating) **Creator Monitor**.

---

## 1. Install & Open (Native Mac App)

1. Download **`SHOWDECK-0.10.0-macos-arm64.dmg`** (Apple Silicon) or **`x64.dmg`** (Intel) from [GitHub Releases](https://github.com/funstuie-bit/showdeck/releases).
2. Drag **SHOWDECK.app** into **Applications** (replace the older version) and open it *(right-click → Open on first launch)*.
3. **Check:**
   - Opens inside its own **native macOS window** with the bright **Slate Studio** theme (toggle **`☀ Light` / `☾ Slate`** anytime in the sidebar).
   - Dock icon stops bouncing right away; clicking the Dock icon brings the SHOWDECK window to the front.
   - Starts calmly in **STANDBY** with zero demo spam.

---

## 2. Open the Creator Monitor (2nd Screen or Pinned Float)

1. Click **Live Panel** in the left sidebar.
2. Click the blue **`🖥 Open Creator Monitor`** button in the top-right (or press **`⌘M`**).
3. **Check:**
   - A **second native macOS window** pops open (**SHOWDECK — Creator Monitor**).
   - Try **`📌 Pin`** (keeps Creator Monitor floating above other apps — shortcut `P` or `Window → Toggle Float on Top`) and **`◧ Compact`** (hides the right rail for single-screen floating — shortcut `C`).
   - Click **`?`** in the top-right to view the keyboard shortcuts (`/` search, `J`/`End` jump to latest, `Esc` dismiss spotlight/search, `+`/`-` text size, `F` fullscreen).

---

## 3. Test Live Viewers, Stream Clock, PK Battles & Auto-Highlights

1. On Screen 1 (**Producer Desk**), click **▶ Try Demo Mode** (or connect a live TikTok `@handle`).
2. Watch BOTH **Producer Desk** and **Creator Monitor** update together:
   - **Live Viewers** (with Peak count) and **Stream Duration Clock** (`⏱ 00:00:12`) tick live in the top bar.
   - **Auto-Highlights** tag questions (`?`) in blue, mentions/keywords in purple, and big gifts / coin drops in gold.
   - When a **TikTok PK Battle** triggers in Demo Mode (or via `Rules & OBS Overlay → Test Event Injector → battle`), the live **⚔ PK BATTLE** tug-of-war score bar appears automatically on both screens.
3. **Live Chat Search:** Press **`/`** on Creator Monitor (or type in the filter box above Producer Desk's feed) to filter chat instantly; press **`Esc`** to clear.
4. **Spotlight & Cue:** Click **`★`** next to any chat message to pin it; send a private **Producer → Creator Cue** on the right *(never shown on OBS!)*.
5. **Mid-stream join check:** Close Creator Monitor and reopen it (`⌘M`) while Demo Mode is running — all recent chat, gifts, viewers, stream clock, and stats hydrate immediately.

---

## 4. Test 1-Click Settings Backup & Restore

1. In **Live Panel**, open the **Connections & OBS** tab.
2. Under **Settings Backup & Restore**, click **`⬇ Export Backup (.json)`** — a native macOS Save Sheet lets you save `showdeck-backup-YYYY-MM-DD.json`.
3. Change a setting (e.g. a goal target or highlight keyword in **Engage & Moderation → 🛡 Moderation & TTS**), then click **`⬆ Import Backup (.json)`** and pick your saved file.
4. **Check:** All saved settings restore immediately and sync live to both the bridge and Creator Monitor.

---

## 5. Quit Cleanly (Zero Leftover Windows or Tabs)

Close the main **SHOWDECK** window (red button), OR press **`⌘Q`**, OR right-click the Dock icon → **Quit**, OR click **`S.`** in the Mac menu bar → **Quit SHOWDECK**.
- **Check:** Both the main window AND the Creator Monitor window close immediately, the Dock icon disappears, and the local server stops completely.
