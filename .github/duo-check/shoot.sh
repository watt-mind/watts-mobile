#!/bin/bash
# Temporary: screenshots of the app on the iPhone Duo simulator. Removed before merge.
set -u
udid=$1
out=$2
bundle=com.coachwatts.app
mkdir -p "$out"

picture() {
  xcrun simctl io "$udid" screenshot --display="$1" "$2" >/dev/null 2>&1
}

# Retakes both displays (1 outer, 3 inner) until two rounds are the same.
shoot() {
  local before='' now=''
  for _ in 1 2 3 4 5 6 7 8 9 10 11 12; do
    sleep 2
    picture 1 "$out/$1-outer.png"
    picture 3 "$out/$1-inner.png"
    now=$(cat "$out/$1"-*.png 2>/dev/null | md5 -q)
    [ "$now" = "$before" ] && return
    before=$now
  done
  echo "$1 never settled"
}

# Starts the app from Metro and waits until it asks the stub who is signed in.
# The first bundle can take longer than the app waits, so it tries again.
restart_app() {
  local before
  before=$(grep -c userinfo "$out/stub.log")
  for _ in 1 2 3 4; do
    xcrun simctl terminate "$udid" "$bundle" 2>/dev/null
    xcrun simctl openurl "$udid" \
      'exp+coach-watts-app://expo-development-client/?url=http%3A%2F%2F127.0.0.1%3A8081&disableOnboarding=1&disableFab=1'
    for _ in $(seq 45); do
      [ "$(grep -c userinfo "$out/stub.log")" -gt "$before" ] && return
      sleep 2
    done
  done
  echo 'the app never reached the stub'
}

xcrun simctl io "$udid" enumerate | tee "$out/displays.txt"
# A sheet stays open when a link changes the screen under it, so each one gets a fresh start.
open_sheet() {
  local name=$1 path=$2 target
  shift 2
  restart_app
  xcrun simctl openurl "$udid" "coachwatts://$path"
  shoot "before-$name"
  for target in "$@"; do
    maestro --udid "$udid" test -e "TARGET=$target" .github/duo-check/tap.yaml
  done
  shoot "$name"
}
open_sheet sheet-water log 'Add water.*'
open_sheet sheet-checkin today 'Daily Coach Check-In'
open_sheet sheet-recommendation today 'More' 'View details'
open_sheet sheet-refine today 'Refine'
open_sheet sheet-adhoc today 'More' 'Generate ad-hoc workout'
open_sheet sheet-goal more 'Goals.*'
open_sheet sheet-meal-keyboard log 'Log meal.*' 'e.g. Banana.*'
rm -f "$out"/before-*.png "$out"/*-inner.png
exit 0
