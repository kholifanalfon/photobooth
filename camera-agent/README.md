# Photobooth Camera Agent

Local companion agent for camera tethering (FTP / PTP/IP / Hybrid), live preview, HTTPS/SSE event relay, and silent printing.

## Build

```bash
cd camera-agent

# With Fyne desktop GUI (requires CGO + platform GUI deps)
go build -tags gui -o photobooth-agent ./cmd/photobooth-agent

# Headless / no-GUI build
go build -o photobooth-agent ./cmd/photobooth-agent

# Companion gphoto2 daemon
go build -o photobooth-gphoto-daemon ./gphoto-daemon

# Build all release binaries into dist/ (Windows, macOS arm64/amd64, Linux + gphoto-daemon)
./build.sh

# Or target a specific OS (all | windows | macos | linux)
./build.sh --os linux
./build.sh --os macos
# Build binaries and installers together
./build.sh --os linux --with-installer
./build.sh --os macos --with-installer
```

## Packaging / Installers

After running `./build.sh`, build OS installers from `camera-agent/`:

- **Linux (`.deb`)**: `./installer/build-linux-deb.sh`
- **macOS (`.dmg` / `.pkg`, run on macOS)**: `./installer/build-macos-dmg.sh` or `./installer/build-macos-pkg.sh`
- **Windows (`.exe`)**: compile `installer/photobooth.iss` (Inno Setup) or `installer/photobooth.nsi` (NSIS)

## Upload Release

Requires the GitHub CLI (`gh`) authenticated with the repository:

```bash
cd camera-agent

# Default tag: photobooth-agent-v1.0.0 (--os all)
./upload-release.sh

# Specify a custom tag (auto-creates tag & release notes if missing)
./upload-release.sh photobooth-agent-v1.0.1

# Update assets for a specific OS only (keeps other OS assets intact)
./upload-release.sh --tag photobooth-agent-v1.0.1 --os linux
```

Runs `go test -race ./... && go vet ./...` before uploading. When `--os all`, removes old assets first; when targeting a single OS, replaces only that OS's assets with `--clobber`.

## Run

- **GUI mode (default when built with `-tags gui`):**
  ```bash
  ./photobooth-agent
  ```
- **Headless mode:**
  ```bash
  ./photobooth-agent -headless
  ```
- **Self-update:**
  ```bash
  ./photobooth-agent -update
  ```

## Architecture

- `cmd/photobooth-agent`: CLI entrypoint and in-process service lifecycle runtime
- `internal/config`: Runtime config, `config.json` persistence, merge precedence, path resolution
- `internal/events`: Event bus, ring-buffer logs, and `LogWriter`
- `internal/camera`: `gphoto2` wrapper, `ModeState`, `Backend` strategies (`ftp`, `ptpip`, `hybrid`), `PTPIPSim`, and directory `Watcher`
- `internal/ftp`: Passive-mode Wi-Fi camera FTP server (`:2121`)
- `internal/liveview`: Frame hub, WebSocket/HTTP push, and MJPEG stream handler
- `internal/printer`: OS printer backends (`cups`, `windows`, `dryrun`), `SimStore`, and WebSocket auto-print `Agent`
- `internal/server`: HTTP/HTTPS server, `SSEHub`, TLS self-signed cert generator, and route handlers
- `internal/updater`: GitHub Releases self-updater and platform `ReexecSelf`
- `internal/ui/fyne`: Fyne desktop GUI (darkroom theme) and `!gui` fallback stub
