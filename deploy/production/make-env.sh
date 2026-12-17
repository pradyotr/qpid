#!/usr/bin/env bash
# Writes .env for a new production server, with fresh secrets. Run it once, on your own computer:
#   bash deploy/production/make-env.sh example.com
set -euo pipefail
cd "$(dirname "$0")"
domain="${1:?usage: make-env.sh <domain>}"
[[ "$domain" =~ ^[a-z0-9.-]+\.[a-z]+$ ]] || { echo "That is not a domain like example.com"; exit 1; }
[ ! -e .env ] || { echo ".env is here already. Its secrets belong to your live data, so it is never overwritten."; exit 1; }
docker build -q -t qpid-backup:tools backup > /dev/null
keys="$(docker run --rm qpid-backup:tools age-keygen 2>/dev/null)"
public="$(grep -o 'age1[a-z0-9]*' <<< "$keys" | head -1)"
secret="$(grep -o 'AGE-SECRET-KEY-[A-Z0-9-]*' <<< "$keys")"
[ -n "$public" ] && [ -n "$secret" ]
umask 077
sed -e "s|^QPID_DOMAIN=.*|QPID_DOMAIN=$domain|" \
    -e "s|^DB_PASSWORD=.*|DB_PASSWORD=$(openssl rand -hex 24)|" \
    -e "s|^QPID_PEPPERS=.*|QPID_PEPPERS=1:$(openssl rand -base64 32)|" \
    -e "s|^QPID_ADMIN_PASSWORD=.*|QPID_ADMIN_PASSWORD=$(openssl rand -hex 12)|" \
    -e "s|^BACKUP_PUBLIC_KEY=.*|BACKUP_PUBLIC_KEY=$public|" \
    -e "s|^QPID_MAIL_FROM=.*|QPID_MAIL_FROM=qpid <hello@$domain>|" .env.example > .env
echo "$secret" > backup-secret-key.txt
echo "Wrote .env and backup-secret-key.txt in $(pwd)."
echo "Put a copy of BOTH in your password manager now. Without them, a lost server means lost accounts."
echo "Then fill in the empty lines of .env: Turnstile, Resend and R2."
