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
# account and the flows shouldn't depend on a website): they walk through an empty, signed-out
# Content, and at the end through one filled by scripts/emulator_seed.py; see docs/testing.md.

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

# tap LABEL [--contains] [--top|--bottom]: taps the item with this text or description (--top: the highest
# one, such as a chip and not the same name in the list; --bottom: the lowest, such as a tab); false when it isn't there.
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
# Content's own checks. The emulator has no Content account and the flows add no feed, so Content
# starts empty and signed out: the Welcome screen, Saved, Search, the Add sheet and Settings.

# Android's own permission popup would cover the first screen; the install already grants it.
adb shell pm grant "$PKG" android.permission.POST_NOTIFICATIONS 2> /dev/null

# open_settings: the cogwheel at the end of the search bar, then Settings' main page.
open_settings() {
  check_tap settings "$1"
  check_text settings-page "$2" 10
}

# ------------------------------------------------------------------ start
# The first screen: no feeds and no account, so Content offers an account first, then this device only.
FLOW=start
start_app
adb shell am broadcast -a android.intent.action.CLOSE_SYSTEM_DIALOGS > /dev/null
check_text opens "Welcome to Content" 30
check_text body "Create an account or sign in"
check_text without-account "Or start on this device only"
check_text add-feed "Add feed"
check_text import "Import from another reader"
check_text tabs "Saved"

# ------------------------------------------------------------------ Saved
FLOW=saved
check_tap tab "Saved"
check_text to-read "Nothing to read" 10
check_text hint "Press and hold a feed article"
check_tap all "All"
check_text all-empty "Nothing here"
check_tap to-read-again "To read"
check_text to-read-back "Nothing to read"
check_tap feed "Feed"
check_text welcome "Welcome to Content" 10

# ------------------------------------------------------------------ Search
FLOW=search
check_tap open "Search articles"
check_text start "Search your feeds" 10
check_type typed "hello"
check_text nothing "Nothing found" 10
# The line under "Nothing found" stays above the keyboard.
check_text nothing-line "No article contains" 5
check_tap back "Back"
check_text welcome "Welcome to Content" 10

# ------------------------------------------------------------------ the Add sheet
FLOW=add
rec_start add
check_tap plus "Add"
check_text choices "RSS feed" 10
check_text newsletter "Newsletter feed"
check_text article "Keep an article to read later"
check_tap rss "RSS feed" --contains
check_text sheet "No tag" 10
# An address that can't be one is refused at once, without going online; turning the phone keeps it.
check_type typed "not an address"
check_tap add "Add"
check_text invalid "look like a web address" 10
rotate 1
check_text landscape-keeps-text "not an address" 10
rotate 0
check_text portrait-keeps-text "not an address" 10
check_tap cancel "Cancel"
check_gone closed "No tag" 10
rec_stop add

# ------------------------------------------------------------------ Settings
FLOW=settings
open_settings "Settings" "RSS feeds"
check_text newsletters "Newsletter feeds"
check_text account-row "Not signed in"
check_tap account "Not signed in" --contains
check_text account-page "Email me a sign-in link" 10
check_tap back-account "Back"
check_tap saved "Saved"
check_text saved-page "Instapaper" 10
check_tap back-saved "Back"
check_tap article-view "Article view"
check_text article-view-page "Show images" 10
check_text always-website "Always open the website"
check_tap back-article-view "Back"

# ------------------------------------------------------------------ hide articles with words
FLOW=hidden-words
check_tap feed-page "Feed"
check_text feed-page-open "Mark as read on scroll" 10
check_tap open "Hide articles with words" --contains
check_text dialog "An article is hidden when every word" 10
check_type typed "zzfilter"
check_tap add "Add"
check_text chip "Remove zzfilter"
check_tap save "Save"
check_gone dialog-closed "An article is hidden when every word" 10
check_text kept "zzfilter"
# Take it out again.
check_tap reopen "Hide articles with words" --contains
check_tap remove "Remove zzfilter" --contains
check_tap save-again "Save"
check_gone removed "zzfilter" 10
check_tap back-feed "Back"

# ------------------------------------------------------------------ appearance
# The choices show in Settings' Appearance row ("Dark · Large"), then go back to System and Medium.
FLOW=appearance
check_tap open "Appearance" --contains
check_text theme "Theme" 10
check_tap dark "Dark" --contains
check_tap large "Large" --contains
check_tap back "Back"
check_text summary "Dark · Large" 10
check_tap open-again "Appearance" --contains
check_tap system "System" --contains
check_tap medium "Medium" --contains
check_tap back-again "Back"
check_text summary-back "System · Medium" 10
check_tap back-settings "Back"
check_text home "Welcome to Content" 10

# ------------------------------------------------------------------ dark theme
FLOW=dark
adb shell cmd uimode night yes
sleep 3
start_app
check_text opens "Welcome to Content" 20
check_tap saved "Saved"
check_text saved-empty "Nothing to read" 10
check_tap settings "Settings"
check_text settings "RSS feeds" 10
adb shell cmd uimode night no
sleep 2

# ------------------------------------------------------------------ largest text
# Nothing may fall off the screen with the biggest font size: the tabs, Add and Settings stay reachable.
FLOW=large-text
adb shell settings put system font_scale 2.0
start_app
check_text opens "Welcome to Content" 20
check_tap saved "Saved"
check_text saved-empty "Nothing to read" 10
check_tap feed "Feed"
check_tap plus "Add"
check_text choices "RSS feed" 10
check_tap cancel "Cancel"
check_tap settings "Settings"
check_text settings "RSS feeds" 10
adb shell settings put system font_scale 1.0

# ------------------------------------------------------------------ Dutch
# The app's own language setting (Settings > System > Languages > App languages).
FLOW=dutch
adb shell cmd locale set-app-locales "$PKG" --locales nl-NL
start_app
check_text opens "Welkom bij Content" 20
check_tap saved "Bewaard"
check_text saved-empty "Niets te lezen" 10
check_tap all "Alle"
check_text all-empty "Niets hier"
check_tap feed "Feed"
check_tap search "Artikels zoeken"
check_text search-start "Zoeken in je feeds" 10
check_tap back "Terug"
check_tap plus "Toevoegen"
check_text choices "RSS-feed" 10
check_tap cancel "Annuleren"
check_tap settings "Instellingen"
check_text settings "Niet ingelogd" 10
adb shell cmd locale set-app-locales "$PKG" --locales ""

# ------------------------------------------------------------------ the numbers and Mark all as read
# A library filled by scripts/emulator_seed.py: 30 unread in Daily Feed, 8 from Alpha News, 3 from Beta Post.
FLOW=lists
adb shell am force-stop "$PKG"
adb exec-out run-as "$PKG" cat databases/library.db > "$OUT/library.db"
adb exec-out run-as "$PKG" cat databases/library.db-wal > "$OUT/library.db-wal"
if python3 scripts/emulator_seed.py "$OUT/library.db"; then
  result OK seed "the library is filled"
else
  result FAIL seed "couldn't fill the library"
fi
adb push "$OUT/library.db" /data/local/tmp/library.db > /dev/null
adb shell chmod 644 /data/local/tmp/library.db
adb shell "run-as $PKG rm -f databases/library.db-wal databases/library.db-shm"
adb shell "run-as $PKG cp /data/local/tmp/library.db databases/library.db"
rm -f "$OUT"/library.db*
start_app
check_text number "Unread 41" 30
check_text mark-all "Mark all as read" 10
check_tap feed "Daily Feed" --top
check_text feed-number "Unread 30"
check_tap feed-off "Daily Feed" --top
# One newsletter sender has the button too, in Unread and All.
check_tap sender "Alpha News" --top
check_text sender-number "Unread 8"
check_text sender-mark-all "Mark all as read"
check_tap all "All"
check_text sender-number-in-all "Unread 8"
check_text sender-mark-all-in-all "Mark all as read"
check_tap mark "Mark all as read"
check_gone sender-read "Unread 8"
check_tap sender-off "Alpha News" --top
check_text number-after "Unread 33"
# Save the first article (held on its text, clear of the feed name): To read counts it.
dump
adb shell input swipe $($UI find "$OUT/ui.xml" "Text of Daily item 1.") $($UI find "$OUT/ui.xml" "Text of Daily item 1.") 900
sleep 1.5
check_tap save "Save"
check_tap saved "Saved" --bottom
check_text to-read-number "To read 1" 10
# The badges in the dark theme.
adb shell cmd uimode night yes
sleep 2
check_text dark-to-read-number "To read 1" 10
check_tap feeds "Feed" --bottom
check_text dark-number "Unread 33"
adb shell cmd uimode night no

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
