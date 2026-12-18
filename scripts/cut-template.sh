#!/bin/sh
# ============================================================
#  BACKSTAGE cut script -- TEMPLATE
#  Plain text. Read every line before you run this file.
#
#  What it is: a hand-editable ffmpeg script that cuts clips out
#  of one recording, no re-encode. The Clips tool in BACKSTAGE
#  can generate a filled-in copy for you (CUT SCRIPT -> GENERATE);
#  this template is for doing it by hand.
#
#  Before you run it:
#    1. ffmpeg must be on your PATH. Check with:  ffmpeg -version
#    2. Put your recording's path on the RECORDING= line below.
#    3. Read every ffmpeg line. Nothing runs but ffmpeg.
#
#  Honest limitation: -c copy never re-encodes, so every cut
#  SNAPS TO THE NEAREST KEYFRAME -- a clip can start up to a few
#  seconds off the exact timecode. That is the trade for a cut
#  that takes a blink instead of minutes. If you need frame-exact
#  starts, run the commented re-encode line under each cut instead
#  (slower, it re-encodes that clip).
# ============================================================

# --- put your recording path here (keep the single quotes) ---
RECORDING='/path/to/your/recording.mp4'

# clip 1 -- example: rename, set your own -ss IN and -to OUT
ffmpeg -y -ss 00:00:10.000 -to 00:00:25.000 -i "$RECORDING" -c copy clip-01-example.mp4
# frame-exact alternative (re-encodes, slower):
# ffmpeg -y -ss 00:00:10.000 -to 00:00:25.000 -i "$RECORDING" -c:v libx264 -c:a aac clip-01-example.mp4

# clip 2 -- example
ffmpeg -y -ss 00:12:00.000 -to 00:12:30.000 -i "$RECORDING" -c copy clip-02-example.mp4
# frame-exact alternative (re-encodes, slower):
# ffmpeg -y -ss 00:12:00.000 -to 00:12:30.000 -i "$RECORDING" -c:v libx264 -c:a aac clip-02-example.mp4
