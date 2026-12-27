#!/usr/bin/env bash
cd "$(dirname "$0")"
if [ -t 1 ]; then
  # Best-effort maximize for xterm-compatible Linux terminals
  printf '\033[9;1t'
fi
if [ -f "./dist/camera-agent-linux-amd64" ]; then
  chmod +x ./dist/camera-agent-linux-amd64
  ./dist/camera-agent-linux-amd64
elif [ -f "./camera-agent" ]; then
  chmod +x ./camera-agent
  ./camera-agent
else
  echo "Binary camera-agent belum ditemukan. Jalankan ./build.sh dulu."
fi
echo ""
read -rp "Tekan Enter untuk menutup..."
