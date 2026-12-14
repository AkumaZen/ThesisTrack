#!/bin/sh
# call.sh <path> <max seconds>: one authenticated call to the app, one log line per call
# (visible with `./dc logs cron`).
path="$1"
max="${2:-330}"
out="/tmp/cron.$$"
started="$(date -u '+%Y-%m-%d %H:%M:%S UTC')"
code="$(curl -sS -o "$out" -w '%{http_code}' -m "$max" \
	-H "Authorization: Bearer $(cat /run/cron_secret)" "http://web:3000$path" 2>&1)" || code="failed ($code)"
echo "$started $path -> HTTP $code $(head -c 300 "$out" 2>/dev/null | tr '\n' ' ')"
rm -f "$out"
