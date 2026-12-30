#!/usr/bin/env bash
set -euo pipefail

TAG="${1:-photobooth-agent-v1.0.0}"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DIST_DIR="$SCRIPT_DIR/dist"

if ! command -v gh >/dev/null 2>&1; then
  echo "Error: GitHub CLI (gh) belum terpasang." >&2
  exit 1
fi

echo "==> Menjalankan go test -race & go vet..."
(cd "$SCRIPT_DIR" && go test -race ./... && go vet ./...)

if ! gh release view "$TAG" >/dev/null 2>&1; then
  echo "==> Release $TAG belum ada, membuat tag & release baru dengan auto-changelog..."
  gh release create "$TAG" --title "$TAG" --generate-notes
else
  echo "==> Membersihkan asset lama di release: $TAG"
  ASSETS="$(gh release view "$TAG" --json assets --jq '.assets[].name' 2>/dev/null || true)"
  if [ -n "$ASSETS" ]; then
    while IFS= read -r name; do
      [ -z "$name" ] && continue
      echo "  - Menghapus: $name"
      gh release delete-asset "$TAG" "$name" --yes
    done <<< "$ASSETS"
  else
    echo "  (tidak ada asset lama)"
  fi
fi

FILES=(
  "$DIST_DIR/photobooth-agent-windows-amd64.exe"
  "$DIST_DIR/photobooth-gphoto-daemon-windows-amd64.exe"
  "$DIST_DIR/Photobooth-Setup.exe"
  "$DIST_DIR/photobooth-agent-macos-arm64"
  "$DIST_DIR/photobooth-gphoto-daemon-macos-arm64"
  "$DIST_DIR/photobooth-agent-macos-amd64"
  "$DIST_DIR/photobooth-gphoto-daemon-macos-amd64"
  "$DIST_DIR/photobooth-agent-linux-amd64"
  "$DIST_DIR/Photobooth-amd64.deb"
)

for pkg in "$DIST_DIR"/*.pkg "$DIST_DIR"/*.dmg; do
  [ -f "$pkg" ] && FILES+=("$pkg")
done

EXISTING=()
for f in "${FILES[@]}"; do
  if [ -f "$f" ]; then
    EXISTING+=("$f")
  else
    echo "  [skip] tidak ditemukan: $(basename "$f")"
  fi
done

TOTAL="${#EXISTING[@]}"
if [ "$TOTAL" -eq 0 ]; then
  echo "Error: tidak ada file untuk di-upload di $DIST_DIR" >&2
  exit 1
fi

echo "==> Meng-upload $TOTAL file ke release: $TAG"
i=0
for f in "${EXISTING[@]}"; do
  i=$((i + 1))
  SIZE="$(du -h "$f" | cut -f1)"
  echo "[$i/$TOTAL] Uploading $(basename "$f") ($SIZE)..."
  gh release upload "$TAG" "$f" --clobber
done

echo "==> Selesai! Semua file berhasil diperbarui di $TAG."
