# Photobooth Enhancements Design Spec

**Date:** 2026-12-13  
**Status:** Draft for Review  
**Scope:**
1. Preset photo filters in `PreviewResult` and `canvasCompositor.js`
2. Per-slot photo cropping (pan/drag & zoom) after capture in `PreviewResult` and `canvasCompositor.js`
3. Per-device remembered frame (auto-lock last selected frame, with Back returning to `FrameSelector`)
4. Silent network printing to **Epson L3251** (Windows) from online HTTPS domain / same-LAN devices via WebSocket Cloud Relay + Windows Print Agent

---

## 1. Architecture Overview

The enhancements span three existing layers plus one new standalone companion folder:

- **Client (`client/src/`):**
  - `utils/canvasCompositor.js`: Extended `calculateCenterCrop()` (normalized pan offsets & zoom) and `composePhotosToFrame()` (CSS/Canvas filter preset application + per-slot crop transforms).
  - `components/PreviewResult.jsx`: Filter preset selector bar, interactive slot pan/zoom crop controls, and `printAgent` print method integration + re-composition when filter/crop changes.
  - `App.jsx` & `components/FrameSelector.jsx` & `components/CameraSession.jsx`: Per-device remembered frame stored in `localStorage` keyed by `eventId`, skipping `FrameSelector` on new session start while preserving `CameraSession` Back navigation to `FrameSelector`.
  - `components/PrinterConfigModal.jsx` & `components/LandingConfigDrawer.jsx`: Configuration UI for `printMethod: 'agent'`, live Print Agent connection status, Windows printer picker (defaulting/matching `EPSON L3251`), and paper size (`4R`, `A4`, `Fit`).
- **Server (`server/src/`):**
  - `index.js`: Attaches a WebSocket server (`ws`) on `/ws/print-agent` to the HTTP server.
  - `services/printAgentHub.js`: Manages connected Print Agent(s), token authentication (`PRINT_AGENT_TOKEN`), printer list registry, job dispatch, and job completion/failure acknowledgements.
  - `routes/printRoutes.js`: Extends `POST /api/print` to dispatch jobs to the connected Print Agent when `printMethod === 'agent'` (or when requested), plus `GET /api/print/agent-status` and `GET /api/print/jobs/:jobId`.
- **Windows Print Agent (`print-agent/`):**
  - Standalone Node.js client (`index.js`, `package.json`, `start-printer.bat`, `.env.example`) running on the Windows booth laptop connected to Epson L3251.
  - Connects outbound via `ws://` or `wss://` to `/ws/print-agent`, auto-reconnects with exponential backoff, enumerates installed Windows printers, and prints received images silently via Windows Print Spooler (PowerShell + .NET `System.Drawing.Printing.PrintDocument`).

---

## 2. Feature 1: Preset Photo Filters

### 2.1 Filter Presets
Define a shared constant `PHOTO_FILTER_PRESETS` (exported from `client/src/utils/canvasCompositor.js` so UI and compositor stay in sync):

| ID | Label | Canvas `ctx.filter` |
|---|---|---|
| `original` | Original | `none` |
| `bw` | B&W | `grayscale(100%) contrast(1.1)` |
| `sepia` | Vintage | `sepia(75%) contrast(1.05) brightness(1.02)` |
| `warm` | Warm | `sepia(25%) saturate(1.2) brightness(1.04)` |
| `cool` | Cool | `hue-rotate(15deg) saturate(0.95) brightness(1.02)` |
| `vivid` | Vivid | `saturate(1.35) contrast(1.12)` |

### 2.2 Compositor & Preview Behavior
- `composePhotosToFrame(photos, options)` accepts `options.filterPreset` (default `'original'`).
- Inside the slot-drawing loop, `ctx.filter` is set to the resolved preset's `ctxFilter` before `ctx.drawImage(...)` and reset to `'none'` immediately after `ctx.restore()`, so frame overlays, stickers, backgrounds, and footer text are **not** tinted by the photo filter.
- In `PreviewResult.jsx`:
  - Selecting a filter updates `selectedFilter` state and triggers re-composition via `composePhotosToFrame`, updating `compositeUrl`.
  - When `selectedFilter !== 'original'` (or crop offsets changed) and the user clicks **Download / QR / Print**, the updated composite data URL is uploaded/used so the downloaded, QR-shared, and printed image matches what is shown on screen.

---

## 3. Feature 2: Per-Slot Photo Cropping (Pan & Zoom)

### 3.1 Crop Transform Data Model
Each photo slot index `i` has an optional transform object:
```js
{
  offsetX: 0, // normalized [-1, 1], 0 = centered
  offsetY: 0, // normalized [-1, 1], 0 = centered
  zoom: 1     // [1, 2.5], 1 = default cover fit
}
```

### 3.2 `calculateCenterCrop` Extension
Extend `calculateCenterCrop(srcWidth, srcHeight, targetWidth, targetHeight, transform = {})` in `client/src/utils/canvasCompositor.js`:
- Preserve full backward compatibility when `transform` is omitted (defaults `offsetX = 0`, `offsetY = 0`, `zoom = 1`).
- Compute base cover scale: `baseScale = Math.max(tW / sW, tH / sH)`.
- Apply clamped zoom: `effectiveScale = baseScale * clamp(zoom, 1, 2.5)`.
- Compute `cropW = tW / effectiveScale`, `cropH = tH / effectiveScale`.
- Maximum slack in source pixels: `maxShiftX = Math.max(0, (sW - cropW) / 2)`, `maxShiftY = Math.max(0, (sH - cropH) / 2)`.
- Final crop origin:
  - `cropX = maxShiftX + clamp(offsetX, -1, 1) * maxShiftX`
  - `cropY = maxShiftY + clamp(offsetY, -1, 1) * maxShiftY`
- This guarantees `cropX >= 0`, `cropY >= 0`, `cropX + cropW <= sW`, and `cropY + cropH <= sH` (no blank borders).

### 3.3 UI Interaction in `PreviewResult.jsx`
- Users tap/click a slot indicator (or tap directly on a photo slot in the preview) to select **Slot 1..N** for adjustment, or use drag/touch gestures on the active slot editor panel.
- Dragging horizontally/vertically updates `offsetX` / `offsetY` smoothly; a compact zoom slider (`1.0x` – `2.5x`) and a **Reset** button allow fine-tuning or returning to center.
- Re-composition is debounced/throttled during drag (or rendered live in a lightweight slot crop preview and committed to `composePhotosToFrame` on pointer release) to keep mobile/tablet interaction smooth.

---

## 4. Feature 3: Per-Device Remembered Frame (Auto-Lock)

### 4.1 Storage & Keying
- Key in `localStorage`: `photobooth_locked_frame_<eventId>` (or `photobooth_locked_frame_default` when no `eventId` is active), storing `{ frameId, updatedAt }`.

### 4.2 Session Flow (`App.jsx`, `FrameSelector.jsx`, `CameraSession.jsx`)
1. When the user selects a frame in `FrameSelector.jsx` and proceeds, save the chosen `frame.id` to `localStorage` under the active event key.
2. When a new session starts from `LandingPage` (and the app would normally transition to `FrameSelector`):
   - Check `localStorage` for a saved `frameId` for the active event.
   - Verify that `frameId` still exists in the active event's available frames (preset or custom frames).
   - **If valid:** auto-select that frame and transition **directly to `CameraSession`**, skipping `FrameSelector`.
   - **If missing or invalid:** open `FrameSelector` as usual.
3. **Back Button:** Pressing Back in `CameraSession` always navigates to `FrameSelector` (never back to `LandingPage` directly), allowing the user or operator to pick a different frame, which overwrites the saved frame in `localStorage`.

---

## 5. Feature 4: Silent Print to Epson L3251 via WebSocket Cloud Relay + Windows Print Agent

### 5.1 Backend Components (`server/src/`)
1. **WebSocket Hub (`server/src/services/printAgentHub.js`):**
   - Attaches `WebSocketServer` (`ws`) to the HTTP server in `server/src/index.js` at path `/ws/print-agent`.
   - Authenticates incoming agent connections using `PRINT_AGENT_TOKEN` (from query `?token=...` or `Authorization: Bearer ...` header). Rejects unauthorized connections with close code `4001`.
   - Maintains connected agent state: `{ agentId, name, printers: string[], connectedAt, lastHeartbeat }`.
   - Handles messages from agent:
     - `register`: `{ type: 'register', agentName, printers: [...] }`
     - `heartbeat`: `{ type: 'heartbeat' }`
     - `job_ack`: `{ type: 'job_ack', jobId, status: 'PRINTING' | 'COMPLETED' | 'FAILED', error? }`
   - Exposes `dispatchPrintJob({ jobId, imageBase64, printerName, paperSize, copies, orientation })` which sends `{ type: 'print_job', ... }` to the active agent and tracks job status in memory (and updates Prisma `PrintJob` if `DATABASE_URL` is configured).
2. **Print Routes (`server/src/routes/printRoutes.js`):**
   - `GET /api/print/agent-status`: Returns `{ connected: boolean, agentName, printers: string[], lastSeen }`.
   - `POST /api/print`: Accepts `{ sessionId, copies, printerName, paperSize, orientation, printMethod, imageDataUrl }`.
     - If `printMethod === 'agent'`:
       - Validates that an agent is connected (returns `503` with clear message `"Print Agent offline"` if not).
       - Dispatches the print job to `printAgentHub` and returns `{ success: true, jobId, status: 'DISPATCHED' }`.
     - Preserves existing behavior for `'kiosk'` / `'browser'` / `'bluetooth'`.
   - `GET /api/print/jobs/:jobId`: Returns current job status (`DISPATCHED`, `PRINTING`, `COMPLETED`, `FAILED`, `error`).

### 5.2 Windows Print Agent (`print-agent/`)
- Files:
  - `print-agent/package.json` (depends only on `ws` and `dotenv`)
  - `print-agent/index.js`
  - `print-agent/.env.example` (`SERVER_WS_URL`, `PRINT_AGENT_TOKEN`, `DEFAULT_PRINTER_NAME=EPSON L3251 Series`, `AGENT_NAME=Booth-Laptop`)
  - `print-agent/start-printer.bat` (launches `node index.js` with pause on error)
- **Printer Discovery on Windows:** Runs `powershell -NoProfile -Command "Get-Printer | Select-Object -ExpandProperty Name"` on startup and sends the list in `register`.
- **Silent Print Execution on Windows:**
  - Decodes `imageBase64` to a temporary `.png` file in `os.tmpdir()`.
  - Invokes PowerShell with `.NET System.Drawing.Printing.PrintDocument` targeting `printerName` (falling back to `DEFAULT_PRINTER_NAME` or Windows default printer), setting `PaperSize` (`4R` = 400x600 hundredths of an inch / 4x6 in, `A4` = 827x1169, or printer default) and `PrinterSettings.Copies = copies`, scaling the image to fit/fill cleanly with `StandardPrintController` (no print dialog!).
  - Supports `--dry-run` CLI flag to verify WebSocket + image decode without sending to the physical spooler.
  - Cleans up temporary `.png` file after printing and sends `job_ack` (`COMPLETED` or `FAILED`).
  - Auto-reconnects on WebSocket close/error with exponential backoff (1s up to 15s).

### 5.3 Client Printer Config & Print Flow
- `PrinterConfigModal.jsx` and `LandingConfigDrawer.jsx`:
  - Add `'agent'` ("Print Agent (Epson / LAN)") to `printMethod` options.
  - Poll/fetch `GET /api/print/agent-status` when the modal/drawer opens to show **Online / Offline** badge and populate a dropdown of detected Windows printers (e.g. `EPSON L3251 Series`).
  - Paper size selector: `4R (10x15 cm)`, `A4`, `Auto / Driver Default`.
- `PreviewResult.jsx`:
  - When `printMethod === 'agent'`, sends the final composite `imageDataUrl` (with active filter & crop applied), `printerName`, `paperSize`, `copies`, and `orientation` to `POST /api/print`, then polls `GET /api/print/jobs/:jobId` briefly until `COMPLETED` or `FAILED` (with a clear status message in `PrintProgressModal`).

---

## 6. Error Handling & Testing Strategy

- **Error Handling:**
  - Print Agent offline -> `POST /api/print` returns `503` with actionable Indonesian error message; UI informs operator without freezing.
  - Windows spooler error -> Agent captures stderr/exception, sends `FAILED` + message to server, UI displays error.
  - Invalid/expired saved frame in `localStorage` -> Silently cleared and falls back to `FrameSelector`.
- **Testing:**
  - **Client Unit Tests:**
    - `calculateCenterCrop` with `offsetX`, `offsetY`, `zoom` clamping and boundary safety.
    - `composePhotosToFrame` with `filterPreset` and slot crop transforms.
    - Per-device frame memory helper (`saveDeviceFrame` / `getDeviceFrame` / fallback when frame missing).
  - **Server Integration Tests:**
    - `printAgentHub` WebSocket auth, registration, `GET /api/print/agent-status`, `POST /api/print` with `printMethod: 'agent'` (online & offline 503 cases), and `job_ack` status updates.
