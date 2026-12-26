#!/usr/bin/env bash
cd "$(dirname "$0")"
if [ -f "./dist/camera-agent-macos-arm64" ] && [ "$(uname -m)" = "arm64" ]; then
  chmod +x ./dist/camera-agent-macos-arm64
  ./dist/camera-agent-macos-arm64
elif [ -f "./dist/camera-agent-macos-amd64" ]; then
  chmod +x ./dist/camera-agent-macos-amd64
  ./dist/camera-agent-macos-amd64
elif [ -f "./camera-agent" ]; then
  chmod +x ./camera-agent
  ./camera-agent
else
  echo "Binary camera-agent belum ditemukan. Jalankan ./build.sh dulu."
fi
echo ""
read -rp "Tekan Enter untuk menutup..."
