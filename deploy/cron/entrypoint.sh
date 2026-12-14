#!/bin/sh
set -eu
: "${CRON_SECRET:?CRON_SECRET is required}"
# Cron jobs do not inherit the container environment, so the secret goes to a root-only file.
umask 077
printf '%s' "$CRON_SECRET" > /run/cron_secret
unset CRON_SECRET
echo "cron: started $(date -u '+%Y-%m-%d %H:%M UTC'); schedules (UTC):"
grep -v '^#' /etc/crontabs/root | grep -v '^$' | sed 's/>.*//'
exec crond -f -l 8
