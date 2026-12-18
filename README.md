# BACKSTAGE

A local-first creator toolkit for live streamers: overlay design, a live
control panel wired to TikTok LIVE, and a session log that marks your best
moments. Everything runs on your machine. No account, no cloud, no telemetry.

## Quickstart

Needs Bun (bun.sh). Then:

    ./scripts/start.sh --mock

Open http://127.0.0.1:7777. The mock bridge serves the UI and fakes a live
event stream, so you can try everything without going live.

## Real TikTok LIVE

    ./scripts/start.sh --handle yourhandle

The handle must be live at that moment. Event signing uses EulerStream
(eulerstream.dev): create a free API key there and pass it with
`--key <key>` or set `EULERSTREAM_API_KEY`. Without a key the free tier is
attempted; TikTok's own room lookups are tried first and TikTok blocks some
residential IPs, so if the connect fails, run `--mock` and check the error
text it prints.

## No terminal at all

The release zip (built by `scripts/package.sh`) carries `BACKSTAGE.app`:
double-click it, the bridge starts and your browser opens at the app by
itself. The Home page has a "Stop the BACKSTAGE server" button so quitting
needs no Terminal either. Persistent settings live in `backstage.conf`
(template: `backstage.conf.example`; CLI flags beat the file, and it can
hold your EulerStream key, so it is gitignored and never shared).

## What is in here

- **ui/**: the app. Plain ES modules, no build step, no external fetches.
  - Overlay: visual overlay editor. Layers are fractions, so one layout
    exports to PNG at 1920x1080, 1280x720 and 1080x1920 without redesign.
    20 presets in a gallery picker, grouped: screens, lower thirds,
    alerts, counters, frames. Every card previews live before you commit.
  - Live Panel: diamonds, likes, follows, shares, comments, a goal bar,
    top gifter, latest follower and the live feed. Sound rules pick a
    playback mode (overlap, queue, interrupt) and the queue is bounded,
    so a gift flood cannot stack audio forever. Star any comment to
    feature it on the overlay.
  - Overlay-live (`http://127.0.0.1:7777/#/overlay-live`): a transparent
    1920x1080 widget page for OBS browser sources. Add it as a browser
    source at 1920x1080 and the goal bar, follower and gift ticker track
    your stream live. URL params on the hash configure it:
    `?widgets=goal,follower,featured` picks widgets, `?theme=light`
    flips it onto a light stream, and `?game=likerace` or
    `?game=giftdrop` arms a live mini-game instead.
  - Games (`#/games`): configure the like race (goal, milestone sounds)
    and gift drop (drop zone, top-gifter leaderboard), then copy the
    widget URL straight into OBS. Test buttons fire synthetic events so
    you can rehearse without going live.
  - Brand: name, tagline, accent color and handles live in
    localStorage and inject everywhere via `{brand.name}` style
    placeholders. Export/import as JSON.
  - More tools (scene maker, thumbnail, clips, calendar, safety) land in
    later phases.
- **bridge/**: a Bun process that serves ui/ and speaks WebSocket at
  /events. Everything TikTok-specific is quarantined in bridge/src/tiktok.js
  and normalize.js, so when TikTok changes their protocol, one file changes.
- **sessions/**: one JSONL log per run, one event per line, timestamped.
  This is the timeline the future clip planner reads to find your spikes.

## Security posture

The bridge binds 127.0.0.1 only, hard-coded: both the CLI and the server
refuse any other bind and exit. The static server is path-traversal safe and
serves known content types only. No inbound port is ever exposed to the LAN.

Run `scripts/safety-check.unix.sh` (Mac/Linux) or
`scripts/safety-check.windows.ps1` (Windows) to list every listening port on
your machine and see the bridge show up as loopback-only. Plain text, read
them first, they only report.

## Honest limits

- The TikTok LIVE connection is an unofficial community protocol, not an
  API TikTok publishes or promises. It can break any day; when it does,
  `bridge/src/tiktok.js` is the one file to fix. Free-tier room lookups are
  IP-gated by TikTok; an EulerStream key makes connects reliable and costs
  money at volume.
- Keystroke injection (the "press this key when that gift lands" feature
  some LIVE tools have) is cut from this build. It needs OS-level permissions and
  is the one feature where a bad actor with a bug in your rule engine could
  type into any window you own. Rules can still carry `do:keys` actions;
  the executor logs them as disabled instead of pressing anything.
- The realtime 9:16 capture in the clips tool records as it plays: a 30s
  clip takes 30s, and it needs the tab in front. The ffmpeg cut script is
  the primary path; capture is the fallback when you have no recording.
- The Windows safety-check script is PowerShell, written and reviewed on a
  Mac: read it, then run it. Same plain-text rule as everything else here.

## Tests

    node --test bridge/tests/

## Layouts and brand data

All in the browser: localStorage for saves, file download/import for
portability. Nothing leaves your machine except the TikTok event pull
itself, which goes to TikTok and EulerStream only.
