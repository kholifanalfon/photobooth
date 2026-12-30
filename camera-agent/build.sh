#!/usr/bin/env bash
set -euo pipefail

TARGET_OS="all"
WITH_INSTALLER=0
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
    --with-installer)
      WITH_INSTALLER=1
      shift
      ;;
    -h|--help)
      echo "Usage: ./build.sh [--os all|windows|macos|linux] [--with-installer]"
      exit 0
      ;;
    *)
      echo "Unknown option: $1" >&2
      echo "Usage: ./build.sh [--os all|windows|macos|linux] [--with-installer]" >&2
      exit 1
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

echo "Running tests and vet..."
go test -race ./...
go vet ./...

mkdir -p dist
rm -f dist/camera-agent-*
HOST_OS="$(go env GOOS)"
HOST_ARCH="$(go env GOARCH)"

build_agent() {
  local target_os="$1"
  local target_arch="$2"
  local output="$3"
  if { [ "$target_os" = "$HOST_OS" ] && [ "$target_arch" = "$HOST_ARCH" ]; } || [ "${CGO_ENABLED:-0}" = "1" ]; then
    echo "  -> $output (GUI enabled)"
    GOOS="$target_os" GOARCH="$target_arch" go build -tags gui -o "$output" ./cmd/photobooth-agent
  else
    echo "  -> $output (cross-compile without CGO; no GUI — use GitHub Actions for native GUI build)"
    GOOS="$target_os" GOARCH="$target_arch" go build -o "$output" ./cmd/photobooth-agent
  fi
}

echo "Building photobooth-agent binaries (target: $TARGET_OS)..."

if [ "$TARGET_OS" = "all" ] || [ "$TARGET_OS" = "windows" ]; then
  build_agent windows amd64 dist/photobooth-agent-windows-amd64.exe
  GOOS=windows GOARCH=amd64 go build -o dist/photobooth-gphoto-daemon-windows-amd64.exe ./gphoto-daemon

  if [ -f "bin/windows/gphoto2.exe" ]; then
    echo "Packaging Windows archive with bundled gphoto2..."
    rm -rf dist/windows-bundle dist/photobooth-agent-windows-amd64.zip
    mkdir -p dist/windows-bundle/bin
    cp dist/photobooth-agent-windows-amd64.exe dist/windows-bundle/
    cp dist/photobooth-gphoto-daemon-windows-amd64.exe dist/windows-bundle/
    cp -r bin/windows dist/windows-bundle/bin/windows
    (cd dist/windows-bundle && zip -qr ../photobooth-agent-windows-amd64.zip .)
    rm -rf dist/windows-bundle
  fi
fi

if [ "$TARGET_OS" = "all" ] || [ "$TARGET_OS" = "macos" ]; then
  build_agent darwin arm64 dist/photobooth-agent-macos-arm64
  GOOS=darwin GOARCH=arm64 go build -o dist/photobooth-gphoto-daemon-macos-arm64 ./gphoto-daemon
  build_agent darwin amd64 dist/photobooth-agent-macos-amd64
  GOOS=darwin GOARCH=amd64 go build -o dist/photobooth-gphoto-daemon-macos-amd64 ./gphoto-daemon
  chmod +x dist/photobooth-agent-macos-arm64 dist/photobooth-agent-macos-amd64 dist/photobooth-gphoto-daemon-macos-arm64 dist/photobooth-gphoto-daemon-macos-amd64

  echo "Packaging macOS archives (preserves +x permissions)..."
  for arch in arm64 amd64; do
    bundle_dir="dist/macos-${arch}-bundle"
    rm -rf "$bundle_dir" "dist/photobooth-agent-macos-${arch}.tar.gz"
    mkdir -p "$bundle_dir"
    cp "dist/photobooth-agent-macos-${arch}" "$bundle_dir/"
    cp "dist/photobooth-gphoto-daemon-macos-${arch}" "$bundle_dir/photobooth-gphoto-daemon"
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
fi

if [ "$TARGET_OS" = "all" ] || [ "$TARGET_OS" = "linux" ]; then
  build_agent linux amd64 dist/photobooth-agent-linux-amd64
  GOOS=linux GOARCH=amd64 go build -o dist/photobooth-gphoto-daemon-linux-amd64 ./gphoto-daemon
  chmod +x dist/photobooth-agent-linux-amd64 dist/photobooth-gphoto-daemon-linux-amd64
fi

if [ "$WITH_INSTALLER" -eq 1 ]; then
  echo "Building installers (target: $TARGET_OS)..."
  if [ "$TARGET_OS" = "all" ] || [ "$TARGET_OS" = "linux" ]; then
    if command -v dpkg-deb >/dev/null 2>&1; then
      ./installer/build-linux-deb.sh
    else
      echo "  [skip] Linux .deb: 'dpkg-deb' not found. Install it (e.g. 'sudo apt-get install dpkg') or run on Linux."
    fi
  fi
  if [ "$TARGET_OS" = "all" ] || [ "$TARGET_OS" = "macos" ]; then
    if [ "$HOST_OS" != "darwin" ]; then
      echo "  [skip] macOS .dmg/.pkg: must be built on macOS (current host: $HOST_OS)."
    else
      if command -v hdiutil >/dev/null 2>&1; then
        ./installer/build-macos-dmg.sh
      else
        echo "  [skip] macOS .dmg: 'hdiutil' not found."
      fi
      if command -v pkgbuild >/dev/null 2>&1; then
        ./installer/build-macos-pkg.sh
      else
        echo "  [skip] macOS .pkg: 'pkgbuild' not found. Install Xcode Command Line Tools ('xcode-select --install')."
      fi
    fi
  fi
  if [ "$TARGET_OS" = "all" ] || [ "$TARGET_OS" = "windows" ]; then
    if command -v iscc >/dev/null 2>&1; then
      iscc installer/photobooth.iss
    elif command -v makensis >/dev/null 2>&1; then
      makensis installer/photobooth.nsi
    else
      echo "  [skip] Windows .exe installer: neither 'iscc' (Inno Setup) nor 'makensis' (NSIS) found."
      echo "         Suggestion: install NSIS ('brew install makensis' / 'sudo apt-get install nsis' / 'choco install nsis') or Inno Setup ('choco install innosetup')."
    fi
  fi
fi

echo "Done! Binaries & archives saved in camera-agent/dist/"
