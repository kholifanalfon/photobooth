#!/usr/bin/env bash
set -euo pipefail

mkdir -p dist
echo "Building camera-agent binaries..."
GOOS=windows GOARCH=amd64 go build -o dist/camera-agent-windows-amd64.exe .
GOOS=darwin  GOARCH=arm64 go build -o dist/camera-agent-macos-arm64 .
GOOS=darwin  GOARCH=amd64 go build -o dist/camera-agent-macos-amd64 .
GOOS=linux   GOARCH=amd64 go build -o dist/camera-agent-linux-amd64 .

chmod +x dist/camera-agent-macos-arm64 dist/camera-agent-macos-amd64 dist/camera-agent-linux-amd64 "Run Camera Agent.command"

echo "Packaging macOS archives (preserves +x permissions)..."
tar -czf dist/camera-agent-macos-arm64.tar.gz -C dist camera-agent-macos-arm64 -C .. "Run Camera Agent.command"
tar -czf dist/camera-agent-macos-amd64.tar.gz -C dist camera-agent-macos-amd64 -C .. "Run Camera Agent.command"

echo "Done! Binaries & archives saved in camera-agent/dist/"
