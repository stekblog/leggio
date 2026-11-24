#!/bin/bash
# Builds Leggio with Tauri (web/ is the page, src-tauri/ the app). With --install (Mac): copies it to /Applications
# and makes it the default app for .md files. Windows and Linux packages: `cargo tauri build` on those systems (or CI).
set -euo pipefail
cd "$(dirname "$0")"
(cd web && { [ -d node_modules ] || npm ci; })
cargo tauri build --bundles app
APP=src-tauri/target/release/bundle/macos/Leggio.app
echo "ok: $APP"

if [ "${1:-}" = "--install" ]; then
  pkill -x Leggio 2>/dev/null || pkill -x leggio 2>/dev/null || true
  rm -rf /Applications/Leggio.app && cp -R "$APP" /Applications/
  /System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister -f /Applications/Leggio.app
  duti -s it.stek.leggio net.daringfireball.markdown all
  duti -s it.stek.leggio .md all
  echo "installata in /Applications, ora apre i .md col doppio clic"
fi
