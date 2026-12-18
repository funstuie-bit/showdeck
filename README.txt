BACKSTAGE 0.2.0
================

A creator toolkit for live streamers. It runs entirely on your machine.
No account. No cloud. Nothing phones home.

Read this file in Notepad. Everything in this folder is plain text except
the bridge executable, and even that you can skip: scripts/start.sh or
scripts/run.windows.ps1 run the same bridge from source if you install
Bun (bun.sh).

WHAT IS HERE
  BACKSTAGE.app   double-click this (Mac); the app opens in your browser
  backstage.conf.example   rename to backstage.conf to save your settings
  ui/            the app (open it through the bridge, below)
  scripts/       launchers, the safety check, the packaging script
  sessions/      your stream logs appear here, one file per stream
  bridge/        the local server source (Bun/JavaScript, readable)

START IT
  Mac:     double-click BACKSTAGE.app
           (first time only: macOS asks about an app from the internet.
           Right-click BACKSTAGE.app, choose Open, then Open again.)
  Windows: run scripts/install.windows.ps1 once, then use the BACKSTAGE
           shortcut it makes (a plain-text script you can read first)
  Either way your browser opens http://127.0.0.1:7777 by itself. No
  terminal, no typing.

  To stop it: click "Stop the BACKSTAGE server" on the app's home page.

GO LIVE
  Rename backstage.conf.example to backstage.conf, remove the # before
  handle= and put your TikTok username there. Start again; that is it.
  You must be LIVE on TikTok at that moment.
  TikTok blocks some home IPs from room lookups; a free eulerstream.dev
  key pasted into the conf's key= line makes connects reliable. That is
  the only money involved, and it is optional.
  Never share backstage.conf once it has your key in it.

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
