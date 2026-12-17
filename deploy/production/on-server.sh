#!/usr/bin/env bash
# The part of deploy.sh that runs on the server. It arrives through stdin, so every command that reads stdin
# needs "< /dev/null". Without it, that command eats the rest of this script.
set -euo pipefail
cd "${QPID_DIR:-/opt/qpid}"
healthy() {
  for _ in $(seq 30); do
    if docker compose exec -T web wget -qO- http://server:8080/healthz < /dev/null 2>/dev/null | grep -q '"ok"'; then return 0; fi
    sleep 2
  done
  return 1
}
if [ -f .env ] && docker compose ps --status running -q db | grep -q .; then
  docker compose run --rm -T backup backup < /dev/null
  cp .env .env.old
fi
mv .env.new .env
docker compose up -d --remove-orphans
if healthy; then
  echo "qpid $(sed -n 's/^QPID_VERSION=//p' .env) is running."
  docker image prune -af --filter 'until=336h' > /dev/null # versions older than two weeks
else
  docker compose logs --tail 20 server
  if [ -f .env.old ]; then
    echo "It is NOT healthy. Going back to the old version."
    cp .env.old .env
    docker compose up -d
  fi
  exit 1
fi
