#!/usr/bin/env bash
set -euo pipefail

mkdir -p dist
echo "Building photobooth-agent binaries..."
GOOS=windows GOARCH=amd64 go build -o dist/photobooth-agent-windows-amd64.exe .
GOOS=darwin  GOARCH=arm64 go build -o dist/photobooth-agent-macos-arm64 .
GOOS=darwin  GOARCH=amd64 go build -o dist/photobooth-agent-macos-amd64 .
GOOS=linux   GOARCH=amd64 go build -o dist/photobooth-agent-linux-amd64 .
echo "Done! Binaries saved in camera-agent/dist/"
