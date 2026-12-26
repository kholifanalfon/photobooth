# Photobooth `camera-agent` (Go Single Binary)

Watches a local folder (`./tether-inbox/`) fed by **Sony Wi-Fi FTP**, **gPhoto2**, or **Sony Imaging Edge Desktop** and drives Dual-Path Capture:

1. Immediately fires `POST /api/camera/trigger` so the iPad/browser captures an instant `<video>` preview.
2. Waits until the incoming JPEG stabilizes, then uploads the full-resolution file to `POST /api/camera/upload` so the browser upgrades the temporary preview to HD.

## Build
```bash
go build -o camera-agent .
```

### Cross-Compile
```bash
GOOS=windows GOARCH=amd64 go build -o camera-agent.exe .
GOOS=darwin  GOARCH=arm64 go build -o camera-agent-mac-arm64 .
GOOS=linux   GOARCH=amd64 go build -o camera-agent-linux .
```

## Run
```bash
./camera-agent -server=https://your-photobooth-domain.com -key=YOUR_CAMERA_AGENT_KEY -event=EVENT_ID -watch=./tether-inbox
```
