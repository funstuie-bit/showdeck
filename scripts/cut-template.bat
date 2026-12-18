@echo off
rem ============================================================
rem  BACKSTAGE cut script -- TEMPLATE
rem  Plain text. Read every line before you run this file.
rem
rem  What it is: a hand-editable ffmpeg script that cuts clips
rem  out of one recording, no re-encode. The Clips tool in
rem  BACKSTAGE can generate a filled-in copy for you
rem  (CUT SCRIPT then GENERATE); this template is for doing it
rem  by hand.
rem
rem  Before you run it:
rem    1. ffmpeg must be on your PATH. Check with:  ffmpeg -version
rem    2. Put your recording's path on the RECORDING= line below.
rem    3. Read every ffmpeg line. Nothing runs but ffmpeg.
rem
rem  Honest limitation: -c copy never re-encodes, so every cut
rem  SNAPS TO THE NEAREST KEYFRAME -- a clip can start up to a
rem  few seconds off the exact timecode. That is the trade for a
rem  cut that takes a blink instead of minutes. If you need
rem  frame-exact starts, run the commented re-encode line under
rem  each cut instead (slower, it re-encodes that clip).
rem ============================================================

rem --- put your recording path here (keep the quotes) ---
set "RECORDING=C:\path\to\your\recording.mp4"

rem clip 1 -- example: rename, set your own -ss IN and -to OUT
ffmpeg -y -ss 00:00:10.000 -to 00:00:25.000 -i "%RECORDING%" -c copy clip-01-example.mp4
rem frame-exact alternative (re-encodes, slower):
rem ffmpeg -y -ss 00:00:10.000 -to 00:00:25.000 -i "%RECORDING%" -c:v libx264 -c:a aac clip-01-example.mp4

rem clip 2 -- example
ffmpeg -y -ss 00:12:00.000 -to 00:12:30.000 -i "%RECORDING%" -c copy clip-02-example.mp4
rem frame-exact alternative (re-encodes, slower):
rem ffmpeg -y -ss 00:12:00.000 -to 00:12:30.000 -i "%RECORDING%" -c:v libx264 -c:a aac clip-02-example.mp4
