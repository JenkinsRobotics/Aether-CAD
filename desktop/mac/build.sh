#!/bin/zsh
# Builds the macOS app (Aether CAD.app at the repository root) from AetherCAD.swift and Aether UI's StudioWindowChrome.
# The app runs this checkout's dist/ and build/desktop-service; `npm run build` and `npm run desktop:service` first.
set -euo pipefail
repo="${0:A:h:h:h}"
app="$repo/Aether CAD.app"
chrome="$repo/node_modules/@aether/ui/native/StudioWindowChrome.swift"
[[ -f "$chrome" ]] || { echo "Aether UI's native/StudioWindowChrome.swift is missing; run npm ci." >&2; exit 1; }
mkdir -p "$app/Contents/MacOS"
swiftc -O -parse-as-library -o "$app/Contents/MacOS/AetherCAD" "$repo/desktop/mac/AetherCAD.swift" "$chrome" 2>&1 | grep -v "^$" || true
[[ -x "$app/Contents/MacOS/AetherCAD" ]]
/usr/libexec/PlistBuddy -c "Set :CFBundleExecutable AetherCAD" "$app/Contents/Info.plist"
/usr/libexec/PlistBuddy -c "Delete :NSLocalNetworkUsageDescription" "$app/Contents/Info.plist" 2>/dev/null || true
/usr/libexec/PlistBuddy -c "Add :NSLocalNetworkUsageDescription string Aether CAD looks for an Aether Studio server on your network so you can connect, sign in and sync." "$app/Contents/Info.plist"
codesign --force --sign - "$app"
echo "Built $app"
