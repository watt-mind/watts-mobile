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
touch /tmp/duo-signed-out
restart_app
shoot login

rm /tmp/duo-signed-out
restart_app
shoot first
for path in today plan log coach more activities activities/done-1 planned/planned-1 events scan-meal; do
  xcrun simctl openurl "$udid" "coachwatts://$path"
  shoot "${path//\//-}"
done
maestro --udid "$udid" test .github/duo-check/sheets.yaml
exit 0
