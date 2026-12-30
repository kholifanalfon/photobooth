# `camera-agent` Total Refactor (Fyne GUI Only) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Refactor `camera-agent/` into `cmd/photobooth-agent` + `internal/*` with Fyne Go as the sole interactive UI, removing the legacy Bubbletea TUI, hidden globals, duplicate state, swallowed errors, and un-cancellable goroutines while preserving 100% of existing features, endpoints, visuals, and `dist/` binary names.

**Architecture:** Extract each domain into a focused `internal/` package with strict one-way dependencies (`cmd/photobooth-agent` → `ui/fyne`, `server`, `ftp`, `camera`, `liveview`, `printer`, `updater`; `server` → `config`, `events`, `camera`, `liveview`, `printer`; domain packages → `config`, `events` only). Root `package main` files stay intact through Tasks 1–10 so every intermediate commit compiles and tests cleanly; Task 11 adds `cmd/photobooth-agent/{main.go,runtime.go,console_*.go}`, deletes root legacy files, tidies `go.mod`, updates build/CI/installer paths, and runs the full verification gate.

**Tech Stack:** Go (`photobooth-camera-agent`, `go 1.26.0` in `go.mod`, verified locally on Go `1.27.5` with `CGO_ENABLED=1`), Fyne `v2.8.5`, `gorilla/websocket v1.5.3`, stdlib `testing` + `httptest` + `t.TempDir()`.

**Spec:** [docs/superpowers/specs/2026-12-30-camera-agent-refactor-design.md](../specs/2026-12-30-camera-agent-refactor-design.md)

## Global Constraints

- Module: `photobooth-camera-agent` (`camera-agent/go.mod`, `go 1.26.0`); do not add mock frameworks or new external dependencies.
- Remove `charmbracelet/bubbles`, `charmbracelet/bubbletea`, `charmbracelet/lipgloss`, terminal indirect deps, and unused `golang.org/x/term` via `go mod tidy`.
- Only 3 small 2-method interfaces: `config.Store` (`Load`, `Save`), `camera.Backend` (`Name`, `Trigger`), `printer.Printer` (`List`, `Print`).
- Zero circular imports; `internal/liveview` must not import `internal/camera` (use a `SourceInfo` callback).
- Preserve all HTTP routes, SSE event names, JSON payload shapes, FTP credentials (`photobooth`/`1234`), CORS `*`, and Fyne darkroom theme/Indonesian copy.
- `//go:embed` assets live inside their owning package: `internal/printer/print-windows.ps1`, `internal/ui/fyne/icon.png`.
- Preserve `dist/` output binary names (`photobooth-agent-windows-amd64.exe`, `photobooth-agent-macos-arm64`, `photobooth-agent-macos-amd64`, `photobooth-agent-linux-amd64`, `photobooth-gphoto-daemon-*`) and CI flags (`-tags gui`, Windows `-ldflags "-H=windowsgui"`).
- Do not modify `camera-agent/gphoto-daemon/` or `camera-agent/run-camera-agent.sh`.
- Delete legacy/dead functions: `runInteractiveTUI`, `promptValue`, `selectOption`, `selectYesNo`, `loadOrCreatePrintToken`, `relaunchInTerminalIfNeeded`.
- Every Fyne widget update from a goroutine must be wrapped in `fyne.Do(...)`.
- Required final gate: `go mod tidy`, `go test -race ./...`, `go vet ./...`, `go build -tags gui ./cmd/photobooth-agent`, `go build ./cmd/photobooth-agent`, `go build ./gphoto-daemon`.

## Review Focus

- Explicit CLI flag overriding `config.json` while unset flags preserve saved `config.json` values (including `*bool` fields `UseHTTPS`, `EnablePrint`, `PrintDryRun`) in both GUI and `-headless` modes → tested in Task 1 (`TestMergePrecedence`).
- Duplicate `photo-ready` suppressed by `Watcher.MarkSeen`, `Watcher.Run(ctx)` exiting promptly when `ctx` is cancelled during `waitUntilStable`, and hot-switching `watchDir` to a missing folder recovering cleanly → tested in Task 4 (`TestWatcherMarkSeenPreventsDuplicate`, `TestWatcherCancelDuringStableWait`, `TestWatcherHotSwitchMissingDirRecovers`).
- Path traversal filenames (`../../evil.jpg`) rejected or confined to target directories on FTP `STOR` and `/print-sim/files/` → tested in Task 5 (`TestFTPServerAuthStorAndTraversal`) and Task 7 (`TestSimStoreHandleFileRejectsTraversal`).
- Slow/full SSE client channel never stalling `SSEHub.Broadcast` for other clients, and malformed JSON / unknown ID on `/api/sim/profile` returning HTTP `400` → tested in Task 9 (`TestSSEHubNonBlockingBroadcast`, `TestSimProfileMalformedAndUnknown`).
- Clean cancellation without busy-spin or hang: FTP accept loop on `ctx.Done()`, `liveview` stale frame cutoff (>5s) and `r.Context()` cancel, and `printer.Agent` exiting during reconnect backoff on `ctx.Done()` → tested in Task 5 (`TestFTPServerCtxCancel`), Task 6 (`TestLiveViewStaleFrameAndCancel`), Task 7 (`TestAgentStopsDuringBackoff`).

---

## File Structure Map

```text
camera-agent/
├── cmd/photobooth-agent/
│   ├── main.go              # Task 11: flags, flag.Visit, load config once, DI, GUI/-headless
│   ├── runtime.go           # Task 11: in-process Start/Restart/Stop with ctx + WaitGroup
│   ├── console_other.go     # Task 11: //go:build !windows
│   └── console_windows.go   # Task 11: //go:build windows
├── internal/config/
│   ├── config.go            # Task 1: Config, EnvOrDefault, Apply, ToPersisted, Merge, ResolvePaths
│   ├── store.go             # existing
│   └── store_test.go        # Task 1: extend with round-trip & precedence tests
├── internal/events/
│   ├── bus.go               # existing
│   ├── logwriter.go         # Task 2: LogWriter + parseLogLine
│   ├── bus_test.go          # existing
│   └── logwriter_test.go    # Task 2: tag/level parsing & MaxLogEntries cap
├── internal/camera/
│   ├── gphoto.go            # Task 3: ModeState, ResolveGphoto2Path, GphotoEnv, RunGphotoCommand, daemon helpers
│   ├── daemon_other.go      # Task 3: //go:build !windows
│   ├── daemon_windows.go    # Task 3: //go:build windows
│   ├── backend.go           # Task 3: Backend interface + ftp/ptpip/hybrid implementations
│   ├── ptpip_sim.go         # Task 3: PTPIPSim struct (profiles + TCP :15740, ctx shutdown)
│   ├── camera_sim.go        # Task 3: DetectClientIP + HandleCameraSimPage
│   ├── gphoto_test.go       # Task 3
│   ├── ptpip_sim_test.go    # Task 3
│   ├── watcher.go           # Task 4: Watcher (single seen map, MarkSeen, SetWatchDir, PostJSON, IsImageFile, MimeForExt)
│   └── watcher_test.go      # Task 4
├── internal/ftp/
│   ├── server.go            # Task 5: Server (TCP :2121, ctx shutdown, SetWatchDir)
│   └── server_test.go       # Task 5
├── internal/liveview/
│   ├── service.go           # Task 6: Service (frame hub, MJPEG, WS, push, gphoto movie)
│   └── service_test.go      # Task 6
├── internal/printer/
│   ├── printer.go           # Task 7: Job, Printer interface, NewPrinter, NewOSPrinter
│   ├── cups.go              # Task 7: lpstat -a / lp
│   ├── windows.go           # Task 7: PowerShell + //go:embed print-windows.ps1
│   ├── print-windows.ps1    # Task 7 (copied), root removed in Task 11
│   ├── dryrun.go            # Task 7: dry-run backend
│   ├── sim_store.go         # Task 7: SimStore + /print-sim handlers
│   ├── agent.go             # Task 7: Agent WS client (ctx shutdown, writeMu, DecodeImageDataURL, DerivePrintWSURL, BuildPrintTLSConfig)
│   └── printer_test.go      # Task 7
├── internal/updater/
│   ├── updater.go           # Task 8: ReleaseTag, ExpectedAssetName, CleanupOldBinary, RunSelfUpdate
│   ├── reexec_unix.go       # Task 8: //go:build !windows
│   ├── reexec_windows.go    # Task 8: //go:build windows
│   └── updater_test.go      # Task 8
├── internal/server/
│   ├── server.go            # Task 9: Server, Functional Options, router, Run(ctx)
│   ├── sse.go               # Task 9: SSEHub (non-blocking Broadcast)
│   ├── tls.go               # Task 9: EnsureSelfSignedCert
│   ├── net.go               # Task 9: GetLocalIP, IsPrivateLANIPv4
│   ├── simulator_html.go    # Task 9: simulatorHTML
│   ├── handlers_photos.go   # Task 9: /photos/, /photos/latest
│   ├── handlers_trigger.go  # Task 9: /trigger-camera, /sim/trigger, /sim/countdown, /sim/upload
│   ├── handlers_print.go    # Task 9: /printers, /print, /api/print, /api/printers
│   └── server_test.go       # Task 9
└── internal/ui/fyne/
    ├── icon.png             # Task 10 (copied), root removed in Task 11
    ├── theme.go             # Task 10: darkroomTheme & palette
    ├── widgets.go           # Task 10: selectableText, logRow, muted, heading, hairline, ledgerRow
    ├── app.go               # Task 10: //go:build gui shell, Callbacks, pageCtx, Home Dir modal
    ├── dashboard.go         # Task 10: Dashboard page (live preview tied to pageCtx)
    ├── camera.go            # Task 10: Camera page (Konfigurasi & Explore Camera)
    ├── printer.go           # Task 10: Printer page
    ├── logs.go              # Task 10: Logs page
    ├── settings.go          # Task 10: Settings page (Apply & Restart, Update, Relaunch)
    └── stub.go              # Task 10: //go:build !gui fallback
```

---

### Task 1: `internal/config` Runtime Config, Merge Precedence, and Path Resolution

**Files:**
- Create: `camera-agent/internal/config/config.go`
- Modify: `camera-agent/internal/config/store_test.go`

**Interfaces:**
- Consumes: existing `Persisted`, `Store`, `FileStore`, `DefaultPath` in `internal/config/store.go`.
- Produces:
  - `type Config struct` with fields matching root `Config`: `ServerURL`, `HomeDir`, `Gphoto2Path`, `AgentKey`, `EventID`, `WatchDir`, `SimPort`, `CameraMode`, `CameraIP`, `UseHTTPS`, `TLSCert`, `TLSKey`, `PollInterval`, `EnablePrint`, `PrintWSURL`, `PrintToken`, `PrinterName`, `PrintAgentName`, `PrintCA`, `PrintTLSInsecure`, `PrintDryRun`.
  - `func EnvOrDefault(key, fallback string) string`
  - `func Apply(cfg *Config, p Persisted)`
  - `func ToPersisted(cfg Config) Persisted`
  - `func Merge(defaults Config, persisted Persisted, flagValues Config, setFlags map[string]bool) Config`
  - `func ResolvePaths(cfg *Config) error`

- [ ] **Step 1: Write failing tests in `camera-agent/internal/config/store_test.go`**

Append tests covering:
- `TestApplyAndToPersistedRoundTrip`: verify all `Persisted` fields including `*bool` pointers (`UseHTTPS: false`, `EnablePrint: true`, `PrintDryRun: true`) round-trip through `Apply` and `ToPersisted`, and nil `*bool` fields leave existing `Config` booleans untouched.
- `TestMergePrecedence`: `defaults` (`UseHTTPS=true`, `SimPort="8088"`, `CameraMode="ftp"`, `WatchDir="./tether-inbox"`), `persisted` (`UseHTTPS=false`, `SimPort="9099"`, `CameraMode="hybrid"`, `EnablePrint=true`), `flagValues` (`SimPort="7777"`, `UseHTTPS=true`, `CameraMode="ptpip"`), `setFlags={"sim-port": true, "https": true}` → assert `SimPort=="7777"`, `UseHTTPS==true`, `CameraMode=="hybrid"` (persisted wins over unset flag), `EnablePrint==true`. Also assert flag name mapping covers `server`, `key`, `event`, `watch`, `sim-port`, `camera-mode`, `camera-ip`, `https`, `cert`, `key-file`, `print`, `print-dry-run`, `printer`.
- `TestResolvePathsDerivesCertAndKey`: given `cfg.WatchDir = filepath.Join(t.TempDir(), "tether-inbox")`, `cfg.TLSCert = "./cert.pem"`, `cfg.TLSKey = "./key.pem"` → assert `ResolvePaths` creates `WatchDir` and resolves `TLSCert`/`TLSKey` to `filepath.Join(filepath.Dir(cfg.WatchDir), "cert.pem")` and `"key.pem"`; leaving explicit custom cert/key paths untouched.

- [ ] **Step 2: Run tests to verify failure**

Run: `cd camera-agent && go test -race -v ./internal/config`
Expected: FAIL (`undefined: Config`, `Apply`, `ToPersisted`, `Merge`, `ResolvePaths`).

- [ ] **Step 3: Implement `camera-agent/internal/config/config.go`**

- Define `Config` with the exact field names and types listed in Interfaces.
- `EnvOrDefault(key, fallback string) string`: returns trimmed `os.Getenv(key)` if non-empty, else `fallback`.
- `Apply(cfg *Config, p Persisted)`: port field-for-field from `config_store.go:36–77`, normalizing `CameraMode` with `strings.ToLower(strings.TrimSpace(...))` when non-empty.
- `ToPersisted(cfg Config) Persisted`: port from `config_store.go:79–100`.
- `Merge(defaults Config, persisted Persisted, flagValues Config, setFlags map[string]bool) Config`: start with `out := defaults`, call `Apply(&out, persisted)`, then apply each field from `flagValues` whose CLI flag name is present in `setFlags` (matching `main.go`'s exact flag names). Trim `ServerURL` trailing `/`, lowercase `CameraMode`, trim whitespace on string fields.
- `ResolvePaths(cfg *Config) error`: create `cfg.WatchDir` with `os.MkdirAll(..., 0o755)`; on error fall back to `~/.photobooth-agent.env` (`WATCH_DIR=...`) or `~/Pictures/Photobooth-Inbox` (wrapping error with `fmt.Errorf("create watch dir %q: %w", ...)` if fallback also fails). If `cfg.TLSCert == "./cert.pem"` or `cfg.TLSKey == "./key.pem"`, derive them relative to `filepath.Dir(cfg.WatchDir)`.

- [ ] **Step 4: Run tests to verify pass**

Run: `cd camera-agent && go test -race -v ./internal/config`
Expected: PASS (all tests including `TestFileStoreRoundTrip`, `TestApplyAndToPersistedRoundTrip`, `TestMergePrecedence`, `TestResolvePathsDerivesCertAndKey`).

- [ ] **Step 5: Commit**

```bash
git add camera-agent/internal/config/config.go camera-agent/internal/config/store_test.go
git commit -m "refactor(config): add runtime Config, Merge precedence, and ResolvePaths"
```

---

### Task 2: `internal/events` `LogWriter` and `parseLogLine`

**Files:**
- Create: `camera-agent/internal/events/logwriter.go`
- Create: `camera-agent/internal/events/logwriter_test.go`

**Interfaces:**
- Consumes: `Bus`, `Level`, `LevelInfo`, `LevelWarn`, `LevelError`, `MaxLogEntries` in `internal/events/bus.go`.
- Produces: `type LogWriter struct { Bus *Bus }` implementing `io.Writer` (`Write(p []byte) (int, error)`).

- [ ] **Step 1: Write failing tests in `camera-agent/internal/events/logwriter_test.go`**

Test:
- `TestLogWriterParsesTagsAndLevels`: write `[ftp] received file.jpg\n[camera] error timeout\n[gphoto] retry 1\n[print-agent] warning dry-run\ndetected shot.jpg -> local instant trigger\nHD photo uploaded to cloud\nremoved from work dir` through `LogWriter{Bus: b}`, assert exact `Tag` (`ftp`, `cam`, `gphoto`, `print`, `shot`, `cloud`, `clean`) and `Level` (`LevelInfo`, `LevelError`, `LevelWarn`). Also assert unknown prefix longer than 8 chars truncates to 8 lowercase chars (`[somethinglong] hi` → tag `"somethin"`), and blank/whitespace-only writes append 0 entries and return `len(p), nil`.
- `TestLogWriterRespectsMaxLogEntries`: write `MaxLogEntries + 25` lines and assert `len(logs) == MaxLogEntries`, with first entry message equal to line 26 (oldest dropped).

- [ ] **Step 2: Run tests to verify failure**

Run: `cd camera-agent && go test -race -v ./internal/events`
Expected: FAIL (`undefined: LogWriter`).

- [ ] **Step 3: Implement `camera-agent/internal/events/logwriter.go`**

Port `LogWriter` and `parseLogLine` from root `events.go:130–200`, adapting `EventBus` → `*Bus` and `logLevel` → `Level` (`LevelInfo`, `LevelWarn`, `LevelError`). Guard `w.Bus == nil` safely by returning `len(p), nil`.

- [ ] **Step 4: Run tests to verify pass**

Run: `cd camera-agent && go test -race -v ./internal/events`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add camera-agent/internal/events/logwriter.go camera-agent/internal/events/logwriter_test.go
git commit -m "refactor(events): move LogWriter and parseLogLine into internal/events"
```

---

### Task 3: `internal/camera` (`gphoto`, `ModeState`, `Backend`, `PTPIPSim`, `camera_sim`)

**Files:**
- Create: `camera-agent/internal/camera/daemon_other.go`
- Create: `camera-agent/internal/camera/daemon_windows.go`
- Create: `camera-agent/internal/camera/gphoto.go`
- Create: `camera-agent/internal/camera/backend.go`
- Create: `camera-agent/internal/camera/ptpip_sim.go`
- Create: `camera-agent/internal/camera/camera_sim.go`
- Create: `camera-agent/internal/camera/gphoto_test.go`
- Create: `camera-agent/internal/camera/ptpip_sim_test.go`

**Interfaces:**
- Consumes: `*events.Bus`, `events.LevelInfo`, `events.LevelWarn`, `events.LevelError`, `events.KindSimClient`.
- Produces:
  - `type ModeState struct` with `NewModeState(initial string) *ModeState`, `Set(mode string)`, `Get(fallback string) string`.
  - `type GphotoResult struct { Action, Output string; Err error; Duration time.Duration; Cameras []string }`
  - `func ResolveGphoto2Path() (path string, source string)`
  - `func GphotoEnv(gphotoPath string) []string`
  - `func RunGphotoCommand(gphotoPath, action string, args ...string) GphotoResult`
  - `func ParseGphotoCameraList(raw string) []string`
  - `func FilterCameras(cameras []string, query string) []string`
  - `func TryGphotoDaemonCapture(mode, outFile string) bool`
  - `func ResolveGphotoDaemonPath() string`
  - `func EnsureGphotoDaemon(ip string) error`
  - `func SupportsWirelessLivePreview(abilitiesOutput string) bool`
  - `type TriggerRequest struct { ShotID, CameraIP, WatchDir string; OnError func(shotID, message string) }`
  - `type Backend interface { Name() string; Trigger(ctx context.Context, req TriggerRequest) (dispatched bool, err error) }`
  - `func NewBackend(mode, gphotoPath string, bus *events.Bus) Backend` (returns `ftp`, `ptpip`, or `hybrid` implementation)
  - `type SimProfile struct` (exact JSON tags from `ptpip_sim.go:15–24`) + `var SimProfiles = []SimProfile{...}` (read-only catalog)
  - `type PTPIPSim struct` with `NewPTPIPSim(addr string, bus *events.Bus, onCapture func()) *PTPIPSim`, `ActiveProfile() SimProfile`, `SetActiveProfile(id string) (SimProfile, bool)`, `Profiles() []SimProfile`, `Run(ctx context.Context) error`
  - `func DetectClientIP(r *http.Request) string`
  - `func HandleCameraSimPage(localIP string, bus *events.Bus, sim *PTPIPSim) http.HandlerFunc`

- [ ] **Step 1: Write failing tests**

In `camera-agent/internal/camera/gphoto_test.go`:
- `TestParseGphotoCameraList`: skips `"Supported cameras:"`, trims quotes and blanks.
- `TestFilterCameras`: multi-token case-insensitive matching; empty query returns all.
- `TestModeStateConcurrent`: concurrent `Set`/`Get` under `-race`; empty state falls back to arg.
- `TestBackendStrategies`:
  - `NewBackend("ftp", "", bus).Trigger(ctx, req)` returns `(false, nil)` and `Name() == "ftp"`.
  - `NewBackend("ptpip", "", bus).Trigger(ctx, TriggerRequest{ShotID: "s1", CameraIP: "", WatchDir: dir})` returns `(false, nil)` (no error when IP empty).
  - `NewBackend("ptpip", "", bus)` with non-empty `CameraIP` and no `gphoto2` in PATH calls `OnError("s1", "gphoto2 not found in agent bin/ or PATH")` and returns `(false, nil)`. (Override `PATH` via `t.Setenv("PATH", t.TempDir())` so test is deterministic.)
  - `NewBackend("hybrid", fakeScript, bus)` runs asynchronously under `ctx`, returns `(true, nil)` immediately, and calls `OnError` if script exits non-zero.

In `camera-agent/internal/camera/ptpip_sim_test.go`:
- `TestPTPIPSimProfileIsolation`: two `NewPTPIPSim` instances switch profiles independently with no shared global state; unknown ID returns `false` and keeps current profile.
- `TestPTPIPSimRunCtxCancelAndMalformedPacket`: start `Run(ctx)` on `127.0.0.1:0` (or ephemeral listener helper), send a packet with `pktLen = 4` (invalid `< 8`) and assert server closes connection without panic; cancel `ctx` and assert `Run` returns `nil` promptly (< 1s).

- [ ] **Step 2: Run tests to verify failure**

Run: `cd camera-agent && go test -race -v ./internal/camera`
Expected: FAIL (package does not exist).

- [ ] **Step 3: Implement `daemon_*.go`, `gphoto.go`, `backend.go`, `ptpip_sim.go`, `camera_sim.go`**

- Port `daemon_other.go` and `daemon_windows.go` unchanged except `package camera`.
- `gphoto.go`: port `gphoto_tools.go` + `ResolveGphoto2Path` from `main.go:75–107`. Replace `runtimeCameraMode` global with `ModeState` protected by `sync.RWMutex`.
- `backend.go`: define `TriggerRequest`, `Backend`, `NewBackend`, and `ftpBackend`/`gphotoBackend` (`ptpip`/`hybrid`). For `ptpip`/`hybrid`: if `req.CameraIP == ""` return `(false, nil)`; resolve `gphotoPath` (fallback `ResolveGphoto2Path()`); if empty log + call `req.OnError(req.ShotID, "gphoto2 not found in agent bin/ or PATH")` and return `(false, nil)`; otherwise launch goroutine with `ctx` (service ctx), call `TryGphotoDaemonCapture(mode, outFile)` first, else `exec.CommandContext(ctx, bin, args...)` (`--trigger-capture` for `hybrid`, `--capture-image-and-download --force-overwrite --filename=<outFile>` for `ptpip`). On error (unless `ctx.Err() != nil`), log and call `req.OnError(req.ShotID, strings.TrimSpace(err.Error()))`. Return `(true, nil)`.
- `ptpip_sim.go`: port `ptpip_sim.go` into `PTPIPSim` struct with `mu sync.RWMutex`, `active SimProfile`, `addr`, `bus`, `onCapture`. `Run(ctx)` binds TCP `addr` (if bind fails, logs skipped and returns `nil` matching original behavior), spawns `<-ctx.Done()` to close `ln`, exits loop cleanly on `errors.Is(err, net.ErrClosed)` or `ctx.Err() != nil`. In `handleConn`, return immediately when `writePTPIPPacket` returns an error (no swallowed `_ =`). Keep exact packet framing and `copy(ack[4:20], ...)` logic.
- `camera_sim.go`: port `camera_sim.go` unchanged HTML (`cameraSimHTML`), export `DetectClientIP` and `HandleCameraSimPage(localIP, bus, sim)` using `sim.ActiveProfile().Model` when `sim != nil`.

- [ ] **Step 4: Run tests to verify pass**

Run: `cd camera-agent && go test -race -v ./internal/camera`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add camera-agent/internal/camera/
git commit -m "refactor(camera): extract gphoto, ModeState, Backend strategies, PTPIPSim, and camera_sim"
```

---

### Task 4: `internal/camera/watcher.go`

**Files:**
- Create: `camera-agent/internal/camera/watcher.go`
- Create: `camera-agent/internal/camera/watcher_test.go`

**Interfaces:**
- Consumes: `config.Config`, `*events.Bus`, `events.KindShot`, `events.KindUploadOK`, `events.KindUploadFail`.
- Produces:
  - `func IsImageFile(name string) bool`
  - `func MimeForExt(name string) string`
  - `func PostJSON(ctx context.Context, client *http.Client, url, agentKey string, body any) error`
  - `type TriggerPayload struct { ShotID, EventID string }` (json `shotId`, `eventId`)
  - `type UploadPayload struct { ShotID, EventID, Filename, ImageData string }` (json `shotId`, `eventId`, `filename`, `imageData`)
  - `type EventBroadcaster func(eventName string, payload any)`
  - `type Watcher struct` with:
    - `NewWatcher(cfg config.Config, localIP string, bus *events.Bus, client *http.Client, broadcast EventBroadcaster) *Watcher`
    - `MarkSeen(name string)`
    - `SetWatchDir(dir string)`
    - `WatchDir() string`
    - `Run(ctx context.Context) error`

- [ ] **Step 1: Write failing tests in `camera-agent/internal/camera/watcher_test.go`**

Test:
- `TestWatcherSeedsExistingFiles`: pre-create `old.jpg` before `Run(ctx)`; wait 2 poll intervals; assert 0 `shutter-triggered` / `photo-ready` events.
- `TestWatcherMarkSeenPreventsDuplicate`: call `w.MarkSeen("sim_1.jpg")`, write `sim_1.jpg`, wait 2 poll intervals, assert 0 events emitted; write `new_2.jpg`, assert exactly 1 `shutter-triggered` and 1 `photo-ready`.
- `TestWatcherCancelDuringStableWait`: create a file that is written once (so `waitUntilStable` checks size over multiple 150ms ticks), cancel `ctx` immediately after detection, assert `Run(ctx)` returns `nil` promptly (< 1s) with no goroutine race under `-race`.
- `TestWatcherHotSwitchMissingDirRecovers`: start `Run(ctx)` with valid `dir1`; call `SetWatchDir(filepath.Join(tmp, "missing"))` concurrently while polling; verify no panic/race; create the missing dir and write `after.jpg`; assert `photo-ready` fires for `after.jpg`.
- `TestWatcherCloudUploadAndCleanup`: with `httptest.NewServer` capturing `/api/camera/trigger` and `/api/camera/upload`, verify both receive `x-agent-key` header, `upload_ok` stat increments, and the source file is removed after successful upload.

- [ ] **Step 2: Run tests to verify failure**

Run: `cd camera-agent && go test -race -v ./internal/camera -run TestWatcher`
Expected: FAIL (`undefined: NewWatcher`).

- [ ] **Step 3: Implement `camera-agent/internal/camera/watcher.go`**

- Port `isImageFile`, `mimeForExt`, `waitUntilStable` (accepting `ctx context.Context`, using `select { case <-ctx.Done(): return nil, ctx.Err(); case <-time.After(150*time.Millisecond): }`), and `postJSON` (using `http.NewRequestWithContext`) from `main.go:467–533`.
- Own a single `seen map[string]bool` protected by `mu sync.Mutex` and `watchDir string` protected by `dirMu sync.RWMutex`.
- Default `PollInterval` to `250ms` if `<= 0`, default `client` to `&http.Client{Timeout: 30 * time.Second}` if `nil`.
- Use `select { case <-ctx.Done(): ...; case <-ticker.C: }` (or cancellable sleep) and track spawned per-file goroutines in a `sync.WaitGroup` waited on before `Run` returns.
- Preserve existing `localPhotoURL := fmt.Sprintf("http://%s:%s/photos/%s", w.localIP, w.cfg.SimPort, fileName)` format and log cloud trigger `PostJSON` errors with `w.bus.Log("cam", events.LevelWarn, ...)` instead of `_ =`.
- Emit `shutter-triggered`, `photo-ready`, `KindShot`, `KindUploadOK`, `KindUploadFail`, and remove source file after successful cloud upload exactly as `main.go:1596–1641`.

- [ ] **Step 4: Run tests to verify pass**

Run: `cd camera-agent && go test -race -v ./internal/camera`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add camera-agent/internal/camera/watcher.go camera-agent/internal/camera/watcher_test.go
git commit -m "refactor(camera): extract Watcher with single seen map, SetWatchDir, and ctx shutdown"
```

---

### Task 5: `internal/ftp/server.go`

**Files:**
- Create: `camera-agent/internal/ftp/server.go`
- Create: `camera-agent/internal/ftp/server_test.go`

**Interfaces:**
- Consumes: `*events.Bus`, `events.LevelInfo`, `events.LevelError`.
- Produces:
  - `type Server struct` with:
    - `NewServer(addr, watchDir, localIP string, bus *events.Bus) *Server`
    - `SetWatchDir(dir string)`
    - `Addr() string` (returns bound listener address after start, useful for `:0` tests)
    - `Run(ctx context.Context) error`

- [ ] **Step 1: Write failing tests in `camera-agent/internal/ftp/server_test.go`**

Test:
- `TestFTPServerAuthStorAndTraversal`: start `NewServer("127.0.0.1:0", watchDir, "127.0.0.1", bus)` in goroutine; connect via TCP; assert `220`; send `USER photobooth` → `331`, `PASS 1234` → `230`; send `STOR before_pasv.jpg` → `425`; send `PASV`, parse port, open data conn, send `STOR ../../escape.jpg`, write bytes `"jpegdata"`, close data conn → assert `226`, file exists at `filepath.Join(watchDir, "escape.jpg")` with exact bytes `"jpegdata"`, and nothing was created outside `watchDir`; send `QUIT` → `221`.
- `TestFTPServerCtxCancel`: start server, wait until `Addr() != ""`, cancel `ctx`, assert `Run(ctx)` returns `nil` promptly (< 1s) without busy-spinning.

- [ ] **Step 2: Run tests to verify failure**

Run: `cd camera-agent && go test -race -v ./internal/ftp`
Expected: FAIL (package does not exist).

- [ ] **Step 3: Implement `camera-agent/internal/ftp/server.go`**

Port `startMinimalFTPServer` and `handleFTPConn` from `main.go:739–839`.
- `Run(ctx)` binds TCP `s.addr`, records `ln.Addr().String()`, starts a goroutine waiting on `<-ctx.Done()` to call `ln.Close()`, and exits the accept loop cleanly when `errors.Is(err, net.ErrClosed)` or `ctx.Err() != nil` (never busy-spin).
- Guard `watchDir` with `sync.RWMutex` (`SetWatchDir` / `getWatchDir`).
- Keep `filepath.Base(arg)` sanitization and fallback `cam_<ms>.jpg` name, plus exact FTP replies (`220`, `331`, `230`, `215`, `211`, `200`, `257`, `227`, `150`, `226`, `221`, `425`, `550`, `202`).
- Track connection goroutines in `sync.WaitGroup` and close active connections on shutdown (or wait cleanly with `wg.Wait()`). Log listen/receive events to `bus` (falling back quietly if `bus == nil`).

- [ ] **Step 4: Run tests to verify pass**

Run: `cd camera-agent && go test -race -v ./internal/ftp`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add camera-agent/internal/ftp/
git commit -m "refactor(ftp): extract FTP Server with ctx cancellation and SetWatchDir"
```

---

### Task 6: `internal/liveview/service.go`

**Files:**
- Create: `camera-agent/internal/liveview/service.go`
- Create: `camera-agent/internal/liveview/service_test.go`

**Interfaces:**
- Consumes: `*events.Bus`, `events.LevelInfo`, `github.com/gorilla/websocket`.
- Produces:
  - `type SourceInfo struct { Mode, CameraIP, Gphoto2Path, ProfileModel string; PreviewFPS int; GphotoEnv []string }`
  - `type Option func(*Service)`
  - `func WithSourceProvider(fn func() SourceInfo) Option`
  - `type Service struct` with:
    - `NewService(bus *events.Bus, opts ...Option) *Service`
    - `PushFrame(data []byte)`
    - `LatestFrame(maxAge time.Duration) (frame []byte, seq uint64, fresh bool)`
    - `HandleWS(w http.ResponseWriter, r *http.Request)`
    - `HandlePush(w http.ResponseWriter, r *http.Request)`
    - `HandleLiveView(w http.ResponseWriter, r *http.Request)`

- [ ] **Step 1: Write failing tests in `camera-agent/internal/liveview/service_test.go`**

Test:
- `TestServicePushAndLatestFrameConcurrent`: spawn concurrent goroutines calling `PushFrame` and `LatestFrame(5*time.Second)` under `-race`; verify seq increments monotonically and `fresh == true`.
- `TestServiceHandlePushValidation`: `OPTIONS` returns `204`, `GET` returns `405`, empty `POST` returns `400`, payload `> 5<<20` bytes returns `400` or fails cleanly without storing empty frame, valid `POST` returns `204` and updates `LatestFrame`.
- `TestLiveViewStaleFrameAndCancel`:
  - Push a frame, manually backdate `s.frameAt = time.Now().Add(-6 * time.Second)`, assert `LatestFrame(5*time.Second)` returns `fresh == false`.
  - Push a fresh JPEG frame, start `httptest.NewServer` serving `s.HandleLiveView`, request `GET /liveview?source=sim` with a cancellable `ctx`, read one multipart `frame` part via `multipart.NewReader(resp.Body, "frame")` asserting exact bytes match, then cancel `ctx` and assert handler exits cleanly.

- [ ] **Step 2: Run tests to verify failure**

Run: `cd camera-agent && go test -race -v ./internal/liveview`
Expected: FAIL (package does not exist).

- [ ] **Step 3: Implement `camera-agent/internal/liveview/service.go`**

Port `liveview.go` replacing `simFrameMu`, `simFrame`, `simFrameAt`, `simFrameSeq` globals with struct fields on `Service`.
- In `HandlePush`, reject `len(data) == 0` OR body larger than `5<<20` (read `5<<20 + 1` via `io.LimitReader`) with `400 Bad Request`.
- In `HandleLiveView`, call `s.sourceProvider()` (if non-nil) to get `Mode`, `CameraIP`, `Gphoto2Path`, `ProfileModel`, `PreviewFPS`, `GphotoEnv` — zero import of `internal/camera`.
- Preserve `source == "sim" || mode == "ftp" || ip == "" || ip == "127.0.0.1" || ip == "localhost"` branch and `exec.CommandContext(r.Context(), gphotoPath, "--port=ptpip:"+ip, "--capture-movie", "--stdout")` branch with SOI/EOI (`FF D8`..`FF D9`) framing.
- Default `PreviewFPS` to `30` when `<= 0`.

- [ ] **Step 4: Run tests to verify pass**

Run: `cd camera-agent && go test -race -v ./internal/liveview`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add camera-agent/internal/liveview/
git commit -m "refactor(liveview): extract Service with owned frame state and SourceInfo callback"
```

---

### Task 7: `internal/printer` (Strategy Backends, `SimStore`, WebSocket `Agent`)

**Files:**
- Copy: `camera-agent/print-windows.ps1` → `camera-agent/internal/printer/print-windows.ps1` (keep root copy until Task 11)
- Create: `camera-agent/internal/printer/printer.go`
- Create: `camera-agent/internal/printer/cups.go`
- Create: `camera-agent/internal/printer/windows.go`
- Create: `camera-agent/internal/printer/dryrun.go`
- Create: `camera-agent/internal/printer/sim_store.go`
- Create: `camera-agent/internal/printer/agent.go`
- Create: `camera-agent/internal/printer/printer_test.go`

**Interfaces:**
- Consumes: `config.Config`, `*events.Bus`, `events.LevelInfo`, `events.LevelWarn`, `events.LevelError`, `github.com/gorilla/websocket`.
- Produces:
  - `type Job struct { ID, FilePath, PrinterName, PaperSize string; Copies int; Orientation string }`
  - `type Printer interface { List(ctx context.Context) ([]string, error); Print(ctx context.Context, job Job) error }`
  - `func NewOSPrinter(defaultPrinter string, bus *events.Bus) Printer` (returns `cups` on linux/darwin, `windows` on windows, `dryrun` otherwise)
  - `func NewPrinter(dryRun bool, defaultPrinter string, bus *events.Bus) Printer` (returns `dryrun` when `dryRun`, else `NewOSPrinter`)
  - `func ListPrintersWithFallback(ctx context.Context, p Printer, defaultPrinter string) []string`
  - `type SimJob struct` (exact JSON tags from `print_sim.go:17–27`)
  - `type SimStore struct` with `NewSimStore(dir string) *SimStore`, `Save(jobID, printer, paperSize string, copies int, orientation string, data []byte, ext string) (SimJob, error)`, `Jobs() []SimJob`, `HandleJobs(w, r)`, `HandleFile(w, r)`, `HandlePage(w, r)`
  - `func DerivePrintWSURL(serverURL string) string`
  - `func DecodeImageDataURL(imageDataURL string) ([]byte, string, error)`
  - `func BuildPrintTLSConfig(caPath string, insecure bool) (*tls.Config, error)`
  - `type Agent struct` with `NewAgent(cfg config.Config, p Printer, sim *SimStore, bus *events.Bus) *Agent`, `Run(ctx context.Context) error`

- [ ] **Step 1: Write failing tests in `camera-agent/internal/printer/printer_test.go`**

Test:
- `TestNewPrinterStrategySelection`: `dryRun=true` returns dry-run backend whose `Print` returns `nil`; `dryRun=false` returns OS backend matching `runtime.GOOS` (non-nil).
- `TestDerivePrintWSURL`: verifies `https://example.com` → `wss://example.com/ws/print-agent`, `http://localhost:3000/` → `ws://localhost:3000/ws/print-agent`, `""` → `""`.
- `TestDecodeImageDataURL`: valid `data:image/jpeg;base64,...` returns decoded bytes + `"jpg"`; `data:image/png;base64,...` returns `"png"`; invalid base64 or empty string returns error.
- `TestSimStoreCapAndLookup`: save 55 jobs into `t.TempDir()`, assert `len(store.Jobs()) == 50` and newest job is first; `HandleJobs` returns JSON `{"jobs": [...]}`.
- `TestSimStoreHandleFileRejectsTraversal`: request `/print-sim/files/../../etc/passwd` against `store.HandleFile`, assert status `404`; request valid saved filename, assert `200` with exact bytes.
- `TestAgentStopsDuringBackoff`: start `Agent.Run(ctx)` pointing at a closed local port (`ws://127.0.0.1:1/ws`), wait briefly for dial failure, cancel `ctx`, assert `Run(ctx)` returns `nil` promptly (< 1s) instead of sleeping full backoff.

- [ ] **Step 2: Run tests to verify failure**

Run: `cd camera-agent && go test -race -v ./internal/printer`
Expected: FAIL (package does not exist).

- [ ] **Step 3: Copy `print-windows.ps1` and implement `printer.go`, `cups.go`, `windows.go`, `dryrun.go`, `sim_store.go`, `agent.go`**

- Copy `camera-agent/print-windows.ps1` to `camera-agent/internal/printer/print-windows.ps1`.
- `cups.go`: port `lpstat -a` and `lp` logic from `print_agent.go:67–85, 179–199` using `exec.CommandContext(ctx, ...)`.
- `windows.go`: port PowerShell `Get-Printer` and `//go:embed print-windows.ps1` execution from `print_agent.go:25–27, 89–104, 207–241` using `exec.CommandContext(ctx, ...)`.
- `dryrun.go`: logs `[print-agent][DRY-RUN]` via `bus` and returns `nil` from `Print`; `List` returns `[]string{defaultPrinter}` (or `["EPSON L3250 Series"]` if empty).
- `sim_store.go`: port `print_sim.go` `simPrintJobs` into `SimStore` struct (cap 50, `dir` passed in constructor, `printSimHTML` verbatim). `HandleFile` strips with `filepath.Base`, verifies file exists inside `s.dir`, returns `404` otherwise.
- `agent.go`: port `DerivePrintWSURL`, `DecodeImageDataURL`, `BuildPrintTLSConfig`, and `runPrintAgent` into `Agent.Run(ctx)`. Keep `writeMu` around WS writes, log `sendJSON` failures (`bus.Log("print", events.LevelWarn, ...)`), spawn a `<-ctx.Done()` goroutine per connection to call `conn.Close()`, and use `select { case <-ctx.Done(): return nil; case <-time.After(reconnectDelay): }` for backoff. Record to `sim.Save(...)` when `sim != nil && (cfg.PrintDryRun || runtime.GOOS != "windows")`. Clamp `copies` to `[1, 10]` (default 1), default `paperSize` to `"4R"`, default `orientation` to `"portrait"`.

- [ ] **Step 4: Run tests to verify pass**

Run: `cd camera-agent && go test -race -v ./internal/printer`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add camera-agent/internal/printer/
git commit -m "refactor(printer): extract Printer strategies, SimStore, and cancellable WS Agent"
```

---

### Task 8: `internal/updater`

**Files:**
- Create: `camera-agent/internal/updater/updater.go`
- Create: `camera-agent/internal/updater/reexec_unix.go`
- Create: `camera-agent/internal/updater/reexec_windows.go`
- Create: `camera-agent/internal/updater/updater_test.go`

**Interfaces:**
- Produces:
  - `const ReleaseTag = "photobooth-agent-v1.0.0"`
  - `func ExpectedAssetName() string`
  - `func ExpectedDaemonAssetName() (assetName string, localName string)`
  - `func CleanupOldBinary()`
  - `func RunSelfUpdate() error`
  - `func ReexecSelf() error`

- [ ] **Step 1: Write failing test in `camera-agent/internal/updater/updater_test.go`**

Test `TestExpectedAssetNames`: verify `ExpectedAssetName()` starts with `"photobooth-agent-"` and matches `runtime.GOOS`/`runtime.GOARCH` naming contract (`.exe` suffix on windows, `"macos"` on darwin, `runtime.GOOS` on linux), and `ExpectedDaemonAssetName()` returns empty strings on linux and matching names on darwin/windows.

- [ ] **Step 2: Run test to verify failure**

Run: `cd camera-agent && go test -race -v ./internal/updater`
Expected: FAIL (package does not exist).

- [ ] **Step 3: Implement `updater.go`, `reexec_unix.go`, `reexec_windows.go`**

Port `updater.go`, `reexec_unix.go`, and `reexec_windows.go` into `package updater`.
- Export `ReleaseTag`, `ExpectedAssetName`, `ExpectedDaemonAssetName`, `CleanupOldBinary`, `RunSelfUpdate`, `ReexecSelf`.
- Fix swallowed error code smells: log warning via `log.Printf` (or `fmt.Fprintf(os.Stderr, ...)`) if Windows rollback `os.Rename(oldPath, exePath)` or daemon `os.Chmod` / `os.Rename` fails instead of `_ =`.

- [ ] **Step 4: Run test to verify pass**

Run: `cd camera-agent && go test -race -v ./internal/updater`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add camera-agent/internal/updater/
git commit -m "refactor(updater): move self-updater and reexec helpers into internal/updater"
```

---

### Task 9: `internal/server`

**Files:**
- Create: `camera-agent/internal/server/sse.go`
- Create: `camera-agent/internal/server/tls.go`
- Create: `camera-agent/internal/server/net.go`
- Create: `camera-agent/internal/server/simulator_html.go`
- Create: `camera-agent/internal/server/handlers_photos.go`
- Create: `camera-agent/internal/server/handlers_trigger.go`
- Create: `camera-agent/internal/server/handlers_print.go`
- Create: `camera-agent/internal/server/server.go`
- Create: `camera-agent/internal/server/server_test.go`

**Interfaces:**
- Consumes: `config.Config`, `*events.Bus`, `camera.Backend`, `camera.ModeState`, `camera.PTPIPSim`, `camera.Watcher`, `camera.DetectClientIP`, `camera.IsImageFile`, `camera.PostJSON`, `camera.TriggerPayload`, `camera.UploadPayload`, `liveview.Service`, `printer.Printer`, `printer.SimStore`, `printer.DecodeImageDataURL`, `printer.ListPrintersWithFallback`.
- Produces:
  - `type SSEHub struct` with `NewSSEHub() *SSEHub`, `Add() chan string`, `Remove(ch chan string)`, `Broadcast(eventName string, payload any)`
  - `func EnsureSelfSignedCert(certPath, keyPath, localIP string) error`
  - `func GetLocalIP() string`
  - `func IsPrivateLANIPv4(ip net.IP) bool`
  - `type Option func(*Server)`
  - `func WithEventBus(*events.Bus) Option`
  - `func WithSSE(*SSEHub) Option`
  - `func WithCamera(camera.Backend) Option`
  - `func WithModeState(*camera.ModeState) Option`
  - `func WithPTPIPSim(*camera.PTPIPSim) Option`
  - `func WithWatcher(*camera.Watcher) Option`
  - `func WithLiveView(*liveview.Service) Option`
  - `func WithPrinter(printer.Printer) Option`
  - `func WithOSPrinter(printer.Printer) Option`
  - `func WithSimStore(*printer.SimStore) Option`
  - `func WithHTTPClient(*http.Client) Option`
  - `func WithLocalIP(string) Option`
  - `func WithServiceContext(context.Context) Option`
  - `type Server struct` with `New(cfg config.Config, opts ...Option) *Server`, `Handler() http.Handler`, `Run(ctx context.Context) error`

- [ ] **Step 1: Write failing tests in `camera-agent/internal/server/server_test.go`**

Test:
- `TestSSEHubNonBlockingBroadcast`: register two clients; fill client 1's channel buffer (16 messages) without reading; broadcast 17th event `"photo-ready"`; assert broadcast returns immediately and client 2 receives `"photo-ready"`; call `Remove` cleanly.
- `TestTriggerCameraDebounceAndFakeBackend`: wire `WithCamera(fakeBackend)` and `WithSSE(hub)`; fire `POST /trigger-camera` twice immediately; assert first returns `200` `{"ok": true, "dispatched": true}` calling `fakeBackend.Trigger` with the service `ctx` (not request `ctx`), and second returns `200` `{"ok": false, "debounced": true}`.
- `TestSimUploadCallsMarkSeenAndBroadcasts`: wire `WithWatcher(w)` and `WithSSE(hub)` pointing at `t.TempDir()`; `POST /sim/upload` with valid base64 data URL; assert `200` `{"ok": true, ...}`, file saved in `watchDir`, SSE receives `photo-ready`, and subsequent `watcher` poll does NOT emit a duplicate `photo-ready` (verify via `bus.Snapshot()` stats `Shots == 0`).
- `TestSimProfileMalformedAndUnknown`: `POST /api/sim/profile` with `"{bad"` returns `400`; `POST` with `{"id":"unknown"}` returns `400`; `POST` with `{"id":"sony-a7iii"}` returns `200` and subsequent `GET` returns `active.id == "sony-a7iii"`.
- `TestPrintRoutesJSONShapes`: with fake `printer.Printer` and `osPrinter`, assert `GET /printers` returns `{"printers": [...]}` (no `defaultPrinter`), `GET /api/printers` returns `{"printers": [...], "defaultPrinter": ...}`, `POST /print` calls `osPrinter` and returns `{"success": true, "output": ...}` without adding to `SimStore`, and `POST /api/print` returns `{"success": true, "jobId": ..., "status": "COMPLETED", ...}`.

- [ ] **Step 2: Run tests to verify failure**

Run: `cd camera-agent && go test -race -v ./internal/server`
Expected: FAIL (package does not exist).

- [ ] **Step 3: Implement `sse.go`, `tls.go`, `net.go`, `simulator_html.go`, `handlers_*.go`, `server.go`**

- `sse.go`: port `sseHub` from `main.go:385–425`, non-blocking `select { case ch <- msg: default: }`, log broadcast count except `"ping"`.
- `tls.go`: port `ensureSelfSignedCert` from `main.go:674–737` with wrapped errors.
- `net.go`: port `isPrivateLANIPv4` and `getLocalIP` from `main.go:427–465`.
- `simulator_html.go`: move `simulatorHTML` verbatim from `main.go:535–672`.
- `handlers_photos.go`: port `/photos/latest` and `/photos/` (reading current watch dir via `s.watcher.WatchDir()` if `s.watcher != nil`, else `s.cfg.WatchDir`).
- `handlers_trigger.go`: move `lastSimShotID`, `lastRemoteTriggerAt`, `lastTriggerAt` (and their mutexes) from closures into fields on `Server`. Handle `/sim/countdown`, `/trigger-camera`, `/sim/trigger`, `/sim/upload`. In `/trigger-camera`, pass `s.serviceCtx` (never `r.Context()`) to `backend.Trigger`. If `s.camera == nil`, resolve via `camera.NewBackend(mode, s.cfg.Gphoto2Path, s.bus)`. Log non-`io.EOF` JSON decode errors and cloud `camera.PostJSON` failures instead of `_ =`. Call `s.watcher.MarkSeen(safeName)` before writing in `/sim/upload`.
- `handlers_print.go`: port `/printers`, `/print` (using `s.osPrinter`, returning exact legacy JSON shapes, never recording to `SimStore`), `/api/printers` (using `printer.ListPrintersWithFallback`), and `/api/print` (using `printer.DecodeImageDataURL`, saving to `s.simStore` when `s.simStore != nil && (s.cfg.PrintDryRun || runtime.GOOS != "windows")` and logging any save error via `s.bus` instead of `_, _ =`, calling `s.printer.Print`).
- `server.go`: register all routes (including `/api/sim/profile` handling `io.EOF` vs malformed JSON with `400`, `/events`, `/camera-sim`, `/liveview`, `/sim/liveview`, `/ws/sim-liveview`, `/print-sim`, `/api/print-sim/jobs`, `/print-sim/files/`). `Run(ctx)` stores `s.serviceCtx = ctx`, runs `ListenAndServe` or `ListenAndServeTLS` (after `EnsureSelfSignedCert`), waits on `<-ctx.Done()`, and calls `httpSrv.Shutdown` with a 5s timeout context.

- [ ] **Step 4: Run tests to verify pass**

Run: `cd camera-agent && go test -race -v ./internal/server`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add camera-agent/internal/server/
git commit -m "refactor(server): extract HTTP/HTTPS Server, SSEHub, TLS, and route handlers"
```

---

### Task 10: `internal/ui/fyne` (Theme, Widgets, App Shell, 5 Pages, `!gui` Stub)

**Files:**
- Copy: `camera-agent/icon.png` → `camera-agent/internal/ui/fyne/icon.png` (keep root copy until Task 11)
- Create: `camera-agent/internal/ui/fyne/theme.go`
- Create: `camera-agent/internal/ui/fyne/widgets.go`
- Create: `camera-agent/internal/ui/fyne/app.go`
- Create: `camera-agent/internal/ui/fyne/dashboard.go`
- Create: `camera-agent/internal/ui/fyne/camera.go`
- Create: `camera-agent/internal/ui/fyne/printer.go`
- Create: `camera-agent/internal/ui/fyne/logs.go`
- Create: `camera-agent/internal/ui/fyne/settings.go`
- Create: `camera-agent/internal/ui/fyne/stub.go`

**Interfaces:**
- Consumes: `config.Config`, `config.Store`, `config.ToPersisted`, `*events.Bus`, `events.Event`, `events.LogEntry`, `events.LevelInfo`, `events.LevelWarn`, `events.LevelError`, `camera.SimProfile`, `camera.SimProfiles`, `camera.ResolveGphoto2Path`, `camera.RunGphotoCommand`, `camera.FilterCameras`, `server.EnsureSelfSignedCert`, `updater.ReleaseTag`, `updater.RunSelfUpdate`.
- Produces (identical signatures in both `gui` and `!gui` builds):
  - `const DefaultEnabled bool` (`true` on `gui`, `false` on `!gui`)
  - `type Page int` (`PageDashboard`, `PageCamera`, `PagePrinter`, `PageLogs`, `PageSettings`)
  - `type Callbacks struct { OnApplyRestart func(config.Config); OnRelaunch func() error; OnSimTest func(); OnWatchDirChange func(string); OnCameraModeChange func(string); GetSimProfile func() camera.SimProfile; OnSetSimProfile func(id string) (camera.SimProfile, bool); OnHomeDirSaved func(config.Config) }`
  - `func Run(cfg *config.Config, store config.Store, localIP string, bus *events.Bus, cb Callbacks, initialPage Page) error`

- [ ] **Step 1: Copy `icon.png` and create `theme.go`, `widgets.go`, `stub.go`**

- Copy `camera-agent/icon.png` to `camera-agent/internal/ui/fyne/icon.png`.
- `theme.go`: port `gui_theme.go` (`//go:build gui`, `package fyneui`).
- `widgets.go`: (`//go:build gui`) extract `newSelectableText`, `setSelectableText` (without dead `_ = prev`), `formatLogEntry`, `makeLogRow`, `makeMuted`, `makeHeading`, `makeHairline`, `makeLedgerRow`.
- `stub.go`: (`//go:build !gui`) define `DefaultEnabled = false`, `Page`, `Callbacks`, and `Run(...)` returning `errors.New("GUI support not compiled in; rebuild with: go build -tags gui ./cmd/photobooth-agent")`.

- [ ] **Step 2: Create `app.go` and the 5 page files (`dashboard.go`, `camera.go`, `printer.go`, `logs.go`, `settings.go`)**

- `app.go` (`//go:build gui`):
  - `//go:embed icon.png` `appIconBytes`.
  - Hold shared UI state in an `appUI` struct (`cfg *config.Config`, `store config.Store`, `localIP string`, `bus *events.Bus`, `cb Callbacks`, `win fyne.Window`, `activityBox`, `logsBox`, `logsPlainText`, `statsSummary`, `pageCancel context.CancelFunc`).
  - **Do not** call `store.Load()` in `app.go` (config is loaded once in `cmd/photobooth-agent/main.go`).
  - `saveCfg()` calls `u.store.Save(config.ToPersisted(*u.cfg))` and logs warning on error (never `os.ReadFile`/`os.WriteFile`).
  - `setPage(p Page)` cancels previous `pageCancel` (stops Dashboard live preview immediately on navigation!), creates a new `pageCtx, cancel := context.WithCancel(context.Background())`, builds the requested page, updates nav button `Importance`, and removes dead `_ = activePage`.
  - `w.SetOnClosed` cancels `pageCancel`.
  - First-run **Home Dir** modal (when `strings.TrimSpace(cfg.HomeDir) == ""`): saves config, calls `cb.OnHomeDirSaved(*u.cfg)` (triggers in-process restart so services switch off fallback directory), hides modal, refreshes page.
  - All `bus.SetSender` updates use `fyne.Do(u.refreshData)`.
- `dashboard.go`: preserve exact layout, copy, live preview toggle, endpoints text, services ledger, and activity box. Bind live preview HTTP reader goroutine to `context.WithCancel(pageCtx)` so leaving Dashboard or closing the window stops MJPEG/JPEG decoding immediately.
- `camera.go`: preserve `Konfigurasi` & `Explore Camera` tabs, mode radio (`ftp`, `ptpip`, `hybrid`), simulator profile selector (reading `camera.SimProfiles`, `cb.GetSimProfile()`, `cb.OnSetSimProfile(id)`), `Uji Koneksi`, `Auto Detect`, `Test capture`, `Load List`, filter. Call `cb.OnCameraModeChange(val)` and `cb.OnWatchDirChange(path)` when changed.
- `printer.go`: preserve exact checkboxes, default printer entry, status label, and Direct LAN / Print Sim URLs.
- `logs.go`: preserve exact Copy/Clear header and scrollable colored log list.
- `settings.go`: preserve exact fields, Browse dialogs, `Regenerate Cert` (via `server.EnsureSelfSignedCert`), `Apply & Restart` (syncs entries, saves config, and calls `cb.OnApplyRestart(*u.cfg)` for in-process restart — no `exec.Command`!), and `Check & Install Update` (via `updater.RunSelfUpdate()`). Add a **Relaunch** button (disabled/hidden until update succeeds) that calls `cb.OnRelaunch()`; if it returns an error, log it and show status, otherwise call `u.app.Quit()` (handles Windows where `ReexecSelf` spawns a child and returns `nil`; on Unix `syscall.Exec` replaces the process directly).

- [ ] **Step 3: Verify both `gui` and `!gui` builds compile**

Run: `cd camera-agent && go build -tags gui ./internal/ui/fyne && go build ./internal/ui/fyne && go vet -tags gui ./internal/ui/fyne`
Expected: Exit 0 with no errors or warnings.

- [ ] **Step 4: Commit**

```bash
git add camera-agent/internal/ui/fyne/
git commit -m "refactor(ui): split Fyne GUI into internal/ui/fyne with pageCtx lifecycle"
```

---

### Task 11: `cmd/photobooth-agent`, Cutover, Remove Legacy Root Files, Tidy & Full Gate

**Files:**
- Create: `camera-agent/cmd/photobooth-agent/console_other.go`
- Create: `camera-agent/cmd/photobooth-agent/console_windows.go`
- Create: `camera-agent/cmd/photobooth-agent/runtime.go`
- Create: `camera-agent/cmd/photobooth-agent/main.go`
- Delete: `camera-agent/tui.go`, `camera-agent/events.go`, `camera-agent/config_store.go`, `camera-agent/gui.go`, `camera-agent/gui_stub.go`, `camera-agent/gui_theme.go`, `camera-agent/main.go`, `camera-agent/camera_sim.go`, `camera-agent/ptpip_sim.go`, `camera-agent/gphoto_tools.go`, `camera-agent/liveview.go`, `camera-agent/print_agent.go`, `camera-agent/print_sim.go`, `camera-agent/updater.go`, `camera-agent/console_other.go`, `camera-agent/console_windows.go`, `camera-agent/daemon_other.go`, `camera-agent/daemon_windows.go`, `camera-agent/reexec_unix.go`, `camera-agent/reexec_windows.go`, `camera-agent/icon.png`, `camera-agent/print-windows.ps1`
- Modify: `camera-agent/build.sh`
- Modify: `.github/workflows/build-agent.yml`
- Modify: `camera-agent/installer/build-macos-dmg.sh` (lines 46 & 51)
- Modify: `camera-agent/README.md`
- Modify: `camera-agent/go.mod`, `camera-agent/go.sum` (via `go mod tidy`)

**Interfaces:**
- Consumes: `internal/config`, `internal/events`, `internal/camera`, `internal/ftp`, `internal/liveview`, `internal/printer`, `internal/server`, `internal/updater`, `internal/ui/fyne`.

- [ ] **Step 1: Create `console_other.go`, `console_windows.go`, `runtime.go`, and `main.go` in `camera-agent/cmd/photobooth-agent/`**

- `console_other.go` / `console_windows.go`: port from root, `package main`.
- `runtime.go`:
  - `type agentRuntime struct` holding `mu sync.Mutex`, `parentCtx context.Context`, `cancel context.CancelFunc`, `wg sync.WaitGroup`, `bus *events.Bus`, `localIP string`, `hub *server.SSEHub`, `ptpipSim *camera.PTPIPSim`, `modeState *camera.ModeState`, `watcher *camera.Watcher`, `ftpSrv *ftp.Server`, `httpClient *http.Client`.
  - `Start(cfg config.Config)`: creates `runCtx, cancel := context.WithCancel(r.parentCtx)`, creates fresh `SSEHub`, `ModeState`, `PTPIPSim` (`:15740`, `onCapture` broadcasts `remote-shutter` `ptpip-sim`), `Watcher`, `ftp.Server` (`:2121`), `liveview.Service` (with `WithSourceProvider` reading `modeState`, `cfg`, `ptpipSim.ActiveProfile()`, `camera.ResolveGphoto2Path`, `camera.GphotoEnv`), `printer.SimStore` (`./simulated-prints`), `printer.NewPrinter` + `printer.NewOSPrinter`, `server.Server`. Launches `PTPIPSim.Run(runCtx)`, `ftpSrv.Run(runCtx)`, `httpSrv.Run(runCtx)`, `watcher.Run(runCtx)`, and (strictly gated on `cfg.EnablePrint && cfg.PrintWSURL != "" && cfg.PrintToken != ""`) `printer.NewAgent(...).Run(runCtx)`, all tracked by `r.wg`.
  - `Stop()`: locks `mu`, calls `cancel()`, unlocks `mu`, waits `r.wg.Wait()` so all listeners (`:15740`, `:2121`, `:<SimPort>`) release cleanly before restart.
  - `Restart(cfg config.Config)`: logs `"restarting services..."`, calls `Stop()`, calls `Start(cfg)`.
  - Helper methods delegating to current instances under `mu`: `BroadcastSimTest()`, `SetWatchDir(dir string)`, `SetCameraMode(mode string)`, `GetSimProfile() camera.SimProfile`, `SetSimProfile(id string) (camera.SimProfile, bool)`.
- `main.go`:
  - `os.Chdir(filepath.Dir(exePath))` as before; call `initConsole()`. Do **not** call `relaunchInTerminalIfNeeded`.
  - Define all existing flags (dropping `-no-prompt`, adding `-headless` bool alias for `!gui`), parse flags, collect `setFlags := map[string]bool{}` via `flag.Visit`. If `-headless` is explicitly set, override `*useGUI = false`.
  - Call `updater.CleanupOldBinary()`. If `*doUpdate`, run `updater.RunSelfUpdate()` and exit.
  - Load `config.json` **once** via `config.DefaultPath()` + `config.NewFileStore(path)` (for both GUI and `-headless`), run `config.Merge(defaults, persisted, flagValues, setFlags)` and `config.ResolvePaths(&cfg)`.
  - Create root `ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM); defer stop()`.
  - Create `bus := events.NewBus()`. Route `log.SetOutput(events.LogWriter{Bus: bus})` when running GUI (keeping standard log output on `-headless` or routing nicely with banner printed to stdout).
  - Create `rt := newAgentRuntime(ctx, localIP, bus)` and `rt.Start(cfg)`; `defer rt.Stop()`.
  - If `*useGUI`: map `-gui-page` to `fyneui.Page`, pass `fyneui.Callbacks` wired to `rt` (`OnApplyRestart`, `OnHomeDirSaved`, `OnSimTest`, `OnWatchDirChange`, `OnCameraModeChange`, `GetSimProfile`, `OnSetSimProfile`, `OnRelaunch` calling `updater.ReexecSelf()`), and call `fyneui.Run(&cfg, store, localIP, bus, cb, initialPage)`.
  - Else (`-headless`): print the existing startup status banner (without ANSI terminal wizard) and block on `<-ctx.Done()`.

- [ ] **Step 2: Delete root legacy files and moved assets**

```bash
git rm camera-agent/tui.go camera-agent/events.go camera-agent/config_store.go \
  camera-agent/gui.go camera-agent/gui_stub.go camera-agent/gui_theme.go \
  camera-agent/main.go camera-agent/camera_sim.go camera-agent/ptpip_sim.go \
  camera-agent/gphoto_tools.go camera-agent/liveview.go camera-agent/print_agent.go \
  camera-agent/print_sim.go camera-agent/updater.go \
  camera-agent/console_other.go camera-agent/console_windows.go \
  camera-agent/daemon_other.go camera-agent/daemon_windows.go \
  camera-agent/reexec_unix.go camera-agent/reexec_windows.go \
  camera-agent/icon.png camera-agent/print-windows.ps1
```

- [ ] **Step 3: Update `build.sh`, `.github/workflows/build-agent.yml`, `installer/build-macos-dmg.sh`, `README.md`**

- `camera-agent/build.sh`: change both `go build ... -o "$output" .` lines (lines 14 & 17) to `./cmd/photobooth-agent`.
- `.github/workflows/build-agent.yml`: change both `go build ... -o dist/${{ matrix.output }} .` lines (lines 59 & 67) to `./cmd/photobooth-agent`. Keep `-tags gui` and Windows `-ldflags "-H=windowsgui"`.
- `camera-agent/installer/build-macos-dmg.sh`: change `$ROOT_DIR/icon.png` on lines 46 and 51 to `$ROOT_DIR/internal/ui/fyne/icon.png`.
- `camera-agent/README.md`: update `go build` commands to `./cmd/photobooth-agent` (with `-tags gui` note and `-headless` flag note), removing legacy TUI references.

- [ ] **Step 4: Run `go mod tidy` and execute the full verification gate**

```bash
cd camera-agent && \
  go mod tidy && \
  go test -race ./... && \
  go vet ./... && \
  go build -tags gui -o /tmp/photobooth-agent-gui ./cmd/photobooth-agent && \
  go build -o /tmp/photobooth-agent-nogui ./cmd/photobooth-agent && \
  go build -o /tmp/photobooth-gphoto-daemon ./gphoto-daemon && \
  rm -f /tmp/photobooth-agent-gui /tmp/photobooth-agent-nogui /tmp/photobooth-gphoto-daemon && \
  grep -n "charmbracelet" go.mod || echo "charmbracelet removed OK"
```
Expected: All commands exit 0, zero race errors, zero vet warnings, `charmbracelet removed OK`. Also verify `-headless` boots cleanly and stops on SIGTERM/SIGINT, and confirm `dist/` binary naming in `build.sh` and `.github/workflows/build-agent.yml` is unchanged.

- [ ] **Step 5: Commit**

```bash
git add -A camera-agent/ .github/workflows/build-agent.yml
git commit -m "refactor(camera-agent): wire cmd/photobooth-agent, remove legacy TUI, tidy deps"
```

*(Note: verify `git status` before committing so pre-existing untracked files or build artifacts are not accidentally staged.)*
