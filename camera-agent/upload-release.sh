#!/usr/bin/env bash
set -euo pipefail

TAG="photobooth-agent-v1.0.0"
TARGET_OS="all"

while [ $# -gt 0 ]; do
  case "$1" in
    --os)
      TARGET_OS="${2:-}"
      shift 2
      ;;
    --os=*)
      TARGET_OS="${1#*=}"
      shift
      ;;
    --tag)
      TAG="${2:-}"
      shift 2
      ;;
    --tag=*)
      TAG="${1#*=}"
      shift
      ;;
    -h|--help)
      echo "Usage: ./upload-release.sh [tag] [--tag <tag>] [--os all|windows|macos|linux]"
      exit 0
      ;;
    -*)
      echo "Unknown option: $1" >&2
      echo "Usage: ./upload-release.sh [tag] [--tag <tag>] [--os all|windows|macos|linux]" >&2
      exit 1
      ;;
    *)
      TAG="$1"
      shift
      ;;
  esac
done

case "$TARGET_OS" in
  all|windows|linux) ;;
  macos|darwin) TARGET_OS="macos" ;;
  *)
    echo "Error: invalid --os '$TARGET_OS' (expected: all, windows, macos, linux)" >&2
    exit 1
    ;;
esac

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DIST_DIR="$SCRIPT_DIR/dist"

if ! command -v gh >/dev/null 2>&1; then
  echo "Error: GitHub CLI (gh) belum terpasang." >&2
  exit 1
fi

echo "==> Menjalankan go test -race & go vet..."
(cd "$SCRIPT_DIR" && go test -race ./... && go vet ./...)

FILES=()
if [ "$TARGET_OS" = "all" ] || [ "$TARGET_OS" = "windows" ]; then
  FILES+=(
    "$DIST_DIR/photobooth-agent-windows-amd64.exe"
    "$DIST_DIR/photobooth-gphoto-daemon-windows-amd64.exe"
    "$DIST_DIR/Photobooth-Setup.exe"
  )
fi
if [ "$TARGET_OS" = "all" ] || [ "$TARGET_OS" = "macos" ]; then
  FILES+=(
    "$DIST_DIR/photobooth-agent-macos-arm64"
    "$DIST_DIR/photobooth-gphoto-daemon-macos-arm64"
    "$DIST_DIR/photobooth-agent-macos-amd64"
    "$DIST_DIR/photobooth-gphoto-daemon-macos-amd64"
  )
  for pkg in "$DIST_DIR"/*.pkg "$DIST_DIR"/*.dmg; do
    [ -f "$pkg" ] && FILES+=("$pkg")
  done
fi
if [ "$TARGET_OS" = "all" ] || [ "$TARGET_OS" = "linux" ]; then
  FILES+=(
    "$DIST_DIR/photobooth-agent-linux-amd64"
    "$DIST_DIR/Photobooth-amd64.deb"
  )
fi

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
  echo "Error: tidak ada file untuk di-upload di $DIST_DIR (target: $TARGET_OS)" >&2
  exit 1
fi

if ! gh release view "$TAG" >/dev/null 2>&1; then
  echo "==> Release $TAG belum ada, membuat tag & release baru dengan auto-changelog..."
  gh release create "$TAG" --title "$TAG" --generate-notes
elif [ "$TARGET_OS" = "all" ]; then
  echo "==> Membersihkan semua asset lama di release: $TAG"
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
else
  echo "==> Memperbarui asset khusus OS '$TARGET_OS' di release: $TAG (asset OS lain dipertahankan)"
fi

echo "==> Meng-upload $TOTAL file ke release: $TAG"
i=0
for f in "${EXISTING[@]}"; do
  i=$((i + 1))
  SIZE="$(du -h "$f" | cut -f1)"
  echo "[$i/$TOTAL] Uploading $(basename "$f") ($SIZE)..."
  gh release upload "$TAG" "$f" --clobber
done

echo "==> Selesai! File untuk target '$TARGET_OS' berhasil diperbarui di $TAG."
