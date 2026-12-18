# Complement Features Implementation Plan

> **For Hermes:** Implement with the subagent-driven-development skill,
> task-by-task. Standing rules from the BACKSTAGE skill apply throughout:
> no build step, bridge binds 127.0.0.1 only, pure core modules are
> node-testable, controllers commit (children never run git), competitor
> product names never appear in tracked files.

**Goal:** Add the four features reviewed as the best complement to what
BACKSTAGE already does: a real overlay preset library, a bounded sound
queue, URL-parameterized overlay widgets (including a featured-message
widget), and like/gift-driven mini-games.

**Architecture:** Same split as every existing phase. New logic lands in
pure modules under `ui/js/core/` (fraction math, queues, scoring — imported
by `node --test`), new panels under `ui/js/tools/` self-registering via
`registerTool`, and the OBS widget route `#/overlay-live` grows params and
game modes without changing its no-param behavior. The only bridge change
is a tiny in-memory `/featured` endpoint for cross-page messaging (OBS's
embedded browser has its own storage, so localStorage cannot carry a
featured comment from the app page into the widget page).

**Tech stack:** unchanged. Vanilla ES modules, WebAudio, `node --test`
for the suite, browser_exec + vision for acceptance at 1600x900 (or
1920x1080 for widget routes).

**Order and why:** A (presets) is the highest-impact, zero-risk data add.
B (sound queue) is small and C/D build on it. C (widget params + featured
message) extends the widget route that D (games) then reuses. Each phase
ends with a commit and the suite green (`node --test bridge/tests/`).

---

## Phase A: Overlay preset library (4 presets → 20, dropdown → gallery)

Today `ui/js/core/presets.js` ships four full-frame presets
(starting-soon, brb, just-chatting, news-desk) consumed by a toolbar
`<select>` in `ui/js/tools/overlay.js` (built at line ~242, applied at
line ~668 via `cloneLayers`). The reference gallery products solve the
blank-canvas problem with content volume and categories, not features.

Rules for every new preset:
- Layers schema exactly as `ui/js/core/layers.js`: type in
  `['text','image','bars','rect']`, `x/y/w/h` fractions 0..1
  (x/y = layer CENTER), unique string `id`, numeric `z`, text layers carry
  `text/size/fill/accent/align/weight`.
- Brand placeholders (`{brand.name}`, `{brand.tagline}`) allowed; no other
  placeholders.
- Image-free (text/bars/rect only) so gallery previews render instantly.
- Every preset readable on a dark stream background.

### Task A1: preset metadata + schema test (TDD)

**Files:**
- Create: `bridge/tests/presets.test.js`
- Modify: `ui/js/core/presets.js`

1. Write the failing test: import `PRESETS` and (new export) `PRESET_META`;
   assert for every preset key: PRESET_META[key] exists with
   label/group/blurb strings; every layer has a known type, numeric
   x/y/w/h within 0..1, unique id within the preset, string `text` on
   text layers; every meta group is one of
   `['screens','lower-thirds','alerts','counters','frames']`.
2. Run `node --test bridge/tests/` → new file FAILS (PRESET_META undefined).
3. Add to presets.js:
   `export const PRESET_META = { key: { label, group, blurb } }` for the
   four existing presets (groups: screens, lower-thirds, lower-thirds,
   lower-thirds).
4. Suite green. Commit: `feat(presets): schema test + metadata for existing presets`.

### Task A2: six alert/counter presets

**Files:** Modify `ui/js/core/presets.js`; extend `bridge/tests/presets.test.js`.

Add, full layer JSON in the file:

- `follow-alert` (group alerts): centered stack — small caps label
  "NEW FOLLOWER" (size 0.03, y 0.42), big text "{brand.name} community +1"?? —
  NO: keep it brand-free, the alert shows the event at runtime; for the
  editor preset use placeholder text "Thanks for the follow!" (size 0.075,
  y 0.5, weight 900), accent bar under it (bars, accent true, y 0.565).
- `gift-alert` (alerts): "GIFT INCOMING" label + "Thanks for the {gift}!"
  center text + two flanking accent bars.
- `like-goal` (counters): "LIKE GOAL" small caps (y 0.5, size 0.028),
  "5,000 LIKES" big number text (y 0.56, size 0.09, weight 900), thin
  track bar full width at y 0.63.
- `follower-goal` (counters): same family; "FOLLOWER GOAL" +
  "200 / 500" + track.
- `tip-jar` (counters): left-corner card — rect plate + "TIP JAR" label +
  "Every coin counts" small text.
- `stream-end` (screens): "THAT'S A WRAP" big center + "{brand.tagline}"
  below + dim full-screen rect (opacity 0.35, z 0).

Test: assert the 6 new keys exist and meta groups match. TDD cycle. Commit:
`feat(presets): six alert/counter presets`.

### Task A3: ten more presets (lower-thirds, alerts, frames)

**Files:** Modify `ui/js/core/presets.js`; extend the test.

Add 10, following the same schema (brief per key, geometry worked out at
implementation time against the 1280x720 editor stage):

- `countdown` (screens): "STARTING IN" + "00:05:00" big mono-feel text.
- `winner-card` (alerts): centered plate + "WINNER" label + name text.
- `giveaway-raid` (alerts): "GIVEAWAY" label + "Type !join in the chat".
- `podcast-2up` (frames): two symmetric name plates left/right of center.
- `interview-third` (lower-thirds): name + role stacked plate, wider.
- `ticker-only` (lower-thirds): full-width bottom bar + one scrolling
  marquee text line.
- `minimal-corner` (frames): single small text bottom-right, no plate.
- `vertical-hero` (frames): centered column safe for 1080x1920
  (all layers within x 0.2..0.8, y 0.25..0.75).
- `banner-top` (frames): full-width top strip + one text line.
- `chat-plate` (frames): left-edge vertical plate sized for a chat area,
  no text (pure rect + accent edge).

Test: key count now 20, every key still validates. Commit:
`feat(presets): ten more presets across all groups`.

### Task A4: gallery picker in the overlay editor

**Files:** Modify `ui/js/tools/overlay.js` (toolbar select → button + modal).

1. Replace the preset `<select>` (line ~242) with an "Add from preset"
   button opening a scoped modal: grid of cards grouped by
   `PRESET_META[].group`, each card = label, blurb, and a live mini preview
   (a 176x99 div rendering `cloneLayers(PRESETS[key])` through the existing
   `renderDOM` at that container size).
2. Card click → same path as today: `layers = cloneLayers(name)`, then the
   existing history push + rerender (line ~668 region). Modal closes.
   Esc / backdrop click closes without applying.
3. Keep one-click undo working after an apply (verify `histUndo` path).

No test changes (UI-only). Commit: `feat(overlay): preset gallery modal replaces dropdown`.

### Task A5: Phase A acceptance

`./scripts/start.sh --mock`, browser at 1600x900:
- `#/overlay` → open gallery → cards render with previews → apply
  `gift-alert`, `minimal-corner`, `vertical-hero`; screenshot each.
- Undo after each apply restores the previous stage; reload persists
  the localStorage overlay.
- Suite green, bridge killed, `lsof -i :7777` empty. Commit (if fixes
  were needed): `fix(overlay): gallery acceptance fixes`.

---

## Phase B: Bounded sound queue (audio parity spec)

`ui/js/live/sounds.js` `play()` is fire-and-forget: overlapping sounds mix
and a burst of gift rules stacks into mush. The reference audio-queue spec
is: max 30 waiting clips, 2-minute cap per clip, an interrupt mode that
stops the current clip and clears the queue. Default behavior must stay
EXACTLY as today (immediate overlap) so no existing rule changes sound.

### Task B1: pure queue module (TDD)

**Files:**
- Create: `ui/js/core/sound-queue.js`
- Create: `bridge/tests/soundqueue.test.js`

`makeSoundQueue({ cap = 30, maxClipMs = 120000 })` returns
`{ push(item), pop(nowMs), stop(), size(), stats() }`:

- `push({ id, gain, mode })` — mode `'queue'` or `'interrupt'`.
  Interrupt: clears the playing slot AND the waiting list, returns the item
  for immediate play. Queue: FIFO append; when full, drop-OLDEST and
  increment `stats.dropped`.
- `pop(nowMs)` — returns the next item when the playing slot is free;
  a popped clip occupies the slot for
  `min(durMs, maxClipMs)` where durMs is supplied on the item
  (`item.durMs`, from `AudioBuffer.duration`). Slot frees automatically
  once `nowMs >= slotEnd`.
- `stop()` clears playing slot + waiting list.
- Pure: no timers, no DOM — the browser shell polls it.

Tests (write first, watch fail, then implement):
1. queue mode pops in FIFO order, slot blocks until slotEnd.
2. cap 30: 31st push drops the OLDEST, `stats.dropped === 1`.
3. interrupt clears a playing slot and 5 queued items, plays immediately.
4. `durMs` 300000 clips get slotEnd = start + 120000 (cutoff).
5. stop() empties everything; size() reflects waiting only.

Run: `node --test bridge/tests/soundqueue.test.js` → FAIL → implement →
PASS. Commit: `feat(core): bounded sound queue with interrupt + cutoff`.

### Task B2: sounds.js consumes the queue

**Files:** Modify `ui/js/live/sounds.js`.

- `play(id, gain = 1, opts = {})`: `opts.mode` undefined → current
  immediate behavior untouched. `opts.mode === 'queue'` → push with
  `durMs = buffer.duration * 1000`; `opts.mode === 'interrupt'` → queue
  interrupt.
- A `setInterval(…, 120)` drains `pop(Date.now())` into a
  `BufferSource` exactly like today's immediate path (stop clears the
  interval on the existing teardown path if one exists; otherwise the
  interval is created lazily on first queued play).
- New API member `stop()` → queue.stop() + stops the current source.
- Tests: none new (module is browser-only); suite stays green.

Commit: `feat(sounds): queue/interrupt playback modes, default unchanged`.

### Task B3: rule action gains `playback`, executor + editor UI

**Files:** Modify `ui/js/tools/live.js` (~line 591 executor; rules form).

- Executor: `sounds.play(a.id, gain, { mode: a.playback })` — rules.js
  `substituteAction` already spreads unknown fields, so the pure engine
  needs no change.
- Extend `bridge/tests/rules.test.js`: an action
  `{ do:'sound', id:'chime', playback:'queue' }` survives `apply()`
  substitution with `playback === 'queue'` intact.
- Rules editor form (live.js): sound action row gains a small select
  `playback` with options overlap (default) / queue / interrupt.

Commit: `feat(rules): sound actions gain queue/interrupt playback`.

### Task B4: Phase B acceptance

Mock bridge, 1600x900: create a gift rule with a queued sound, burst
gifts via `--mock-rate 5`, confirm via console timestamps that plays are
sequential, not stacked; an interrupt rule fires and mutes the rest;
reload keeps the rule. Suite green, port freed. Commit fixes if needed.

---

## Phase C: URL-parameterized widgets + featured message

The OBS route `ui/js/tools/overlay-live.js` hardcodes four corner widgets.
Goal: `?widgets=` selects a subset, `?theme=light` flips palette, and a
new `featured` widget shows one hand-picked comment from the app page.
Cross-page transport: OBS's embedded browser cannot see the app page's
localStorage, so the bridge relays it (in-memory, loopback only).

### Task C1: widget URL parser (TDD)

**Files:**
- Create: `ui/js/core/widget-url.js`
- Create: `bridge/tests/widget-url.test.js`

- `parseWidgetUrl(search)` where search is `location.search`-style
  (`'?widgets=likes,goal&theme=light&max=15&game=likerace'`) returns
  `{ widgets: null | ['likes','follow','gift','goal','featured'],
     theme: 'dark', max: 20, game: null }`:
  - `widgets` null when the param is absent (→ render all, today's
    behavior); unknown names are dropped; empty result after dropping →
    null (all).
  - `max` clamped 1..60, default 20.
  - `theme` only 'dark'|'light', anything else stays 'dark'.
  - `game` only 'likerace'|'giftdrop', else null.
- `buildWidgetUrl(base, opts)` inverse, omitting defaults so links stay
  short.

Tests: absent params → all-null defaults; unknown widget dropped;
`max=999` → 60; `theme=neon` → dark; round-trip
`build(parse('?widgets=gift,goal&max=5')) === '?widgets=gift,goal&max=5'`.

TDD cycle, commit: `feat(core): widget URL parse/build`.

### Task C2: overlay-live.js consumes params

**Files:** Modify `ui/js/tools/overlay-live.js`.

- On mount, parse once. `widgets === null` → build all four (unchanged).
  Otherwise build only the selected corner widgets; each corner keeps its
  existing position class.
- `theme=light` swaps the scoped CSS block's text/shadow colors (one
  class flag on the stage element).
- No other behavior change. Suite green (module is browser-only).

Commit: `feat(overlay-live): ?widgets= and ?theme= params, default all`.

### Task C3: bridge `/featured` endpoint

**Files:** Modify `bridge/src/server.js`; Create `bridge/tests/featured.test.js` (pure handler logic).

- server.js gains an in-memory `featured = null` with two routes:
  `POST /featured` (JSON body `{user, text}` → store + stamp `ts`,
  respond 204) and `GET /featured` (respond the object or 204 when empty).
  Loopback only by construction (the server already refuses other binds).
  Keep the handler logic in an exported pure function
  `makeFeaturedStore()` (set/get/reset) so node tests can drive it without
  sockets.
- Tests: set→get round-trip; get-before-set → null; text clamped to 300
  chars on set; user clamped to 80.

TDD cycle. Commit: `feat(bridge): in-memory /featured relay endpoint`.

### Task C4: featured widget + Feature button

**Files:** Modify `ui/js/tools/overlay-live.js`, `ui/js/tools/live.js`.

- overlay-live: `widgets` containing `featured` renders a centered
  bottom card ("FEATURED" small caps + user + text), polling
  `GET http://127.0.0.1:<port>/featured` every 2s, hidden when empty,
  300-char clamp on display.
- live.js: each comment-feed row gains a "★ Feature" button →
  `POST /featured` with that row's user/text. Errors surface via the
  existing status pill (`emitStatus('feature failed', 'err')`).

Suite green. Commit: `feat(live): star-to-feature a comment onto the widget`.

### Task C5: Phase C acceptance

Mock bridge; two browser tabs: app `#/live` and widget
`#/overlay-live?widgets=featured,goal&max=10`. Feature a mock comment →
widget shows it within ~2s; `?theme=light` screenshot vs dark screenshot;
unknown-widget URL (`?widgets=bogus`) falls back to all four. Ports freed.

Commit fixes if needed.

---

## Phase D: Like/gift-driven mini-games

The bridge already normalizes and logs likes and gifts; games are pure
presentation on top. Two games, both driven from the widget route.

### Task D1: games-core scoring (TDD)

**Files:**
- Create: `ui/js/core/games-core.js`
- Create: `bridge/tests/games.test.js`

- `makeLikeRace({ goal = 1000, milestones = [0.25, 0.5, 0.75, 1] })`
  → `{ onLike(count, now), progress(), reset(now) }`:
  - `onLike` adds count to a running total; returns the first NEWLY
    crossed milestone fraction (or null); each milestone fires once per
    cycle; crossing 1 completes the race and arms an auto-reset after
    `resetDelayMs = 4000`.
  - `progress()` → 0..1.
- `makeGiftDrop({ board = 10, dropQueue = 12 })`
  → `{ onGift(ev), top(n), drops() }`:
  - `onGift({user, gift, diamonds, count})` returns
    `{ user, gift, coins: diamonds * count }` queued for drop animation
    when the queue has room (oldest dropped when full), and credits the
    per-user leaderboard.
  - `top(n)` → `[{ user, coins }]` sorted desc, ties stable by first
    appearance, capped at n.

Tests (write first): milestone fires once and not again below it; like
burst crossing two milestones returns only the first; progress clamps at
1; auto-reset zeroes totals after resetDelayMs (pass `now` explicitly);
drop queue caps at 12; leaderboard sort + tie stability; coins math
(diamonds × count).

TDD cycle. Commit: `feat(core): like race + gift drop scoring`.

### Task D2: Games panel

**Files:**
- Create: `ui/js/tools/games.js`
- Modify: `ui/js/main.js` nav (add the link; do NOT registerTool a stub —
  the module self-registers on lazy import).

registerTool('games'): pick active game (none / like race / gift drop),
set like goal and gift board size, "Send test event" buttons (synthetic
event through the same bus path the live panel uses), and two copyable
widget links built with `buildWidgetUrl`:
`#/overlay-live?game=likerace` and `?game=giftdrop`. Config persists in
localStorage key `backstage.games`. Scoped `<style>` from the tool file,
nav icon next to Live.

Commit: `feat(tools): games panel with test events + widget links`.

### Task D3: game modes on the widget route

**Files:** Modify `ui/js/tools/overlay-live.js`.

- `?game=likerace`: center-bottom progress bar (same visual family as the
  goal widget) + milestone flash overlay (big text, 2s fade) + a small
  sounds instance (`makeSounds()`) playing `chime` per milestone and
  `airhorn` at completion, using queue mode.
- `?game=giftdrop`: bottom drop zone — each queued drop animates in via
  the existing ticker keyframes (60-item DOM cap like the live feed), plus
  a right-side leaderboard list from `top(10)`, coins formatted.
- `game` param present suppresses the four corner widgets (games are the
  show). Config (goal, board) read from `localStorage` — OBS and the app
  share the profile there only when the same browser opens both; document
  in the panel that the goal set in-app is the source of truth and the
  widget falls back to defaults (goal 1000, board 10) when it cannot see
  the key. (Same honest note the goal widget already carries.)

Commit: `feat(overlay-live): like race + gift drop game modes`.

### Task D4: Phase D acceptance

Mock bridge with `--mock-rate 5`: open `?game=likerace` in a 1920x1080
viewport → likes drive the bar, milestone flash + sounds fire, screenshot
mid-animation; open `?game=giftdrop` → drops animate, leaderboard fills and
sorts, screenshot. Verify the 60-item DOM cap under the 5/sec flood.
Suite green, bridge killed, port freed. Commit fixes if needed.

---

## Deliberately deferred (do not build now)

- **Widget HTML importer** (bring an existing OBS widget file in):
  only pays off when migrating from an incumbent toolchain; revisit if
  BACKSTAGE is ever shared beyond this desk.
- **Local neural TTS voices**: heavy deps for marginal gain over Web
  Speech; the audio budget is better spent on the queue.
- **Multi-platform chat capture**: 100+ DOM scrapers is the free
  incumbent's entire maintenance game; BACKSTAGE stays TikTok-first where
  the bridge already owns the events.
- **Sending chat replies**: needs a signed-in TikTok web session and
  scraping the private web endpoints; breaks silently and often, and the
  app's promise is that the bridge is the only fragile part.

---

## Budget

| Phase | New/modified files | Estimate |
|---|---|---|
| A presets | 1 new test, presets.js, overlay.js | ~2.5h |
| B sound queue | 2 new (core+test), sounds.js, live.js, rules test | ~1.5h |
| C widgets | 2 new (core+test), overlay-live.js, live.js, server.js, featured test | ~3h |
| D games | 2 new (core+test), games.js, main.js, overlay-live.js | ~3h |

Suite target after each phase: `node --test bridge/tests/` all green
(82 today, ~105 after all four phases).
