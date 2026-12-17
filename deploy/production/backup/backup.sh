#!/bin/sh
# Saves the database, locked with BACKUP_PUBLIC_KEY, and keeps 14 days. `backup` makes one now, `backup daily` one a day.
set -eu
KEEP_DAYS=14

once() {
  name="qpid-$(date -u +%Y-%m-%d-%H%M%S).dump.age"
  part="/backups/.$name.part"
  # Without pipefail a broken dump could look like a good backup, so write it in two steps.
  dump="$(mktemp)"
  trap 'rm -f "$dump" "$part"' EXIT
  pg_dump --format=custom --file="$dump"
  pg_restore --list "$dump" > /dev/null
  age -r "$BACKUP_PUBLIC_KEY" -o "$part" "$dump"
  mv "$part" "/backups/$name"
  rm -f "$dump"
  find /backups -name 'qpid-*.age' -mtime +"$((KEEP_DAYS - 1))" -delete
  echo "backup: $name, $(du -h "/backups/$name" | cut -f1)"
}

# Copies whatever the second place doesn't have yet, so a copy that failed is made up for the next time.
offsite() {
  if [ -z "${OFFSITE:-}" ]; then
    echo "backup: WARNING, there is no second place. If this machine is lost, so are the backups. Set R2_* in .env"
    return
  fi
  if rclone copy /backups "$OFFSITE" --include 'qpid-*.age' --retries 2 --low-level-retries 3 --log-level ERROR &&
    rclone delete "$OFFSITE" --include 'qpid-*.age' --min-age "${KEEP_DAYS}d" --log-level ERROR; then
    touch /backups/.offsite-ok
  else
    echo "backup: the copy to the second place FAILED. The backup on this machine is fine"
  fi
}

if [ "${1:-}" != daily ]; then
  once
  offsite
  exit
fi
while true; do
  if [ -z "$(find /backups -name 'qpid-*.age' -mmin -1430 | head -1)" ]; then
    (once) || echo "backup: FAILED, trying again in an hour"
  fi
  if [ -n "${OFFSITE:-}" ]; then offsite; fi
  sleep 3600
done
