#!/usr/bin/env bash
cd "$(dirname "$0")"
if [ "$(uname)" = "Darwin" ] && command -v osascript >/dev/null 2>&1; then
  osascript -e 'tell application "Terminal" to set bounds of front window to {0, 0, 1920, 1080}' >/dev/null 2>&1 || true
fi
if [ -f "./photobooth-agent-macos-arm64" ] && [ "$(uname -m)" = "arm64" ]; then
  chmod +x ./photobooth-agent-macos-arm64
  xattr -d com.apple.quarantine ./photobooth-agent-macos-arm64 2>/dev/null || true
  ./photobooth-agent-macos-arm64
elif [ -f "./photobooth-agent-macos-amd64" ]; then
  chmod +x ./photobooth-agent-macos-amd64
  xattr -d com.apple.quarantine ./photobooth-agent-macos-amd64 2>/dev/null || true
  ./photobooth-agent-macos-amd64
elif [ -f "./dist/photobooth-agent-macos-arm64" ] && [ "$(uname -m)" = "arm64" ]; then
  chmod +x ./dist/photobooth-agent-macos-arm64
  xattr -d com.apple.quarantine ./dist/photobooth-agent-macos-arm64 2>/dev/null || true
  ./dist/photobooth-agent-macos-arm64
elif [ -f "./dist/photobooth-agent-macos-amd64" ]; then
  chmod +x ./dist/photobooth-agent-macos-amd64
  xattr -d com.apple.quarantine ./dist/photobooth-agent-macos-amd64 2>/dev/null || true
  ./dist/photobooth-agent-macos-amd64
elif [ -f "./camera-agent-macos-arm64" ] && [ "$(uname -m)" = "arm64" ]; then
  chmod +x ./camera-agent-macos-arm64
  xattr -d com.apple.quarantine ./camera-agent-macos-arm64 2>/dev/null || true
  ./camera-agent-macos-arm64
elif [ -f "./camera-agent-macos-amd64" ]; then
  chmod +x ./camera-agent-macos-amd64
  xattr -d com.apple.quarantine ./camera-agent-macos-amd64 2>/dev/null || true
  ./camera-agent-macos-amd64
elif [ -f "./dist/camera-agent-macos-arm64" ] && [ "$(uname -m)" = "arm64" ]; then
  chmod +x ./dist/camera-agent-macos-arm64
  xattr -d com.apple.quarantine ./dist/camera-agent-macos-arm64 2>/dev/null || true
  ./dist/camera-agent-macos-arm64
elif [ -f "./dist/camera-agent-macos-amd64" ]; then
  chmod +x ./dist/camera-agent-macos-amd64
  xattr -d com.apple.quarantine ./dist/camera-agent-macos-amd64 2>/dev/null || true
  ./dist/camera-agent-macos-amd64
elif [ -f "./camera-agent" ]; then
  chmod +x ./camera-agent
  xattr -d com.apple.quarantine ./camera-agent 2>/dev/null || true
  ./camera-agent
else
  echo "Binary camera-agent belum ditemukan. Jalankan ./build.sh dulu."
fi
echo ""
read -rp "Tekan Enter untuk menutup..."
