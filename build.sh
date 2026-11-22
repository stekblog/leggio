#!/bin/bash
# Builds build/Leggio.app. With --install: copies it to /Applications and makes it the default app for .md files.
set -euo pipefail
cd "$(dirname "$0")"

(cd web && { [ -d node_modules ] || npm ci; } && npm run build --silent)

APP=build/Leggio.app
rm -rf build && mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources"
swiftc -O Sources/main.swift -o "$APP/Contents/MacOS/Leggio" -target arm64-apple-macos13 -framework AppKit -framework WebKit
cp Info.plist "$APP/Contents/"
cp -R web/dist "$APP/Contents/Resources/web"
cp icon/Leggio.icns "$APP/Contents/Resources/"
codesign --force --deep -s - "$APP"
echo "ok: $APP"

if [ "${1:-}" = "--install" ]; then
  pkill -x Leggio 2>/dev/null || true
  rm -rf /Applications/Leggio.app && cp -R "$APP" /Applications/
  /System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister -f /Applications/Leggio.app
  duti -s it.stek.leggio net.daringfireball.markdown all
  duti -s it.stek.leggio .md all
  echo "installata in /Applications, ora apre i .md col doppio clic"
fi
