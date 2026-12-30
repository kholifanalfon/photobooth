#!/usr/bin/env bash
set -euo pipefail

# Run on macOS to build a drag-and-drop Photobooth-Agent-<arch>.dmg
# Usage: ./installer/build-macos-dmg.sh [arm64|amd64]

ARCH="${1:-arm64}"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
DIST_DIR="$ROOT_DIR/dist"
STAGE_DIR="$DIST_DIR/dmg-root"
APP_NAME="Photobooth Agent.app"
APP_DIR="$STAGE_DIR/$APP_NAME"
OUT_DMG="$DIST_DIR/Photobooth-Agent-${ARCH}.dmg"

BIN_SRC="$DIST_DIR/photobooth-agent-macos-${ARCH}"
DAEMON_SRC="$DIST_DIR/photobooth-gphoto-daemon-macos-${ARCH}"

if [ ! -f "$BIN_SRC" ]; then
  echo "Error: binary tidak ditemukan: $BIN_SRC" >&2
  echo "Jalankan ./build.sh terlebih dahulu." >&2
  exit 1
fi

rm -rf "$STAGE_DIR" "$OUT_DMG"
mkdir -p "$APP_DIR/Contents/MacOS" "$APP_DIR/Contents/Resources"

cp "$BIN_SRC" "$APP_DIR/Contents/MacOS/Photobooth Agent"
chmod +x "$APP_DIR/Contents/MacOS/Photobooth Agent"

if [ -f "$DAEMON_SRC" ]; then
  cp "$DAEMON_SRC" "$APP_DIR/Contents/MacOS/photobooth-gphoto-daemon"
  chmod +x "$APP_DIR/Contents/MacOS/photobooth-gphoto-daemon"
fi

if [ -f "$ROOT_DIR/bin/darwin-${ARCH}/gphoto2" ]; then
  mkdir -p "$APP_DIR/Contents/MacOS/bin"
  cp -r "$ROOT_DIR/bin/darwin-${ARCH}" "$APP_DIR/Contents/MacOS/bin/darwin"
elif [ -f "$ROOT_DIR/bin/darwin/gphoto2" ]; then
  mkdir -p "$APP_DIR/Contents/MacOS/bin"
  cp -r "$ROOT_DIR/bin/darwin" "$APP_DIR/Contents/MacOS/bin/darwin"
fi

if [ -f "$SCRIPT_DIR/AppIcon.icns" ]; then
  cp "$SCRIPT_DIR/AppIcon.icns" "$APP_DIR/Contents/Resources/AppIcon.icns"
elif [ -f "$ROOT_DIR/internal/ui/fyne/icon.png" ] && command -v sips >/dev/null 2>&1 && command -v iconutil >/dev/null 2>&1; then
  ICONSET="$DIST_DIR/AppIcon.iconset"
  rm -rf "$ICONSET"
  mkdir -p "$ICONSET"
  for sz in 16 32 128 256 512; do
    sips -z "$sz" "$sz" "$ROOT_DIR/internal/ui/fyne/icon.png" --out "$ICONSET/icon_${sz}x${sz}.png" >/dev/null
  done
  cp "$ICONSET/icon_32x32.png" "$ICONSET/icon_16x16@2x.png"
  cp "$ICONSET/icon_512x512.png" "$ICONSET/icon_256x256@2x.png"
  iconutil -c icns "$ICONSET" -o "$APP_DIR/Contents/Resources/AppIcon.icns"
  rm -rf "$ICONSET"
fi

cat > "$APP_DIR/Contents/Info.plist" <<'EOF'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleName</key>
  <string>Photobooth Agent</string>
  <key>CFBundleDisplayName</key>
  <string>Photobooth Agent</string>
  <key>CFBundleIdentifier</key>
  <string>com.photobooth.agent</string>
  <key>CFBundleVersion</key>
  <string>1.0.0</string>
  <key>CFBundleShortVersionString</key>
  <string>1.0.0</string>
  <key>CFBundleExecutable</key>
  <string>Photobooth Agent</string>
  <key>CFBundlePackageType</key>
  <string>APPL</string>
  <key>CFBundleIconFile</key>
  <string>AppIcon</string>
</dict>
</plist>
EOF

# Symlink to /Applications for drag-and-drop install
ln -s /Applications "$STAGE_DIR/Applications"

hdiutil create \
  -volname "Photobooth Agent" \
  -srcfolder "$STAGE_DIR" \
  -ov \
  -format UDZO \
  "$OUT_DMG"

rm -rf "$STAGE_DIR"
echo "Done: $OUT_DMG"
