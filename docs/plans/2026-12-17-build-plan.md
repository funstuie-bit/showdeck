# BACKSTAGE Build Plan

> **For Hermes:** Use subagent-driven-development skill to implement this plan task-by-task.

**Goal:** One downloadable, account-free creator toolkit that combines an offline seven-tool creator suite with live interactivity: a local bridge watches your TikTok LIVE and drives overlays, alerts, rules and auto-marked clips, all on the user's machine, nothing uploaded.

**Architecture:** A plain-ES-module web UI served by a local Node bridge over `http://127.0.0.1:7777`. The bridge connects read-only to TikTok LIVE via `tiktok-live-connector`, rebroadcasts normalized events over WebSocket at `/events`, logs every event to a JSONL session file, and owns the local-only actions (OBS scene switching, keystroke injection). The UI is one shared canvas layer engine with two renderers (DOM for live overlays, canvas for PNG export) and seven thin tool shells on top of it.

**Tech Stack:** Vanilla ES modules (no framework, no bundler), Bun (bridge runtime + single-exe compile), `tiktok-live-connector` + EulerStream signing, `ws`, obs-websocket v5, WebAudio + SpeechSynthesis, MediaRecorder + canvas.captureStream, @mediapipe/tasks-vision for the AI cutout, PowerShell/bash for the safety check.

**Working title:** BACKSTAGE (the machinery behind the fourth wall). Rename freely, it is one string in `ui/js/main.js` and one in the bridge banner.

---

## Ground rules (these decisions are already made, do not relitigate mid-build)

1. **No backend. No accounts. Nothing uploaded.** Every byte the user creates stays in localStorage or local files. The only network calls: TikTok LIVE read connection (bridge), EulerStream signing, model download on first cutout use, user's own OBS.
2. **One layer engine, two renderers.** Every visual tool (overlay, scene, thumbnail) is the same layer model rendered twice: as live DOM for OBS browser sources, and to canvas for PNG export. This kills the "screenshot the DOM" problem entirely.
3. **Protocol churn is contained.** All TikTok-specific code lives in `bridge/src/tiktok.js` and speaks one internal event schema. When TikTok breaks signing, exactly one file changes.
4. **Every phase ends runnable.** Each phase below has an acceptance check you can actually run. No phase depends on a later one existing.
5. **Plain text trust.** Every script the user runs (.bat, .ps1, .sh) is human-readable and says so on the page that links it. That copy is a feature, not decoration.

## Repo layout

```
backstage/
  docs/plans/2026-12-17-build-plan.md   (this file)
  ui/
    index.html
    css/app.css
    js/
      main.js                 tab router, tool registry
      store/brand.js          brand file: localStorage + JSON import/export
      store/templates.js      save/load template JSON files
      core/bus.js             in-page event bus
      core/layers.js          layer model + transforms (pure, node-testable)
      core/render-dom.js      DOM renderer
      core/render-canvas.js   canvas renderer + PNG export
      core/history.js         undo stack (pure)
      live/ws.js              bridge WebSocket subscriber + reconnect
      live/rules.js           trigger engine (pure, node-testable)
      live/tts.js             SpeechSynthesis wrapper + voice pick
      live/sounds.js          WebAudio sample player
      live/goalbar.js         likes/coins/follows counters
      tools/livepanel.js      live events debug + rules editor UI
      tools/overlay.js        overlay maker
      tools/scene.js          scene maker
      tools/thumb.js          thumbnail maker + cutout
      tools/clips.js           clip planner + MediaRecorder capture + autofind
      tools/post.js           post checker
      tools/calendar.js       calendar + .ics export
      tools/safety.js         safety check instructions page
  bridge/
    package.json
    src/
      index.js                CLI entry: --handle, --port, --obs
      server.js               static UI + /events WebSocket
      tiktok.js               connector + event normalization (churn box)
      obs.js                  obs-websocket v5 client (scene switch)
      keys.js                 optional keystroke injection via nut.js
      log.js                  JSONL session log
    tests/
      events.test.js          normalization fixtures
      rules.test.js           trigger engine (imports ui/js/live/rules.js)
      cutfile.test.js          cut script generation
      offset.test.js          recording offset sync math
      keying.test.js          green/plai keying pixel math (fixtures)
  scripts/
    safety-check.windows.ps1
    safety-check.unix.sh
    cut-template.bat           (generated per project at runtime, template here)
    cut-template.sh
    install.windows.ps1        Start-menu/desktop shortcut -> msedge --app
    run.windows.ps1            start bridge, then open app window
  assets/
    fonts/  overlays/  cutout/ (mediapipe model cached here after first fetch)
```

Ports: bridge UI + events on `127.0.0.1:7777` (HTTP and WS same origin, `/events`). OBS websocket default `4455`. Keystrokes Windows-first, Mac later.

Event schema (internal, stable):

```json
{"type":"gift","user":"sara_x","gift":"rose","diamonds":1,"count":1,"ts":1765512345678}
{"type":"like","user":"sara_x","count":15,"ts":1765512345679}
{"type":"follow","user":"sara_x","ts":1765512345680}
{"type":"share","user":"sara_x","ts":1765512345681}
{"type":"comment","user":"sara_x","text":"!tts hello","ts":1765512345682}
{"type":"subscribe","user":"sara_x","ts":1765512345683}
{"type":"system","text":"connected|reconnecting|rate-limited","ts":1765512345684}
```

Layer model (pure, shared by overlay/scene/thumb):

```js
// core/layers.js
export const LAYER_TYPES = ['image', 'text', 'bars', 'rect'];
export function newLayer(type) {
  return { id: crypto.randomUUID(), type, x: 0.5, y: 0.5, w: 0.3, h: 0.2,
           rot: 0, opacity: 1, text: '', font: 'Archivo Black', fill: '#ffffff',
           accent: false, src: null, z: 0 };
}
// transform: every geometric field is a 0..1 fraction of the canvas.
// renderers multiply by pixel dims. One model, any output size (16:9, 9:16, 1:1, 4:5).
```

---

## Phase 0: Repo kernel (brand store, bus, layers, renderers, PNG export)

### Task 0.1: UI skeleton + tab router
**Files:** Create `ui/index.html`, `ui/css/app.css`, `ui/js/main.js`.
**Steps:** Static shell: sidebar (HOME, MAKE: Overlay/Scene/Thumbnail, POST: Clips/Post/Calendar, PROTECT: Safety, LIVE: Panel), one `<main>` container. `main.js` exports `registerTool(id, {title, mount})` and lazily imports each tool module on first tab click.
**Acceptance:** `cd ui && python3 -m http.server 8080`, open page, tabs switch, empty panels.

### Task 0.2: Brand store
**Files:** Create `ui/js/store/brand.js`.
**Steps:** One object `{name, tagline, accent, textColor, logo (dataURL), handles: {kick, twitch, youtube, tiktok, facebook, instagram}}`. `load()`, `save()` (localStorage key `backstage.brand`), `exportFile()` (Blob download of JSON), `importFile(file)` (FileReader). Every other module imports this, never localStorage directly.
**Acceptance:** Fill fields, reload page, values persist. Export and import round-trips.

### Task 0.3: Event bus + history
**Files:** Create `ui/js/core/bus.js`, `ui/js/core/history.js`.
**Steps:** bus: `on(topic, fn)` / `emit(topic, payload)` / `off`. history: `push(state)`, `undo()`, `redo()`, capped at 100 snapshots.
**Tests:** `bridge/tests/history.test.js` with node:test, imports the pure module, asserts cap and undo. Run `node --test bridge/tests/`.
**Acceptance:** `node --test bridge/tests/` passes (this is the first test run; node runs it, no Bun needed for tests).

### Task 0.4: Layer engine + canvas renderer + PNG export
**Files:** Create `ui/js/core/layers.js`, `ui/js/core/render-canvas.js`.
**Steps:** `renderCanvas(layers, {w, h, accent, brand}, canvas)`: clears, draws in z order. Text: fillText with brand font stack. Image: `Image` objects decoded and cached by src. PNG: `canvas.toBlob()` download helper `exportPNG(name)`.
**Acceptance:** Dev console: build 3 layers programmatically, call render at 1920x1080, download opens a correct PNG.

### Task 0.5: DOM renderer
**Files:** Create `ui/js/core/render-dom.js`.
**Steps:** Same signature as canvas renderer but produces absolutely-positioned DOM nodes inside a given container. Used by the live overlay (OBS reads it as a browser source) and by editors for interactive preview. Pointer events off by default, on when `{editable:true}`.
**Acceptance:** Same 3 layers render identically (within tolerance) at DOM and canvas at 1080p. Eyeball check side by side.

**Commit:** `git init` done, first commits per task: `feat(ui): kernel: router, brand store, layer engine, dual renderers`.

---

## Phase 1: The bridge (static server + LIVE connection + events + session log)

### Task 1.1: Bun project + static server + WebSocket
**Files:** Create `bridge/package.json`, `bridge/src/server.js`, `bridge/src/index.js`.
**Steps:** Bun + ws. Server serves `../ui` at `http://127.0.0.1:7777`, upgrades `/events` to WebSocket, broadcasts JSON strings to all sockets. CLI: `bun run bridge/src/index.js --handle someone --port 7777 --obs 127.0.0.1:4455 --obs-pass ''`.
**Code core:**
```js
// server.js
import { WebSocketServer } from 'ws';
import { createServer } from 'node:http';
import { extname } from 'node:path';

export function start({ uiDir, port, onClient }) {
  const srv = createServer((req, res) => {
    const url = req.url === '/' ? '/index.html' : req.url;
    const file = new URL(uiDir + url).pathname;
    try { res.writeHead(200, {'content-type': mime(extname(file))});
          Bun.file(file).stream().pipe(res); }
    catch { res.writeHead(404).end(); }
  });
  const wss = new WebSocketServer({ server: srv, path: '/events' });
  wss.on('connection', ws => onClient?.(ws));
  srv.listen(port, '127.0.0.1');
  return { wss, srv };
}
```
**Acceptance:** `bun bridge/src/index.js`, open `http://127.0.0.1:7777`, page serves; `websocat ws://127.0.0.1:7777/events` connects.

### Task 1.2: TikTok connector (the churn box)
**Files:** Create `bridge/src/tiktok.js`.
**Steps:** First run `npm view tiktok-live-connector version` and pin that exact version. Read the pinned README and confirm the constructor name and event payload shapes before writing beyond the skeleton below, they renamed things between majors. The module's contract with the rest of the repo is ONLY the internal schema, so verify-then-write costs one minute and saves an hour.
```js
// tiktok.js: VERIFY constructor name against the pinned README.
// v2 shape is approximately: new TikTokLiveConnection(handle, opts)
import { TikTokLiveConnection } from 'tiktok-live-connector';

const norm = { gift: e => ({type:'gift', user:e.user?.uniqueId, gift:e.giftName,
                             diamonds:e.diamondCount, count:e.repeatCount, ts:Date.now()}),
              chat:  e => ({type:'comment', user:e.user?.uniqueId, text:e.comment, ts:Date.now()}),
              like:  e => ({type:'like', user:e.user?.uniqueId, count:e.likeCount, ts:Date.now()}) };

export function connect(handle, emit, status) {
  const conn = new TikTokLiveConnection(handle, { enableExtendedGiftInfo: true });
  for (const [ev, fn] of Object.entries(norm)) conn.on(ev, e => emit(fn(e)));
  conn.on('follow',  e => emit({type:'follow', user:e.user?.uniqueId, ts:Date.now()}));
  conn.on('share',   e => emit({type:'share',  user:e.user?.uniqueId, ts:Date.now()}));
  conn.on('subscribe',e=>emit({type:'subscribe',user:e.user?.uniqueId, ts:Date.now()}));
  conn.on('disconnected', () => status('reconnecting'));
  return conn.connect().then(r => { status('connected'); return r; });
}
```
Signing: the connector needs EulerStream credentials. Free tier exists, paid tier removes rate limits. Create `.env` (gitignored) with `EULERSTREAM_API_KEY`. Document self-hosting the signer as the fallback in the README, one paragraph, do not build it now.
**Tests:** `bridge/tests/events.test.js`: feed recorded fixture payloads through each normalizer, assert internal schema fields.
**Acceptance:** `bun bridge/src/index.js --handle <any live creator>` prints `connected`, events stream to `websocat` in real time while the live is running.

### Task 1.3: Session log
**Files:** Create `bridge/src/log.js`.
**Steps:** Append every normalized event as one JSONL line to `sessions/YYYY-MM-DD-HANDLE.jsonl` next to the repo. Rotation: one file per bridge start.
**Acceptance:** Run bridge against a live for 60s, file contains readable JSONL, `wc -l` roughly matches event count in the UI panel.

### Task 1.4: UI live panel
**Files:** Create `ui/js/live/ws.js`, `ui/js/tools/livepanel.js`.
**Steps:** `ws.js`: connect `ws://127.0.0.1:7777/events`, exponential reconnect (1s to 30s cap), re-emit onto `bus` as `live:*`. Panel: last 100 events list, colored by type, counters (gifts/min, likes/min, viewers est), bridge status pill (green/yellow/red from `system` events).
**Acceptance:** Open the panel during a live, events tick in. Kill the bridge, pill goes red, restart bridge, pill goes green without page reload.

**Commit per task.** Phase 1 end state: the demo loop works. `bun bridge/src/index.js --handle X` + browser = live event firehose on your machine.

---

## Phase 2: Overlay maker v1 (static presets + live widgets)

### Task 2.1: Preset system + brand injection
**Files:** Create `ui/js/tools/overlay.js`.
**Steps:** Platform presets (Kick/Twitch/YouTube 1920x1080, TikTok/Shorts/Reels 1080x1920). Layout presets as layer arrays: ANCHOR DESK, FIELD REPORT, SPLIT SCREEN, ROUNDTABLE. Every text layer resolves `{brand.name}`, `{brand.tagline}`, `{brand.accent}` at render time. Palette row (5 hardcoded palettes + custom accent from brand).
**Acceptance:** Switching platform re-renders same layout at new dims without text drift (fields are fractions, Task 0.4 pays off here).

### Task 2.2: PNG export sets
**Files:** Modify `ui/js/tools/overlay.js`, uses `core/render-canvas.js`.
**Steps:** Export the full-frame PNG and the three see-through pieces (lower third, name tag, end card) by rendering the same layer list with a clip rect each. Filename pattern `overlay-<platform>-<layout>-<piece>.png`.
**Acceptance:** 4 PNGs, see-through regions actually alpha-0 (check with `sips -g hasAlpha` or open in Preview with checkerboard).

### Task 2.3: Live widgets (ticker, gift banner, goal bar)
**Files:** Create `ui/js/live/goalbar.js`, modify `ui/js/tools/overlay.js`.
**Steps:** Overlay DOM renderer gains three live nodes: ticker (rotating lines: brand lines + last 5 comments), gift banner (last gift name + user, 5s fade), goal bar (cumulative likes + diamonds from session start, animated width). All driven by `bus.on('live:*')`, all pure DOM/CSS animation, no canvas needed live.
**Acceptance:** With the bridge running against a live: add `http://127.0.0.1:7777/#overlay-live?preset=anchordesk` as an OBS browser source, see the ticker move and gift banner fire on real gifts. This is the first OBS-visible moment. Screenshot it, it is the demo thumbnail.

---

## Phase 3: Rules engine (gift-trigger actions, but local)

### Task 3.1: Pure trigger engine
**Files:** Create `ui/js/live/rules.js`.
**Steps:** Rule shape:
```js
{ id, when: {type:'gift'|'comment'|'like'|'follow'|'share'|'subscribe',
             name?: 'rose', gte?: 30, command?: '!tts'},
  then: [ {do:'sound', id:'airhorn'},
          {do:'tts', text:'thanks {user}'},
          {do:'alert', preset:'lion', seconds:8},
          {do:'obs', scene:'Talking Head'},
          {do:'goal', target:'coins', add:'diamonds'},
          {do:'keys', macro:'f3'} ],
  cooldown: 10 }
```
`match(rule, event)` pure function, `apply(rule, event, ctx)` returns action list (ctx does the substitution of `{user}`). Cooldown per rule id.
**Tests:** `bridge/tests/rules.test.js` (node:test, imports the same ESM file, no DOM imports allowed in rules.js): 8 cases minimum (gift match, gte threshold, command prefix, cooldown blocking, substitution).
**Acceptance:** `node --test bridge/tests/` green.

### Task 3.2: Action executors
**Files:** Create `ui/js/live/sounds.js`, `ui/js/live/tts.js`, modify `ui/js/tools/livepanel.js`.
**Steps:** sounds: WebAudio, decode cached AudioBuffers, `play(id)` with per-sound gain. tts: `speechSynthesis` with voice picker, rate 1.1, queue with max length 5 (chat spam protection). Executor map: sound/tts/alert run in page, obs/keys forward over a second WS path `/actions` to the bridge.
**Acceptance:** Rules editor with a TEST button per rule: fires the full then-chain locally. Type a `!tts` comment via the debug event injector, hear it.

### Task 3.3: Bridge action side (OBS + optional keys)
**Files:** Create `bridge/src/obs.js`, `bridge/src/keys.js`, modify `bridge/src/server.js`.
**Steps:** obs: obs-websocket v5, `Identify` with plain or sha256 password, `SetCurrentProgramScene` by name. keys: nut.js, Windows only, macro table, feature-flagged OFF by default with a loud warning + the plain-text promise.
**Acceptance:** Rule `when gift lion then obs scene Wheel` switches scenes in OBS live.

**Phase 3 end state:** the rules demo. A gift on your live makes noise, speaks, changes your OBS scene. Nothing was uploaded anywhere.

---

## Phase 4: Scene maker + thumbnail maker (shared engine pays twice)

### Task 4.1: Scene editor
**Files:** Create `ui/js/tools/scene.js`.
**Steps:** Layer list sidebar (add image/text/bars), click-drag move on DOM preview (editable mode), arrow-key nudge, wheel = scale, undo/redo via history. Templates: blank, breaking news, versus, behind bars, starting soon. Template save/load via `store/templates.js` (JSON files, same round-trip as brand).
**Acceptance:** Build a "starting soon" scene from the template, change text, export PNG, undo returns to template state.

### Task 4.2: Thumbnail maker with keying
**Files:** Create `ui/js/tools/thumb.js`.
**Steps:** Fixed 1280x720 canvas. Before/after split preset. Sliders map to layer fields. Keying in canvas, three modes. Green/blue: YCbCr chroma distance (the pixel function is the whole algorithm, test it on fixtures):
```js
export function chromaDist(px) { // px = [r,g,b,255]
  const cb = 128 - 0.168736*px[0] - 0.331264*px[1] + 0.5*px[2];
  const cr = 128 + 0.5*px[0] - 0.418688*px[1] - 0.081312*px[2];
  return Math.hypot(cb-BCB, cr-BCR); // BC* = chroma of the picked key color
}
// alpha = dist < t1 ? 0 : dist > t2 ? 255 : lerp
```
Plain wall: flood fill from the four corners with RGB tolerance, feather via the same t1/t2 ramp at fill edges.
**Tests:** `bridge/tests/keying.test.js`: synthetic 8x8 ImageData fixtures (green square on red), assert alpha pattern after key.
**Acceptance:** Drop a webcam still against a wall, key it, composite over gameplay, export PNG.

### Task 4.3: AI cutout (internet once)
**Files:** Modify `ui/js/tools/thumb.js`.
**Steps:** @mediapipe/tasks-vision `ImageSegmenter` (selfie model). First use fetches the model, then cache it: `caches.open('backstage-models')` + `cache.put`, subsequent loads go straight to Cache API, zero network. UI text mirrors the project's honesty rule: "internet once for the AI cutout's first use".
**Acceptance:** Work offline (Wi-Fi off), cutout still runs from cache. That sentence goes in the product copy.

---

## Phase 5: Clip planner (the feature neither product has)

### Task 5.1: Marking + MediaRecorder capture
**Files:** Create `ui/js/tools/clips.js`.
**Steps:** Load local recording via `URL.createObjectURL`, in/out marks, clip list. Capture path: render 9:16 crop with blurred fill to an offscreen canvas, `canvas.captureStream(30)`, merge the original audio: `video.captureStream()`'s audio tracks added to the recorded stream, `MediaRecorder` with `isTypeSupported('video/mp4;codecs=avc1')` else WebM. Keep-tab-in-front warning, 0.5s pad option.
**Acceptance:** Cut a 30s clip from a 10-min recording, plays vertically with audio, ~30s wall clock.

### Task 5.2: ffmpeg cut files
**Files:** Create `scripts/cut-template.bat`, `scripts/cut-template.sh`, generation code in `ui/js/tools/clips.js`.
**Steps:** Generate one .bat/.sh per session with every marked clip as an ffmpeg `-ss/-to -c copy` line. No re-encode.
**Tests:** `bridge/tests/cutfile.test.js`: clip list in, assert exact .bat text out.
**Acceptance:** Run the .bat against the recording on Windows or the .sh here, clips appear, frame-exact.

### Task 5.3: Auto-mark from the session log (the demo-worthy bit)
**Files:** Modify `ui/js/tools/clips.js`.
**Steps:** Load the bridge's JSONL. Offset sync: at stream start the UI offers a "marker" button that fires a full-screen flash alert and logs the ts. After the stream: user scrubs to the flash in the recording, hits ALIGN, offset = flashVideoTime - flashEventTs. Every event's video time = `ts - offset`. Score function: gift diamonds x10, follow x5, comment rate spikes (rolling 30s window, z-score > 2.5), share x5. Pre-mark top N moments as draft clips.
**Tests:** `bridge/tests/offset.test.js`: given event list + two alignment pairs, assert clip windows.
**Acceptance:** 60-min test recording, auto-mark finds the lion gift within a second. Show the marked timeline in the demo video.

---

## Phase 6: Post checker + calendar (quick wins, port the proven pattern)

### Task 6.1: Post checker
**Files:** Create `ui/js/tools/post.js`.
**Steps:** Title/caption inputs, per-platform counters (hardcoded limits table with source-link comments), advertiser-word flag list (kill/shot/dead), hashtag sets in localStorage, "add my handles line" from brand, copy buttons.
**Acceptance:** Paste a 3,000-char caption, YouTube row green, TikTok/Insta rows red, flag word highlighted.

### Task 6.2: Calendar + .ics
**Files:** Create `ui/js/tools/calendar.js`.
**Steps:** Entries in localStorage, week view, drag to move, export selected as .ics (VEVENT with DTSTART/DTEND/DESCRIPTION). Recurring weekly entries as RRULE:FREQ=WEEKLY.
**Acceptance:** Export, open the .ics in macOS Calendar, event lands.

---

## Phase 7: Safety check (extends to cover the bridge itself)

### Task 7.1: Scanner scripts
**Files:** Create `scripts/safety-check.windows.ps1`, `scripts/safety-check.unix.sh`.
**Steps:** PowerShell: `Get-NetTCPConnection -State Listen`, join owning process names, classify: RISK (RDP 3389, VNC 5900, OBS-WS 4455, bridge 7777 if bound to non-loopback), CHECK (other LAN-reachable), FINE (loopback-only). Probe LAN exposure: test the RISK ports from a second machine line in the report instructions. Output: `report.html` written next to the script, plain readable markup. The UI page (`tools/safety.js`) is instructions + download links + "open it in Notepad first" trust copy, and a self-check the bridge runs at startup: refuse to bind anything except 127.0.0.1, log the bind loudly.
**Acceptance:** Run on Windows: report lists OBS-WS as CHECK/RISK depending on your OBS settings, bridge port listed as FINE (loopback).

### Task 7.2: Bridge self-check
**Files:** Modify `bridge/src/index.js`.
**Steps:** Startup asserts listen host is loopback, refuses otherwise. Warns if obs-websocket password is empty.
**Acceptance:** Change bind to 0.0.0.0 in a test build, bridge exits with the warning.

---

## Phase 8: Packaging + distribution

### Task 8.1: Single-exe bridge
**Files:** `bridge/package.json` scripts.
**Steps:** `bun build --compile bridge/src/index.js --target=bun-windows-x64 --outfile dist/BackstageBridge.exe` and `--target=bun-darwin-arm64`. The exe embeds the ws module. Test the Windows exe on a real Windows box (or a VM), do not trust cross-compile blind.
**Acceptance:** Fresh Windows machine with no Bun/Node: run exe, bridge serves UI.

### Task 8.2: Windows install (the "installs as an app" trick)
**Files:** Create `scripts/run.windows.ps1`, `scripts/install.windows.ps1`.
**Steps:** install.ps1: copies folder to `%LOCALAPPDATA%\Backstage`, creates Start-menu + desktop shortcuts to `powershell -WindowStyle Hidden -File run.windows.ps1`. run.ps1: starts bridge exe (if not running), then `msedge --app=http://127.0.0.1:7777` (fallback `chrome` if no Edge). Result: own window, Start menu entry, desktop icon, uses the Edge Windows already ships. Zero runtime bundled.
```powershell
# install.windows.ps1 (core)
$ws = New-Object -ComObject WScript.Shell
$lnk = $ws.CreateShortcut("$env:APPDATA\Microsoft\Windows\Start Menu\Programs\Backstage.lnk")
$lnk.TargetPath = "powershell.exe"
$lnk.Arguments = "-WindowStyle Hidden -File `"$env:LOCALAPPDATA\Backstage\run.windows.ps1`""
$lnk.IconLocation = "$env:LOCALAPPDATA\Backstage\icon.ico"
$lnk.Save()
```
**Acceptance:** Run install on the Windows box: Start menu launches the app window with bridge up. This is the moment the product stops feeling like a web page.

### Task 8.3: Ship shape
**Files:** `dist/` zip layout + README.
**Steps:** Zip: `ui/`, `bridge exe`, `scripts/`, `README.txt` (human, plain, the Notepad promise), `CHANGE URL.txt` pointing at the product page. Sell as a digital product on the storefront of your choice. Add a bridge update check: on start, GET a version JSON at a URL you control (GitHub raw is fine), warn if stale. That is your entire update infrastructure.
**Acceptance:** Fresh-machine unzip test, full loop: install, connect handle, go live, gift fires alert.

---

## Phase 9: Hardening and honesty

### Task 9.1: Offline mode
**Steps:** Every tool works with the bridge dead: `live/ws.js` failure must degrade to a quiet banner, never a broken page. Test all seven tools with bridge stopped.
### Task 9.2: Event flood protection
**Steps:** Bridge coalesces likes (max 1 event/sec/user batched), drops events older than 5s under overload, UI rules engine has per-rule cooldown (already) plus a global TTS queue cap (already). Test with a bot sim: `bun bridge/tests/flood.sim.js` emitting 500 events/sec for 10s, UI stays responsive.
### Task 9.3: The copy pass
**Steps:** Every screen gets one honest line answering the obvious objection, the reference products' habit and the actual quality gap. Example set: safety check ("plain text script, open it in Notepad first"), clip capture ("this is a realtime recording of its own canvas, 60s clip = 60s"), signing ("this uses TikTok's unofficial LIVE protocol, it will break sometimes, here is what that looks like").

---

## Risk register (rated, with the fix)

1. **TikTok protocol/signing breaks** (certain, timing unknown). Churn box is one file. Update check warns stale bridges. EulerStream paid tier for reliability. This is the standing maintenance tax every LIVE-tool maker pays, there is no escape, only containment.
2. **MediaRecorder quirks** (likely): dropped frames when tab hidden, timer drift on long clips. Fix: keep-tab-in-front copy, warn at >2min clips, offer the ffmpeg path as the clean alternative.
3. **Keystroke injection** (moderate): SmartScreen fear on Windows, TCC pain on Mac. Fix: feature-flagged off, Windows-first, loud plain-text disclosure.
4. **Keying quality on messy walls** (moderate): chroma ramp tuning UI, plus the AI cutout as the escape hatch.
5. **Cross-compiled exe behaves differently** (low but embarrassing when it happens): real Windows box test in Task 8.1, no exceptions.
6. **Storefront ToS on digital tools** (low): read the seller terms before launch, have a fallback page ready.

## Cut list, in order, if time-boxed

1. Cut keys.js (game triggers) entirely. Ship without it.
2. Cut calendar and .ics. Post checker stays, it is 2 hours.
3. Cut scene maker (overlay maker covers 80% of its use with presets).
4. Cut plain-wall keying, keep green/blue + AI cutout.
5. Never cut: bridge + live panel + overlay live widgets + rules + auto-mark. That five is the product nobody else has. Offline suites exist. Live tools exist. The combination with auto-marked clips does not.

## Effort estimate (solo + AI-assisted, evening sessions)

- Phase 0: 2-3 evenings. Phase 1: 2 evenings (the connector README verification is the only research spike). Phase 2: 2-3 evenings. Phase 3: 2 evenings. Phase 4: 3 evenings. Phase 5: 3-4 evenings (MediaRecorder will eat one of them). Phase 6: 1 evening. Phase 7: 1-2 evenings. Phase 8: 1-2 evenings + a Windows box session. Phase 9: ongoing.
- First demo-able (bridge + panel + live overlay): after Phase 2, roughly a week of evenings. Full product: 3-4 weeks part-time.
- The demo video writes itself at Phase 5: overlay fires on a real gift, then the clip planner finds that exact gift in the recording and marks it. Nobody else's tool does that loop.

## Execution

Implement task-by-task with subagent-driven-development: fresh subagent per task, spec-compliance review, then code-quality review, disk-verified file writes before any self-report is trusted. Phases 0 through 2 first as one batch, then reassess.
