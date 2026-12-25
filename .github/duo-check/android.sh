#!/bin/bash
# Temporary: starts the release and the development app on an emulator. Removed before merge.
set -u
out=$1
app=com.coachwatts.app
tools=$ANDROID_HOME/cmdline-tools/latest/bin
image='system-images;android-35;google_apis;x86_64'
export ANDROID_AVD_HOME=$HOME/.android/avd
mkdir -p "$ANDROID_AVD_HOME"
export PATH="$ANDROID_HOME/platform-tools:$PATH"

yes | "$tools/sdkmanager" --install "$image" emulator platform-tools >/dev/null
echo no | "$tools/avdmanager" create avd -n check -k "$image" -d pixel_7
"$ANDROID_HOME/emulator/emulator" -avd check -no-window -no-audio -no-boot-anim -gpu swiftshader_indirect >"$out/emulator.log" 2>&1 &
timeout 180 adb wait-for-device || exit 1
for _ in $(seq 150); do
  [ "$(adb shell getprop sys.boot_completed | tr -d '\r')" = 1 ] && break
  sleep 2
done

# Retakes the picture until two in a row are the same.
shoot() {
  local before='' now=''
  for _ in $(seq 15); do
    sleep 2
    adb exec-out screencap -p >"$out/$1.png"
    now=$(md5sum <"$out/$1.png")
    [ "$now" = "$before" ] && return
    before=$now
  done
  echo "$1 never settled"
}

open_link() {
  adb shell "am start -W -a android.intent.action.VIEW -d '$1' $app" >/dev/null
}

curl -s --retry 60 --retry-delay 2 --retry-connrefused -o /dev/null -w 'bundle %{http_code}\n' \
  'http://127.0.0.1:8081/index.bundle?platform=android&dev=true'
adb install apks/debug.apk
adb reverse tcp:8081 tcp:8081
adb reverse tcp:3199 tcp:3199
for _ in 1 2 3 4; do
  adb shell am force-stop "$app"
  open_link 'exp+coach-watts-app://expo-development-client/?url=http%3A%2F%2F127.0.0.1%3A8081&disableOnboarding=1&disableFab=1'
  for _ in $(seq 45); do
    grep -q userinfo "$out/stub.log" && break 2
    sleep 2
  done
done
shoot first
adb shell input keyevent KEYCODE_BACK
shoot menu-closed
for path in today plan log coach more activities activities/done-1 planned/planned-1 events; do
  open_link "coachwatts://$path"
  shoot "${path//\//-}"
done
open_link coachwatts://log
shoot before
adb shell uiautomator dump /sdcard/ui.xml >/dev/null
point=$(adb exec-out cat /sdcard/ui.xml | grep -oE 'content-desc="Log meal[^"]*"[^>]*bounds="[^"]+"' | head -1 | grep -oE '[0-9]+' | tail -4 | tr '\n' ' ')
echo "Log meal is at: $point"
read -r x1 y1 x2 y2 <<<"$point"
adb shell input tap $(((x1 + x2) / 2)) $(((y1 + y2) / 2))
shoot sheet-meal
adb logcat -d -b crash >"$out/crash.log"
exit 0
