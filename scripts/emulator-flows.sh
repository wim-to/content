#!/bin/bash
# The emulator tests (docs/testing.md, "Emulator tests"): installs the debug APK on a running
# emulator and walks through the app the way a person does, keeping a screenshot of every step and
# a video. Run from the repository root with one emulator attached:
#
#   bash scripts/emulator-flows.sh [path/to/app-debug.apk] [out-dir]
#
# Results land in out-dir (default emulator-out): results.tsv, README.md, shots/*.png and *.xml
# (the screen as uiautomator sees it), video/*.mp4 and logcat.txt. Exits 1 when a check failed or
# the app crashed.
#
# The helpers at the top work for every app. The part under "App flows" is Content's own: add a
# flow for every fix a person can see. Nothing here signs in or adds a feed (the emulator has no
# account and the flows shouldn't depend on a website), so only what an empty, signed-out Content
# does is covered; see docs/testing.md.

set -u
APK=${1:-$(ls app/build/outputs/apk/debug/*.apk | head -1)}
OUT=${2:-emulator-out}
# The debug build's package: appId in app/build.gradle.kts plus ".debug".
PKG="$(sed -n 's/^val appId = "\(.*\)"$/\1/p' app/build.gradle.kts).debug"
UI="python3 scripts/emulator_ui.py"

mkdir -p "$OUT/shots" "$OUT/video"
: > "$OUT/results.tsv"
FLOW=start

log() { echo "[$(date +%H:%M:%S)] $*"; }

# result STATUS STEP DETAIL [SCREENSHOT]
result() {
  printf '%s\t%s\t%s\t%s\t%s\n' "$1" "$FLOW" "$2" "$3" "${4:-}" >> "$OUT/results.tsv"
  log "$1 [$FLOW] $2: $3"
}

dump() {
  adb shell uiautomator dump /sdcard/ui.xml > /dev/null 2>&1
  adb pull /sdcard/ui.xml "$OUT/ui.xml" > /dev/null 2>&1
}

# shot NAME: the screen and what uiautomator sees, as shots/NAME.png and shots/NAME.xml.
shot() {
  adb exec-out screencap -p > "$OUT/shots/$1.png"
  dump
  cp "$OUT/ui.xml" "$OUT/shots/$1.xml"
}

# tap LABEL [--contains]: taps the item with this text or description; false when it isn't there.
tap() {
  dump
  local at
  at=$($UI find "$OUT/ui.xml" "$@") || return 1
  adb shell input tap $at
  sleep 1.5
}

# check_tap STEP LABEL [--contains]
check_tap() {
  local step=$1; shift
  if tap "$@"; then
    shot "$FLOW-$step"
    result OK "$step" "tapped $1" "$FLOW-$step.png"
  else
    shot "$FLOW-$step-missing"
    result FAIL "$step" "not on screen: $1" "$FLOW-$step-missing.png"
  fi
}

# check_text STEP TEXT [SECONDS]: the text is on screen, within SECONDS (default 5); says how long it took.
check_text() {
  local start=$SECONDS limit=${3:-5}
  while :; do
    dump
    if $UI find "$OUT/ui.xml" "$2" --contains > /dev/null; then
      shot "$FLOW-$1"
      result OK "$1" "shows $2 after $((SECONDS - start)) s" "$FLOW-$1.png"
      return
    fi
    [ $((SECONDS - start)) -ge "$limit" ] && break
    sleep 0.5
  done
  shot "$FLOW-$1"
  result FAIL "$1" "doesn't show $2 within $limit s" "$FLOW-$1.png"
}

# check_gone STEP TEXT [SECONDS]: the text is no longer on screen, within SECONDS (default 5).
check_gone() {
  local start=$SECONDS limit=${3:-5}
  while :; do
    dump
    if grep -q "<hierarchy" "$OUT/ui.xml" && ! $UI find "$OUT/ui.xml" "$2" --contains > /dev/null; then
      shot "$FLOW-$1"
      result OK "$1" "no longer shows $2 after $((SECONDS - start)) s" "$FLOW-$1.png"
      return
    fi
    [ $((SECONDS - start)) -ge "$limit" ] && break
    sleep 0.5
  done
  shot "$FLOW-$1"
  result FAIL "$1" "still shows $2 after $limit s" "$FLOW-$1.png"
}

# check_type STEP TEXT: taps the first text field on screen and types TEXT into it.
check_type() {
  dump
  local at
  if at=$($UI field "$OUT/ui.xml"); then
    adb shell input tap $at
    sleep 1
    adb shell input text "${2// /%s}"
    sleep 1
    shot "$FLOW-$1"
    result OK "$1" "typed $2" "$FLOW-$1.png"
  else
    shot "$FLOW-$1-missing"
    result FAIL "$1" "no text field on screen" "$FLOW-$1-missing.png"
  fi
}

# pref FILE KEY: a string the app keeps in files/datastore/FILE (a Preferences DataStore).
pref() {
  adb exec-out run-as "$PKG" cat "files/datastore/$1" > "$OUT/prefs.pb" 2> /dev/null
  $UI pref "$OUT/prefs.pb" "$2"
}

back() { adb shell input keyevent KEYCODE_BACK; sleep 1.2; }

# start_app: (re)starts the app from scratch, as tapping its icon after it was closed.
start_app() {
  adb shell am force-stop "$PKG"
  adb shell am start -W -n "$ACT" > /dev/null
  sleep 3
}

# rotate 0|1: portrait (0) or landscape (1).
rotate() {
  adb shell settings put system accelerometer_rotation 0
  adb shell settings put system user_rotation "$1"
  sleep 3
}

rec_start() {
  adb shell screenrecord --bit-rate 6000000 --time-limit 170 "/sdcard/$1.mp4" &
  REC_PID=$!
  sleep 1
}

rec_stop() {
  adb shell pkill -INT screenrecord
  wait "$REC_PID" 2> /dev/null
  sleep 2
  adb pull "/sdcard/$1.mp4" "$OUT/video/" > /dev/null 2>&1
}

log "Installing $APK ($PKG)"
adb shell settings put global hide_error_dialogs 1
adb shell settings put global anr_show_background 0
adb shell settings put system screen_off_timeout 1800000
adb shell svc power stayon true
# A fixed clock in the status bar, so screenshots only differ where the app does.
adb shell settings put global sysui_demo_allowed 1
adb shell am broadcast -a com.android.systemui.demo -e command enter > /dev/null
adb shell am broadcast -a com.android.systemui.demo -e command clock -e hhmm 0930 > /dev/null
adb install -r -g "$APK" || { result FAIL install "adb install failed"; exit 1; }
ACT=$(adb shell cmd package resolve-activity --brief "$PKG" | tail -1 | tr -d '\r')
adb logcat -c

# ================================================================== App flows
# Throwaway check (never merged): a seeded library with one feed and two newsletter senders.
adb shell pm grant "$PKG" android.permission.POST_NOTIFICATIONS 2> /dev/null
pull_db() {
  rm -f "$OUT"/library.db*
  for f in library.db library.db-wal; do adb exec-out run-as "$PKG" cat "databases/$f" > "$OUT/$f"; done
}
FLOW=seed
start_app
check_text opens "Welcome to Content" 30
adb shell am force-stop "$PKG"
pull_db
python3 scripts/seed_check.py seed "$OUT/library.db" && result OK seeded "library filled"
adb push "$OUT/library.db" /data/local/tmp/library.db
adb shell chmod 644 /data/local/tmp/library.db
adb shell "run-as $PKG rm -f databases/library.db-wal databases/library.db-shm"
adb shell "run-as $PKG cp /data/local/tmp/library.db databases/library.db"
start_app
check_text count-everything "41 unread" 30
sleep 12

FLOW=button-unread
check_text everything "Mark all as read"
check_tap feed "Daily Feed"
check_text feed-count "30 unread"
check_text feed-button "Mark all as read"
check_tap feed-off "Daily Feed"
check_tap sender "Alpha News"
check_text sender-count "8 unread"
check_text sender-button "Mark all as read" 8

FLOW=button-all
check_tap all "All"
check_text sender-in-all "Alpha issue 1"
check_text sender-button "Mark all as read" 8
check_tap sender-off "Alpha News"
check_text everything "Mark all as read"
check_tap unread "Unread"

FLOW=scroll
check_tap settings "Settings"
check_tap feed-page "Feed"
check_tap switch "Mark as read on scroll"
check_tap back1 "Back"
check_tap back2 "Back"
check_tap feed "Daily Feed"
check_text count "30 unread"
rec_start scroll
for i in 1 2 3; do
  adb shell input swipe 540 1700 540 900 1800
  sleep 3
  shot "scroll-down-$i"
done
cp "$OUT/shots/scroll-down-3.xml" "$OUT/after.xml"
for i in 1 2 3 4 5 6; do adb shell input swipe 540 900 540 1800 600; sleep 1; done
sleep 2
rec_stop scroll
shot scroll-back-up
result OK back-up "see the screenshot" scroll-back-up.png
adb shell am force-stop "$PKG"
pull_db
if SAID=$(python3 scripts/seed_check.py passed "$OUT/library.db" "$OUT/after.xml"); then
  result OK only-passed-are-read "$SAID" scroll-down-3.png
else
  result FAIL only-passed-are-read "$SAID" scroll-down-3.png
fi
start_app

# ================================================================== End of the app flows

# ------------------------------------------------------------------ crashes
FLOW=health
adb logcat -d > "$OUT/logcat.txt"
if grep -E "FATAL EXCEPTION|ANR in $PKG" "$OUT/logcat.txt" > "$OUT/crashes.txt"; then
  result FAIL crashes "the app crashed or froze: see crashes.txt"
else
  result OK crashes "no crash or freeze in logcat"
fi
if adb shell pidof "$PKG" > /dev/null; then
  result OK running "the app still runs"
else
  result FAIL running "the app is gone"
fi

$UI report "$OUT/results.tsv" > "$OUT/README.md"
rm -f "$OUT/ui.xml" "$OUT/prefs.pb"
if grep -q "^FAIL" "$OUT/results.tsv"; then
  log "Some checks failed"
  exit 1
fi
log "All checks passed"
