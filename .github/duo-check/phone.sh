#!/bin/bash
# Temporary: screenshots of the signed-in app on a normal iPhone. Removed before merge.
set -u
udid=$1
out=$2

# simctl sometimes hangs on the busy machine.
sim() {
  perl -e 'alarm 60; exec @ARGV' xcrun simctl "$@"
}

# Retakes the picture until two in a row are the same.
shoot() {
  local before='' now=''
  for _ in $(seq 12); do
    sleep 2
    sim io "$udid" screenshot "$out/$1.png" >/dev/null 2>&1
    now=$(md5 -q "$out/$1.png")
    [ "$now" = "$before" ] && return
    before=$now
  done
  echo "$1 never settled"
}

for _ in 1 2 3 4; do
  sim terminate "$udid" com.coachwatts.app 2>/dev/null
  sim openurl "$udid" \
    'exp+coach-watts-app://expo-development-client/?url=http%3A%2F%2F127.0.0.1%3A8081&disableOnboarding=1&disableFab=1'
  for _ in $(seq 45); do
    grep -q userinfo "$out/stub.log" && break 2
    sleep 2
  done
done
# The rest of the app still loads after the first request.
shoot first
shoot first
for path in today plan log coach more activities activities/done-1 planned/planned-1 events; do
  sim openurl "$udid" "coachwatts://$path"
  shoot "${path//\//-}"
done
sim openurl "$udid" coachwatts://log
shoot before
perl -e 'alarm 240; exec @ARGV' maestro --udid "$udid" test -e 'TARGET=Log meal.*' .github/duo-check/tap.yaml
perl -e 'alarm 240; exec @ARGV' maestro --udid "$udid" test -e 'TARGET=e.g. Banana.*' .github/duo-check/tap.yaml
shoot sheet-meal
exit 0
