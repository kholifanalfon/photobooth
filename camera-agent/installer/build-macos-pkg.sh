#!/usr/bin/env bash
set -euo pipefail

# Run on macOS to package Photobooth.app and Photobooth.pkg
# Usage: ./installer/build-macos-pkg.sh [arm64|amd64]

ARCH="${1:-arm64}"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
DIST_DIR="$ROOT_DIR/dist"
APP_DIR="$DIST_DIR/Photobooth.app"

rm -rf "$APP_DIR" "$DIST_DIR/Photobooth-${ARCH}.pkg"
mkdir -p "$APP_DIR/Contents/MacOS" "$APP_DIR/Contents/Resources"

cp "$DIST_DIR/photobooth-agent-macos-${ARCH}" "$APP_DIR/Contents/MacOS/Photobooth"
cp "$DIST_DIR/photobooth-gphoto-daemon-macos-${ARCH}" "$APP_DIR/Contents/MacOS/photobooth-gphoto-daemon"
chmod +x "$APP_DIR/Contents/MacOS/Photobooth" "$APP_DIR/Contents/MacOS/photobooth-gphoto-daemon"

if [ -f "$ROOT_DIR/bin/darwin-${ARCH}/gphoto2" ]; then
  mkdir -p "$APP_DIR/Contents/MacOS/bin"
  cp -r "$ROOT_DIR/bin/darwin-${ARCH}" "$APP_DIR/Contents/MacOS/bin/darwin"
elif [ -f "$ROOT_DIR/bin/darwin/gphoto2" ]; then
  mkdir -p "$APP_DIR/Contents/MacOS/bin"
  cp -r "$ROOT_DIR/bin/darwin" "$APP_DIR/Contents/MacOS/bin/darwin"
fi

if [ -f "$SCRIPT_DIR/AppIcon.icns" ]; then
  cp "$SCRIPT_DIR/AppIcon.icns" "$APP_DIR/Contents/Resources/AppIcon.icns"
fi

cat > "$APP_DIR/Contents/Info.plist" <<'EOF'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleName</key>
  <string>Photobooth</string>
  <key>CFBundleDisplayName</key>
  <string>Photobooth</string>
  <key>CFBundleIdentifier</key>
  <string>com.photobooth.agent</string>
  <key>CFBundleVersion</key>
  <string>1.0.0</string>
  <key>CFBundleShortVersionString</key>
  <string>1.0.0</string>
  <key>CFBundleExecutable</key>
  <string>Photobooth</string>
  <key>CFBundlePackageType</key>
  <string>APPL</string>
  <key>CFBundleIconFile</key>
  <string>AppIcon</string>
</dict>
</plist>
EOF

pkgbuild --root "$APP_DIR" \
  --install-location "/Applications/Photobooth.app" \
  --identifier "com.photobooth.agent" \
  --version "1.0.0" \
  "$DIST_DIR/Photobooth-${ARCH}.pkg"

echo "Done: $DIST_DIR/Photobooth-${ARCH}.pkg"
