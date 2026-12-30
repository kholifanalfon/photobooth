#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
AGENT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
REPO_ROOT="$(cd "$AGENT_DIR/.." && pwd)"

VERSION="${1:-1.0.0}"
ARCH="${2:-amd64}"
PKG_NAME="photobooth-agent"
BIN_SRC="$AGENT_DIR/dist/photobooth-agent-linux-${ARCH}"
ICON_SRC="$REPO_ROOT/client/public/icons/icon-512.png"
BUILD_DIR="$AGENT_DIR/dist/deb-build"
OUT_DEB="$AGENT_DIR/dist/Photobooth-${ARCH}.deb"

if [[ ! -f "$BIN_SRC" ]]; then
  echo "Error: binary not found: $BIN_SRC" >&2
  echo "Run ./build.sh first." >&2
  exit 1
fi

rm -rf "$BUILD_DIR"
mkdir -p \
  "$BUILD_DIR/DEBIAN" \
  "$BUILD_DIR/usr/local/bin" \
  "$BUILD_DIR/usr/share/applications" \
  "$BUILD_DIR/usr/share/icons/hicolor/512x512/apps"

install -m 0755 "$BIN_SRC" "$BUILD_DIR/usr/local/bin/photobooth-agent"

if [[ -f "$ICON_SRC" ]]; then
  install -m 0644 "$ICON_SRC" "$BUILD_DIR/usr/share/icons/hicolor/512x512/apps/photobooth-agent.png"
fi

cat > "$BUILD_DIR/usr/share/applications/photobooth-agent.desktop" <<'EOF'
[Desktop Entry]
Name=Photobooth Agent
Comment=Photobooth camera, FTP, and liveview agent
Exec=/usr/local/bin/photobooth-agent
Icon=photobooth-agent
Terminal=false
Type=Application
Categories=Graphics;Photography;
EOF

cat > "$BUILD_DIR/DEBIAN/control" <<EOF
Package: ${PKG_NAME}
Version: ${VERSION}
Section: graphics
Priority: optional
Architecture: ${ARCH}
Maintainer: Photobooth <support@photobooth.local>
Recommends: gphoto2
Description: Photobooth camera, FTP, and liveview agent
 Cross-platform agent for tethered camera capture, FTP inbox sync,
 HTTPS liveview streaming, and PTP/IP simulation.
EOF

cat > "$BUILD_DIR/DEBIAN/postinst" <<'EOF'
#!/usr/bin/env bash
set -e

TARGET_USER="${SUDO_USER:-$(logname 2>/dev/null || true)}"
if [[ -z "$TARGET_USER" || "$TARGET_USER" == "root" ]]; then
  exit 0
fi

USER_HOME="$(getent passwd "$TARGET_USER" | cut -d: -f6)"
if [[ -z "$USER_HOME" || ! -d "$USER_HOME" ]]; then
  exit 0
fi

DEFAULT_DIR="$USER_HOME/Pictures/Photobooth"
PHOTOBOOTH_HOME="$DEFAULT_DIR"

if command -v zenity >/dev/null 2>&1 && [[ -n "${DISPLAY:-}${WAYLAND_DISPLAY:-}" ]]; then
  CHOSEN="$(su - "$TARGET_USER" -c "DISPLAY='${DISPLAY:-}' WAYLAND_DISPLAY='${WAYLAND_DISPLAY:-}' zenity --file-selection --directory --title='Pilih Photobooth Home Folder' --filename='${DEFAULT_DIR}/'" 2>/dev/null || true)"
  if [[ -n "$CHOSEN" ]]; then
    PHOTOBOOTH_HOME="$CHOSEN"
  fi
fi

WATCH_DIR="$PHOTOBOOTH_HOME/tether-inbox"
mkdir -p "$WATCH_DIR"
chown -R "$TARGET_USER":"$(id -gn "$TARGET_USER")" "$PHOTOBOOTH_HOME" 2>/dev/null || true

ENV_FILE="$USER_HOME/.photobooth-agent.env"
cat > "$ENV_FILE" <<ENVEOF
PHOTOBOOTH_HOME=$PHOTOBOOTH_HOME
WATCH_DIR=$WATCH_DIR
ENVEOF
chown "$TARGET_USER":"$(id -gn "$TARGET_USER")" "$ENV_FILE" 2>/dev/null || true

echo "[photobooth-agent] PHOTOBOOTH_HOME=$PHOTOBOOTH_HOME"
echo "[photobooth-agent] WATCH_DIR=$WATCH_DIR"
EOF
chmod 0755 "$BUILD_DIR/DEBIAN/postinst"

dpkg-deb --build --root-owner-group "$BUILD_DIR" "$OUT_DEB"
rm -rf "$BUILD_DIR"

echo "Built: $OUT_DEB"
