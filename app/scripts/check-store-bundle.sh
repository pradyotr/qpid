#!/usr/bin/env bash
# Checks that a JavaScript bundle (plain or Hermes bytecode) is the store app.
#   check-store-bundle.sh <bundle file>
set -euo pipefail
bundle="$1"
# This text is in both apps. If it is missing, the search itself doesn't work on this file.
grep -aqF "on your mind" "$bundle" || { echo "This is not a readable qpid bundle: $bundle"; exit 1; }
# shore.tsx, bottle/new.tsx, index.js
for text in "put a letter in a bottle" "the sea is very quiet tonight" "qpid hit a fatal error"; do
  if grep -aqF "$text" "$bundle"; then
    echo "Lab-only code is in the store bundle: \"$text\""
    exit 1
  fi
done
echo "The store bundle has no lab-only screens or error pop-ups."
