#!/usr/bin/env bash
# Builds app/build/qpid.ipa (the lab app) for AltStore. Runs on macOS only (GitHub Actions runner).
#
# The .ipa is ad-hoc signed ("-"), so it can't be installed as it is. AltStore re-signs it with your Apple ID.
# Free Apple IDs can't use push notifications, so the push entitlement is removed.
set -euo pipefail
cd "$(dirname "$0")/.."

npx expo prebuild --platform ios --clean

# Expo names the Xcode project after the app ("qpid lab" becomes "qpidlab").
PROJECT=$(basename ios/*.xcodeproj .xcodeproj)

ENT="ios/$PROJECT/$PROJECT.entitlements"
if [ -f "$ENT" ]; then
  /usr/libexec/PlistBuddy -c "Delete :aps-environment" "$ENT" 2>/dev/null || true
fi

mkdir -p build
set +e
xcodebuild \
  -workspace "ios/$PROJECT.xcworkspace" \
  -scheme "$PROJECT" \
  -configuration Release \
  -sdk iphoneos \
  -destination 'generic/platform=iOS' \
  -derivedDataPath build/DerivedData \
  CODE_SIGNING_ALLOWED=NO \
  CODE_SIGNING_REQUIRED=NO \
  CODE_SIGN_IDENTITY="" \
  build > build/xcodebuild.log 2>&1
STATUS=$?
set -e
# The log is uploaded, so the secret server address must not be in it.
if [ -n "${EXPO_PUBLIC_API_URL:-}" ]; then
  perl -pi -e 's/\Q$ENV{EXPO_PUBLIC_API_URL}\E/[server]/g' build/xcodebuild.log
fi
grep -E "error:|BUILD (SUCCEEDED|FAILED)" build/xcodebuild.log | tail -40 || true

APP="build/DerivedData/Build/Products/Release-iphoneos/$PROJECT.app"
if [ $STATUS -ne 0 ] || [ ! -d "$APP" ]; then
  echo "Build failed. Full log: app/build/xcodebuild.log"
  exit 1
fi

codesign --force --deep --sign - "$APP"

rm -rf build/Payload build/qpid.ipa
mkdir -p build/Payload
cp -R "$APP" build/Payload/
(cd build && zip -qry qpid.ipa Payload)
echo "Built app/build/qpid.ipa ($(du -h build/qpid.ipa | cut -f1))"
