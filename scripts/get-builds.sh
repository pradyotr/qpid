#!/usr/bin/env bash
# Downloads the newest iPhone and Android builds from GitHub and decrypts them into builds/.
# Needs the gh CLI, and QPID_BUILD_PASSWORD in .env.local (never committed).
set -euo pipefail
cd "$(dirname "$0")/.."
set -a; . ./.env.local; set +a
mkdir -p builds
for kind in ios:qpid-ipa:qpid.ipa android:qpid-apk:qpid.apk; do
  IFS=: read -r flow artifact file <<< "$kind"
  run=$(gh run list --workflow "$flow.yml" --branch main --status success --limit 1 --json databaseId --jq '.[0].databaseId')
  [ -n "$run" ] || { echo "no finished $flow build"; continue; }
  rm -f "builds/$file.enc"
  gh run download "$run" -n "$artifact" -D builds
  openssl enc -d -aes-256-cbc -pbkdf2 -iter 300000 -in "builds/$file.enc" -out "builds/$file" -pass env:QPID_BUILD_PASSWORD
  rm "builds/$file.enc"
  echo "builds/$file  $(du -h "builds/$file" | cut -f1)  (run $run)"
done
