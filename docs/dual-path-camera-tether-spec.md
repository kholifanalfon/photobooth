# Dual-Path Capture Specification (Wi-Fi FTP / Hot Folder → Go `camera-agent` → SSE)

## 1. Overview
Architecture for pairing an external mirrorless/DSLR camera (e.g., **Sony a6400 + external flash**) with the browser-based photobooth (`CameraSession.jsx`) without sacrificing perceived speed or print quality.

- **Instant Preview Path (0 ms):** When `camera-agent` detects a new photo arriving, it immediately fires `POST /api/camera/trigger`. The server broadcasts SSE `shutter-triggered`, and the browser captures an instant frame from its `<video>` live view with flash feedback.
- **HD Upgrade Path (~0.5–2 s):** Once the camera finishes transferring the original JPEG, `camera-agent` uploads it via `POST /api/camera/upload`. The server saves it under `uploads/tether/<eventId>/` and broadcasts SSE `photo-ready`. The browser silently replaces the temporary snapshot with the full-resolution camera JPEG.

## 2. Architecture
```text
[Sony a6400 + Flash]
      │  (Wi-Fi FTP / USB gPhoto2 / Sony Imaging Edge)
      ▼
[Mini PC / Laptop: camera-agent (Go single binary)]
  ├── Watch Dir: ./tether-inbox/
  ├── (1) Trigger  → POST /api/camera/trigger
  └── (2) Upload   → POST /api/camera/upload
      ▼
[Photobooth Backend (server/)]
  ├── Auth: header x-agent-key (CAMERA_AGENT_KEY)
  ├── Static: /uploads/tether/<eventId>/<filename>
  └── SSE: GET /api/camera/stream?eventId=<id>&sessionId=<id>
      ▼
[iPad / Browser: CameraSession.jsx]
  ├── shutter-triggered → instant snapshot from <video>
  └── photo-ready       → upgrade photo to HD JPEG URL
```

## 3. API Contracts

### `GET /api/camera/stream`
- Query params: `eventId` (optional), `sessionId` (optional).
- Response: `text/event-stream`.
- Sends heartbeat comment `: ping\n\n` every 20s to prevent iOS Safari idle disconnects.
- Events:
  - `shutter-triggered`: `{ "shotId": "string", "eventId": "string", "timestamp": 1735134000000 }`
  - `photo-ready`: `{ "shotId": "string", "eventId": "string", "filename": "string", "url": "/uploads/tether/...", "timestamp": 1735134000000 }`

### `POST /api/camera/trigger`
- Header: `x-agent-key: <CAMERA_AGENT_KEY>` (validated when env var is set).
- Body JSON: `{ "shotId": "string", "eventId": "string" }`
- Broadcasts `shutter-triggered` to matching SSE clients.

### `POST /api/camera/upload`
- Header: `x-agent-key: <CAMERA_AGENT_KEY>` (validated when env var is set).
- Body JSON: `{ "shotId": "string", "eventId": "string", "filename": "string", "imageData": "data:image/jpeg;base64,..." }`
- Writes file to `uploads/tether/<eventId>/<sanitizedFilename>` and broadcasts `photo-ready`.

## 4. Go `camera-agent` Configuration
Environment variables (or CLI flags):
| Variable | Default | Description |
|---|---|---|
| `SERVER_URL` | `http://localhost:3001` | Target photobooth backend URL |
| `CAMERA_AGENT_KEY` | `""` | Shared secret sent in `x-agent-key` header |
| `EVENT_ID` | `default` | Event ID to route photos to |
| `WATCH_DIR` | `./tether-inbox` | Local folder watched for incoming JPEGs |
| `POLL_INTERVAL_MS` | `250` | Folder scan interval |

### Build Single Binary
```bash
cd camera-agent
go build -o camera-agent .
# Cross-compile examples:
GOOS=windows GOARCH=amd64 go build -o camera-agent.exe .
GOOS=darwin  GOARCH=arm64 go build -o camera-agent-mac-arm64 .
GOOS=linux   GOARCH=amd64 go build -o camera-agent-linux .
```

## 5. Sony a6400 Wi-Fi FTP Setup
1. Connect Sony a6400 and laptop to the same **5GHz Wi-Fi router / hotspot**.
2. Set `Menu → Network → FTP Transfer Func. → Server Setting → Server 1`:
   - Host Name: `<laptop local IP>`
   - Port: `2121` (if using local FTP server pointing to `./tether-inbox/`)
   - Secure Protocol: `Off`, Passive Mode: `On`
3. Enable `FTP Function = On`, `Auto FTP Transfer = On`, `Target = Only JPEG`.
4. Set JPEG size to **`M` (~10MP)** or **`S` (~6MP)** for ~0.5–1 s Wi-Fi transfer while keeping sharp 4R print quality.
