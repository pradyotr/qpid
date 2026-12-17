#!/bin/sh
# Replaces the whole database with a backup. The secret key comes from stdin, so that it is never saved here:
#   docker compose stop server
#   docker compose run --rm -T backup restore qpid-2027-01-31-030000.dump.age < backup-secret-key.txt
#   docker compose start server
set -eu
file="/backups/${1:?which backup? see ls backups}"
if [ ! -f "$file" ] && [ -n "${OFFSITE:-}" ]; then rclone copy "$OFFSITE/$1" /backups; fi
[ -f "$file" ] || { echo "there is no $1"; exit 1; }
key="$(mktemp)"; dump="$(mktemp)"
trap 'rm -f "$key" "$dump"' EXIT
cat > "$key"
age -d -i "$key" -o "$dump" "$file"
# All or nothing: if anything fails, the database stays as it was.
pg_restore --clean --if-exists --no-owner --single-transaction --exit-on-error --dbname="$PGDATABASE" "$dump"
echo "restored $1"
