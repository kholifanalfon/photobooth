#!/usr/bin/env bash
set -euo pipefail

mkdir -p dist
rm -f dist/camera-agent-*
echo "Building photobooth-agent binaries..."
GOOS=windows GOARCH=amd64 go build -o dist/photobooth-agent-windows-amd64.exe .
GOOS=windows GOARCH=amd64 go build -o dist/photobooth-gphoto-daemon-windows-amd64.exe ./gphoto-daemon
GOOS=darwin  GOARCH=arm64 go build -o dist/photobooth-agent-macos-arm64 .
GOOS=darwin  GOARCH=arm64 go build -o dist/photobooth-gphoto-daemon-macos-arm64 ./gphoto-daemon
GOOS=darwin  GOARCH=amd64 go build -o dist/photobooth-agent-macos-amd64 .
GOOS=darwin  GOARCH=amd64 go build -o dist/photobooth-gphoto-daemon-macos-amd64 ./gphoto-daemon
GOOS=linux   GOARCH=amd64 go build -o dist/photobooth-agent-linux-amd64 .

chmod +x dist/photobooth-agent-macos-arm64 dist/photobooth-agent-macos-amd64 dist/photobooth-agent-linux-amd64 dist/photobooth-gphoto-daemon-macos-arm64 dist/photobooth-gphoto-daemon-macos-amd64 "Run Camera Agent.command"

echo "Packaging macOS archives (preserves +x permissions)..."
for arch in arm64 amd64; do
  bundle_dir="dist/macos-${arch}-bundle"
  rm -rf "$bundle_dir" "dist/photobooth-agent-macos-${arch}.tar.gz"
  mkdir -p "$bundle_dir"
  cp "dist/photobooth-agent-macos-${arch}" "$bundle_dir/"
  cp "dist/photobooth-gphoto-daemon-macos-${arch}" "$bundle_dir/photobooth-gphoto-daemon"
  cp "Run Camera Agent.command" "$bundle_dir/"
  if [ -f "bin/darwin-${arch}/gphoto2" ]; then
    echo "  Bundling bin/darwin-${arch} into macOS ${arch} archive..."
    mkdir -p "$bundle_dir/bin"
    cp -r "bin/darwin-${arch}" "$bundle_dir/bin/darwin"
  elif [ -f "bin/darwin/gphoto2" ]; then
    echo "  Bundling bin/darwin into macOS ${arch} archive..."
    mkdir -p "$bundle_dir/bin"
    cp -r "bin/darwin" "$bundle_dir/bin/darwin"
  fi
  tar -czf "dist/photobooth-agent-macos-${arch}.tar.gz" -C "$bundle_dir" .
  rm -rf "$bundle_dir"
done

if [ -f "bin/windows/gphoto2.exe" ]; then
  echo "Packaging Windows archive with bundled gphoto2..."
  rm -rf dist/windows-bundle dist/photobooth-agent-windows-amd64.zip
  mkdir -p dist/windows-bundle/bin
  cp dist/photobooth-agent-windows-amd64.exe dist/windows-bundle/
  cp dist/photobooth-gphoto-daemon-windows-amd64.exe dist/windows-bundle/
  cp "Run Camera Agent.bat" dist/windows-bundle/
  cp -r bin/windows dist/windows-bundle/bin/windows
  (cd dist/windows-bundle && zip -qr ../photobooth-agent-windows-amd64.zip .)
  rm -rf dist/windows-bundle
fi

echo "Done! Binaries & archives saved in camera-agent/dist/"
