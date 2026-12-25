#!/bin/bash
# Temporary: screenshots of the signed-in app on a normal iPhone. Removed before merge.
set -u
udid=$1
out=$2

# Retakes the picture until two in a row are the same.
shoot() {
  local before='' now=''
  for _ in $(seq 12); do
    sleep 2
    xcrun simctl io "$udid" screenshot "$out/$1.png" >/dev/null 2>&1
    now=$(md5 -q "$out/$1.png")
    [ "$now" = "$before" ] && return
    before=$now
  done
  echo "$1 never settled"
}

for _ in 1 2 3 4; do
  xcrun simctl terminate "$udid" com.coachwatts.app 2>/dev/null
  xcrun simctl openurl "$udid" \
    'exp+coach-watts-app://expo-development-client/?url=http%3A%2F%2F127.0.0.1%3A8081&disableOnboarding=1&disableFab=1'
  for _ in $(seq 45); do
    grep -q userinfo "$out/stub.log" && break 2
    sleep 2
  done
done
shoot first
for path in today plan log coach more activities activities/done-1 planned/planned-1 events; do
  xcrun simctl openurl "$udid" "coachwatts://$path"
  shoot "${path//\//-}"
done
xcrun simctl openurl "$udid" coachwatts://log
shoot before
maestro --udid "$udid" test -e 'TARGET=Log meal.*' .github/duo-check/tap.yaml
maestro --udid "$udid" test -e 'TARGET=e.g. Banana.*' .github/duo-check/tap.yaml
shoot sheet-meal
exit 0
