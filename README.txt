BACKSTAGE 0.1.0
================

A creator toolkit for live streamers. It runs entirely on your machine.
No account. No cloud. Nothing phones home.

Read this file in Notepad. Everything in this folder is plain text except
the bridge executable, and even that you can skip: scripts/start.sh or
scripts/run.windows.ps1 run the same bridge from source if you install
Bun (bun.sh).

WHAT IS HERE
  ui/            the app (open it through the bridge, below)
  scripts/       launchers, the safety check, the packaging script
  sessions/      your stream logs appear here, one file per stream
  bridge/        the local server source (Bun/JavaScript, readable)

START IT
  Windows: double-click the BACKSTAGE shortcut after running
           scripts/install.windows.ps1, or run scripts/run.windows.ps1
  Mac:     sh scripts/start.sh --mock
  Then open http://127.0.0.1:7777

--mock fakes a live event stream so you can try every tool offline.
To go live for real: sh scripts/start.sh --handle yourtiktokhandle
(you must be live at that moment). TikTok blocks some home IPs from
room lookups; a free eulerstream.dev key passed with --key makes the
connection reliable. That is the only money involved, and it is optional.

HONEST LIMITS
  The TikTok LIVE connection is an unofficial community protocol, not a
  published API. It breaks sometimes; bridge/src/tiktok.js is the one
  file that changes when it does.
  The clip capture records in realtime: a 30-second clip takes 30 seconds
  of a tab staying in front. The ffmpeg script it writes instead is
  instant and is the better path.
  Keystroke triggers are not in this build.
  The safety check scripts are plain text. Open them and read them before
  you run anything, including this app.

UNINSTALL
  Delete this folder. That is all there is.
