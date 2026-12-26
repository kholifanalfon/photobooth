#!/usr/bin/env bash
set -euo pipefail

mkdir -p dist
echo "Building camera-agent binaries..."
GOOS=windows GOARCH=amd64 go build -o dist/camera-agent-windows-amd64.exe .
GOOS=darwin  GOARCH=arm64 go build -o dist/camera-agent-macos-arm64 .
GOOS=darwin  GOARCH=amd64 go build -o dist/camera-agent-macos-amd64 .
GOOS=linux   GOARCH=amd64 go build -o dist/camera-agent-linux-amd64 .
echo "Done! Binaries saved in camera-agent/dist/"
