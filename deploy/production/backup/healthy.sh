#!/bin/sh
# Is there a backup from the last 26 hours, and did the last copy to the second place work?
recent() { test -n "$(find /backups -name "$1" -mmin -1560 | head -1)"; }
recent 'qpid-*.age' || { echo "no backup since yesterday"; exit 1; }
[ -z "${OFFSITE:-}" ] || recent .offsite-ok || { echo "no copy in the second place since yesterday"; exit 1; }
