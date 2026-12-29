#!/usr/bin/env bash
set -euo pipefail

# Run on macOS to package Photobooth.app and Photobooth.pkg
# Usage: ./installer/build-macos-pkg.sh [arm64|amd64]

ARCH="${1:-arm64}"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
DIST_DIR="$ROOT_DIR/dist"
PKG_ROOT="$DIST_DIR/pkg-root"
APP_DIR="$PKG_ROOT/Photobooth.app"

rm -rf "$PKG_ROOT" "$DIST_DIR/Photobooth-${ARCH}.pkg"
mkdir -p "$APP_DIR/Contents/MacOS" "$APP_DIR/Contents/Resources"

cp "$DIST_DIR/photobooth-agent-macos-${ARCH}" "$APP_DIR/Contents/MacOS/Photobooth-bin"
cp "$DIST_DIR/photobooth-gphoto-daemon-macos-${ARCH}" "$APP_DIR/Contents/MacOS/photobooth-gphoto-daemon"
chmod +x "$APP_DIR/Contents/MacOS/Photobooth-bin" "$APP_DIR/Contents/MacOS/photobooth-gphoto-daemon"

cat > "$APP_DIR/Contents/MacOS/Photobooth" <<'LAUNCHER'
#!/usr/bin/env bash
DIR="$(cd "$(dirname "$0")" && pwd)"
osascript -e "tell application \"Terminal\" to do script \"'$DIR/Photobooth-bin'\"" \
          -e "tell application \"Terminal\" to activate"
LAUNCHER
chmod +x "$APP_DIR/Contents/MacOS/Photobooth"

if [ -f "$ROOT_DIR/bin/darwin-${ARCH}/gphoto2" ]; then
  mkdir -p "$APP_DIR/Contents/MacOS/bin"
  cp -r "$ROOT_DIR/bin/darwin-${ARCH}" "$APP_DIR/Contents/MacOS/bin/darwin"
elif [ -f "$ROOT_DIR/bin/darwin/gphoto2" ]; then
  mkdir -p "$APP_DIR/Contents/MacOS/bin"
  cp -r "$ROOT_DIR/bin/darwin" "$APP_DIR/Contents/MacOS/bin/darwin"
fi

if [ -f "$SCRIPT_DIR/AppIcon.icns" ]; then
  cp "$SCRIPT_DIR/AppIcon.icns" "$APP_DIR/Contents/Resources/AppIcon.icns"
elif [ -f "$ROOT_DIR/../client/public/icons/icon-512.png" ] && command -v sips >/dev/null 2>&1 && command -v iconutil >/dev/null 2>&1; then
  ICONSET="$DIST_DIR/AppIcon.iconset"
  SRC_PNG="$ROOT_DIR/../client/public/icons/icon-512.png"
  rm -rf "$ICONSET"
  mkdir -p "$ICONSET"
  for sz in 16 32 128 256 512; do
    sips -z "$sz" "$sz" "$SRC_PNG" --out "$ICONSET/icon_${sz}x${sz}.png" >/dev/null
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

SCRIPTS_DIR="$DIST_DIR/macos-pkg-scripts"
rm -rf "$SCRIPTS_DIR"
mkdir -p "$SCRIPTS_DIR"
cat > "$SCRIPTS_DIR/postinstall" <<'POSTINSTALL'
#!/usr/bin/env bash
TARGET_USER="${USER:-$(stat -f%Su /dev/console 2>/dev/null || echo "")}"
USER_HOME="$(eval echo "~${TARGET_USER}")"
DEFAULT_HOME="${USER_HOME}/Pictures/Photobooth"
mkdir -p "$DEFAULT_HOME/tether-inbox"

CHOSEN_DIR="$(sudo -u "$TARGET_USER" osascript -e 'POSIX path of (choose folder with prompt "Select Photobooth Home Folder (data, cert, and tether-inbox will be stored here):")' 2>/dev/null || true)"
if [ -z "$CHOSEN_DIR" ]; then
  CHOSEN_DIR="$DEFAULT_HOME"
fi
CHOSEN_DIR="${CHOSEN_DIR%/}"
mkdir -p "$CHOSEN_DIR/tether-inbox"
cat > "${USER_HOME}/.photobooth-agent.env" <<ENVEOF
PHOTOBOOTH_HOME=${CHOSEN_DIR}
WATCH_DIR=${CHOSEN_DIR}/tether-inbox
ENVEOF
chown -R "$TARGET_USER" "$CHOSEN_DIR" "${USER_HOME}/.photobooth-agent.env" 2>/dev/null || true
exit 0
POSTINSTALL
chmod +x "$SCRIPTS_DIR/postinstall"

pkgbuild --root "$PKG_ROOT" \
  --scripts "$SCRIPTS_DIR" \
  --install-location "/Applications" \
  --identifier "com.photobooth.agent" \
  --version "1.0.0" \
  "$DIST_DIR/Photobooth-${ARCH}.pkg"
rm -rf "$SCRIPTS_DIR" "$PKG_ROOT"

echo "Done: $DIST_DIR/Photobooth-${ARCH}.pkg"
