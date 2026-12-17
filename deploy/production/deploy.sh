#!/usr/bin/env bash
# Builds the current commit on this computer and puts it on the production server:
#   bash deploy/production/deploy.sh root@<server>
# It makes a backup first. If the new version is not healthy, it goes back to the old one.
set -euo pipefail
cd "$(dirname "$0")"
server="${1:?usage: deploy.sh <user@server>}"
root="$(git rev-parse --show-toplevel)"
[ -z "$(git status --porcelain)" ] || { echo "Commit your changes first, so that the version is clear."; exit 1; }
version="$(git rev-parse --short HEAD)"
setting() { sed -n "s/^$1=//p" .env | tr -d '\r'; }
for k in QPID_DOMAIN DB_PASSWORD QPID_PEPPERS QPID_ADMIN_PASSWORD BACKUP_PUBLIC_KEY QPID_TURNSTILE_SITE_KEY QPID_TURNSTILE_SECRET QPID_RESEND_KEY QPID_MAIL_FROM; do
  [ -n "$(setting $k)" ] || { echo "$k is empty in deploy/production/.env"; exit 1; }
done
[ -f website.env ] || { echo "Copy website.env.example to website.env and fill it in."; exit 1; }
args=()
while IFS='=' read -r k v; do
  v="${v%$'\r'}"
  [[ "$k" =~ ^[A-Z_]+$ ]] || continue
  if [[ -z "$v" && "$k" != TIP_* && "$k" != UPI_* ]]; then echo "$k is empty in website.env. The legal pages need it."; exit 1; fi
  args+=(--build-arg "$k=$v")
done < website.env
[ -n "$(setting R2_BUCKET)" ] || echo "WARNING: R2_BUCKET is empty, so backups stay on the server only."

echo "Building $version..."
docker build -q --platform linux/amd64 -t "qpid-server:$version" "$root/server"
docker build -q --platform linux/amd64 -t "qpid-backup:$version" backup
docker build -q --platform linux/amd64 -t "qpid-web:$version" -f "$root/app/web/Dockerfile" "${args[@]}" "$root/app"

echo "Copying..."
docker save "qpid-server:$version" "qpid-backup:$version" "qpid-web:$version" | gzip | ssh "$server" 'gunzip | docker load'
sed "s/^QPID_VERSION=.*/QPID_VERSION=$version/" .env | ssh "$server" 'umask 077; cat > /opt/qpid/.env.new'
tar -cf - docker-compose.yml www.caddy | ssh "$server" 'tar -xf - -C /opt/qpid'
ssh "$server" 'bash -s' < on-server.sh
# Ask, rather than trust that the script got to its end.
running="$(ssh "$server" 'docker inspect -f "{{.Config.Image}}" qpid-production-server-1')"
[ "$running" = "qpid-server:$version" ] || { echo "The server still runs $running, not $version."; exit 1; }
