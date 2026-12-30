# Design: Total Refactor of `camera-agent` (Fyne GUI Only)

Date: 2026-12-30
Branch: `refactor/go-architecture`
Scope: `camera-agent/` module refactor (plus build/CI/installer path updates)

---

## 1. Intent & Why

`camera-agent` has grown organically into a few large files in root `package main` (`main.go` 1,774 lines, `gui.go` 1,136 lines, `tui.go` 1,301 lines) alongside hidden package globals, duplicated state, and goroutines without cancellation paths. Two initial extraction commits (`9304662`, `cc3c9bf`) already created `internal/config` and `internal/events`, but they are not yet wired into the application and root duplicates (`config_store.go`, `events.go`) still remain.

The goal is a **total, behavior-preserving architectural refactor** of `camera-agent/` using **Fyne Go as the sole interactive UI** (removing the legacy Bubbletea TUI), so the codebase is easy to read, test, reload, and maintain long-term across Linux, macOS, and Windows.

---

## 2. Goals, Non-Goals & Anti-Goals

### Goals
- Move `camera-agent` into `cmd/photobooth-agent` + `internal/*` with strict one-way dependencies (zero circular imports).
- Remove legacy Bubbletea TUI (`tui.go`, terminal prompt wizard helpers, `charmbracelet/*` deps) while keeping a `-headless` / `!gui` build stub for servers and non-CGO cross-compiles.
- Apply the 6 agreed idiomatic Go patterns: Constructor DI, Observer/Pub-Sub, small Strategy interfaces, Functional Options (where appropriate), `context.Context` cancellation, and thin `config.Store`.
- Eliminate concrete code smells: duplicate/stale state, hidden mutable globals, goroutine leaks, swallowed errors without context, god files, and premature interfaces.
- Keep Fyne GUI visuals, darkroom theme, Indonesian labels, and all existing agent features 100% intact.
- Add focused stdlib unit tests (`testing`, `httptest`, `t.TempDir()`) and pass `go test -race ./...`, `go vet ./...`, and builds for `-tags gui`, `!gui`, and `./gphoto-daemon`.
- Keep all `dist/` output binary names unchanged so `upload-release.sh`, `updater.go`, and installers continue working without contract changes.

### Non-Goals
- No UI/UX redesign of Fyne pages or theme.
- No new camera/printer features beyond separating existing implementations (`cups`, `windows`, `dryrun`, `ftp`, `ptpip`, `hybrid`, `sim`).
- No logging library migration (`slog`, `zap`, etc.) — keep `events.Bus` + `LogWriter`.
- No performance micro-optimization work.
- No security/protocol changes (keep existing FTP credentials `photobooth`/`1234`, CORS `*`, SSE event names, JSON payload shapes, HTTP routes).
- Do not touch `gphoto-daemon/` internal code (keep as separate `./gphoto-daemon` binary).
- Do not change `run-camera-agent.sh` (pre-existing legacy filename mismatch noted as out of scope).

### Anti-Goals (failures even if code compiles)
- Losing any existing HTTP endpoint, SSE event, FTP transfer behavior, PTP/IP sim behavior, auto-print flow, gphoto2 daemon integration, TLS auto-cert generation, or self-updater behavior.
- Leaving duplicate `seen` maps, hidden mutable globals, or un-cancellable background loops.
- Introducing speculative interfaces or heavy frameworks/mock libraries.
- Breaking `build.sh`, `.github/workflows/build-agent.yml`, `installer/build-macos-dmg.sh`, or changing `dist/` asset filenames.

---

## 3. Constraints

- Go module: `photobooth-camera-agent` (`camera-agent/go.mod`, currently `go 1.26.0`; verified locally with Go `1.27.5`, `CGO_ENABLED=1`, and Fyne Linux deps installed).
- Go `//go:embed` cannot reference parent directories (`../`), so:
  - `icon.png` moves to `internal/ui/fyne/icon.png` (and `installer/build-macos-dmg.sh` is updated to match).
  - `print-windows.ps1` moves to `internal/printer/print-windows.ps1`.
- Cross-OS build tags remain scoped directly to the package that uses them (`console_*.go` in `cmd/photobooth-agent`, `daemon_*.go` in `internal/camera`, `reexec_*.go` in `internal/updater`, `stub.go` in `internal/ui/fyne`).
- Preserve existing `dist/` binary names:
  - `photobooth-agent-windows-amd64.exe`
  - `photobooth-agent-macos-arm64`, `photobooth-agent-macos-amd64`
  - `photobooth-agent-linux-amd64`
  - `photobooth-gphoto-daemon-windows-amd64.exe`, `photobooth-gphoto-daemon-macos-arm64`, `photobooth-gphoto-daemon-macos-amd64`
- Preserve CI flags in `.github/workflows/build-agent.yml` (`-tags gui` and Windows `-ldflags "-H=windowsgui"`).

---

## 4. Approaches Considered

1. **Full `cmd/` + `internal/*` + separate `internal/app/` runtime package**
   - Adds a small orchestrator package for `Start(ctx)` / `Stop()` / `ReloadConfig`.
   - Trade-off: cleanest separation if multiple frontends drive lifecycle; slightly more structure than the requested folder tree.
2. **Full `cmd/` + `internal/*` matching the exact requested folder tree (Chosen)**
   - Keeps the exact package layout agreed by the user without introducing an extra `internal/app/` package. Lifecycle orchestration (root `ctx`, starting/restarting services on Fyne *Apply & Restart*, stopping cleanly on exit) lives in a small helper right in `cmd/photobooth-agent/`.
   - Trade-off: one fewer package, matches the user's mental model 1:1 while still keeping `main.go` thin and preventing duplication between GUI and `-headless`.
3. **Minimal cleanup in root `package main` (Rejected)**
   - Splitting `gui.go` and deleting `tui.go` in place fails to enforce `internal/` boundaries or one-way dependencies, and leaves package-level globals easy to reintroduce.

---

## 5. Folder Architecture & Dependency Graph

### Target Tree
```text
camera-agent/
├── cmd/
│   └── photobooth-agent/
│       ├── main.go              # Entrypoint tipis: flag, load config sekali, DI, start GUI / -headless
│       ├── runtime.go           # Helper tipis Start/Restart/Stop service dengan context.Context
│       ├── console_other.go     # //go:build !windows
│       └── console_windows.go   # //go:build windows
├── internal/
│   ├── config/
│   │   ├── config.go            # Struct Config (runtime), envOrDefault, Merge (defaults/env -> config.json -> explicit flags), Apply/ToPersisted
│   │   ├── store.go             # Persisted, Store interface, FileStore, DefaultPath (existing)
│   │   ├── store_test.go        # Extended with Apply/ToPersisted + flag precedence tests
│   ├── events/
│   │   ├── bus.go               # Bus, LogEntry, Stats, Event, Level, Kind (existing)
│   │   ├── logwriter.go         # LogWriter + parseLogLine (moved from root events.go)
│   │   ├── bus_test.go          # Existing
│   │   └── logwriter_test.go    # Tag/level parsing + MaxLogEntries ring-buffer cap
│   ├── camera/
│   │   ├── backend.go           # Interface Backend + implementations (ftp, ptpip, hybrid)
│   │   ├── gphoto.go            # gphoto2 wrapper, resolve path, daemon client, ModeState (replaces global)
│   │   ├── daemon_other.go      # //go:build !windows
│   │   ├── daemon_windows.go    # //go:build windows
│   │   ├── watcher.go           # Watcher (single seen map + MarkSeen + ctx + dir hot-switch + cloud trigger/upload)
│   │   ├── ptpip_sim.go         # PTPIPSim struct (profiles + TCP :15740, replaces activeSimProfile global)
│   │   ├── camera_sim.go        # Mobile camera simulator HTML handler (/camera-sim) + detectClientIP
│   │   ├── watcher_test.go
│   │   ├── gphoto_test.go
│   │   └── ptpip_sim_test.go
│   ├── ftp/
│   │   ├── server.go            # Server (TCP :2121, ctx shutdown without busy-spin)
│   │   └── server_test.go       # Smoke test: auth, STOR, ctx cancel
│   ├── liveview/
│   │   ├── service.go           # Service (frame hub replacing simFrame* globals, MJPEG, WS push, gphoto movie)
│   │   └── service_test.go
│   ├── printer/
│   │   ├── printer.go           # Interface Printer + Job + NewPrinter factory
│   │   ├── cups.go              # CUPS backend (lpstat -a / lp)
│   │   ├── windows.go           # Windows backend (PowerShell + //go:embed print-windows.ps1)
│   │   ├── print-windows.ps1    # Moved from root for //go:embed
│   │   ├── dryrun.go            # Dry-run backend (log + optional SimStore record)
│   │   ├── sim_store.go         # SimStore (replaces simPrintJobs global) + /print-sim handlers + page
│   │   ├── agent.go             # WebSocket auto-print Agent (ctx shutdown, writeMu, TLS config, data URL decode)
│   │   └── printer_test.go
│   ├── server/
│   │   ├── server.go            # Server struct, http.Server lifecycle, router, Functional Options
│   │   ├── sse.go               # SSEHub (non-blocking broadcast)
│   │   ├── tls.go               # EnsureSelfSignedCert
│   │   ├── net.go               # GetLocalIP, IsPrivateLANIPv4
│   │   ├── simulator_html.go    # Root "/" simulatorHTML moved from main.go
│   │   ├── handlers_photos.go   # /photos/, /photos/latest
│   │   ├── handlers_trigger.go  # /trigger-camera, /sim/trigger, /sim/countdown, /sim/upload
│   │   ├── handlers_print.go    # /printers, /print, /api/print, /api/printers
│   │   └── server_test.go
│   ├── updater/
│   │   ├── updater.go           # Self-update GitHub Release (wrapped errors, logged rollback/chmod warnings)
│   │   ├── reexec_unix.go       # //go:build !windows
│   │   └── reexec_windows.go    # //go:build windows
│   └── ui/
│       └── fyne/                # //go:build gui (except stub.go)
│           ├── icon.png         # Moved from root for //go:embed
│           ├── theme.go         # darkroomTheme & color palette
│           ├── app.go           # Window shell, sidebar nav, Home Dir modal, pageCtx lifecycle
│           ├── widgets.go       # selectableText, logRow, card, hairline, muted helpers
│           ├── dashboard.go     # Dashboard page (live preview tied to pageCtx)
│           ├── camera.go        # Camera page (config & gphoto2 explore)
│           ├── printer.go       # Printer page
│           ├── logs.go          # Logs page
│           ├── settings.go      # Settings page (server, TLS, Apply & Restart, update)
│           └── stub.go          # //go:build !gui fallback
├── gphoto-daemon/               # Unchanged location & build target
└── installer/                   # Unchanged except icon.png path in build-macos-dmg.sh
```

### One-Way Dependency Graph (zero circular imports)
```text
cmd/photobooth-agent
  ├──► internal/ui/fyne  ──► config, events, camera, printer, server, updater
  ├──► internal/server   ──► config, events, camera, liveview, printer
  ├──► internal/ftp      ──► config, events
  ├──► internal/camera   ──► config, events
  ├──► internal/liveview ──► events  (camera mode/profile/gphoto path via small callback/struct)
  ├──► internal/printer  ──► config, events
  └──► internal/updater
```

### Files Deleted
- `camera-agent/tui.go`
- `camera-agent/events.go` (superseded by `internal/events/`)
- `camera-agent/config_store.go` (superseded by `internal/config/`)
- `camera-agent/gui.go`, `camera-agent/gui_stub.go`, `camera-agent/gui_theme.go` (moved/split into `internal/ui/fyne/`)
- Root `.go` files moved into `internal/*` and `cmd/photobooth-agent/` (`main.go`, `camera_sim.go`, `ptpip_sim.go`, `gphoto_tools.go`, `liveview.go`, `print_agent.go`, `print_sim.go`, `updater.go`, `console_*.go`, `daemon_*.go`, `reexec_*.go`)
- Root `icon.png` and `print-windows.ps1` (moved into `internal/ui/fyne/` and `internal/printer/`)
- Legacy functions removed completely: `runInteractiveTUI`, `promptValue`, `selectOption`, `selectYesNo`, `loadOrCreatePrintToken` (unused dead code), `relaunchInTerminalIfNeeded` (Fyne GUI does not need terminal auto-launch on double-click).

---

## 6. Design Patterns (Concrete Contracts)

1. **Constructor DI (`NewX(...)`)**
   - Every component owns its own state and receives collaborators explicitly:
     - `camera.NewWatcher(cfg config.Config, bus *events.Bus, ...)`
     - `camera.NewModeState(initial string)` (replaces global `runtimeCameraMode`)
     - `camera.NewPTPIPSim(addr string, bus *events.Bus, onCapture func())` (replaces global `activeSimProfile`)
     - `ftp.NewServer(addr, watchDir, localIP string, bus *events.Bus)`
     - `liveview.NewService(bus *events.Bus, opts ...)` (owns frame buffer/seq/mutex; replaces `simFrame*` globals)
     - `printer.NewSimStore(dir string)` (replaces global `simPrintJobs`)
     - `printer.NewAgent(cfg config.Config, p Printer, sim *SimStore, bus *events.Bus)`
2. **Observer / Pub-Sub**
   - `events.Bus`: single UI sender via `SetSender` + bounded ring buffer (`MaxLogEntries = 500`) for logs and stats (`Shots`, `Uploaded`, `Failed`, `Printed`).
   - `server.SSEHub`: real-time event fan-out to browsers/iPads (`shutter-triggered`, `photo-ready`, `remote-shutter`, `timer-started`, `camera-error`).
3. **Strategy Pattern (small interfaces)**
   - `camera.Backend`:
     ```go
     type TriggerRequest struct {
         ShotID   string
         CameraIP string
         WatchDir string
         OnError  func(shotID, message string)
     }
     type Backend interface {
         Name() string
         Trigger(ctx context.Context, req TriggerRequest) (dispatched bool, err error)
     }
     ```
     Implementations: `ftp`, `ptpip`, `hybrid` (matching the 3 existing user-selectable camera modes; no new `sim` mode is added to the UI — `/liveview?source=sim` remains unchanged).
     `ptpip`/`hybrid` `Trigger` remains **asynchronous**: `/trigger-camera` returns HTTP 200 `{ok: true, dispatched: true}` immediately while the `gphoto2` / daemon call runs under the **service lifetime `ctx`** (not `r.Context()`) and reports errors via `req.OnError` (emitted as SSE `camera-error`).
   - `printer.Printer`:
     ```go
     type Job struct {
         ID          string
         FilePath    string
         PrinterName string
         PaperSize   string
         Copies      int
         Orientation string
     }
     type Printer interface {
         List(ctx context.Context) ([]string, error)
         Print(ctx context.Context, job Job) error
     }
     ```
     Implementations: `cups` (`lpstat -a` / `lp`), `windows` (PowerShell + embedded `print-windows.ps1`), `dryrun`.
     `/api/print` and `printer.Agent` continue recording jobs into `SimStore` whenever `dryRun || runtime.GOOS != "windows"` (preserving `/print-sim` preview history on macOS/Linux). Legacy `/print` and `/printers` reuse the direct OS `printer.Printer` (`cups`/`windows`) without `dryRun`/`SimStore`, preserving each endpoint's existing JSON response shape (`{"success": true, "output": "..."}` and `{"printers": [...]}`).
4. **Functional Options (only where warranted)**
   - Used on `server.New(cfg config.Config, opts ...Option)`:
     - `WithEventBus(*events.Bus)`
     - `WithSSE(*SSEHub)`
     - `WithCamera(camera.Backend)` (or resolver)
     - `WithModeState(*camera.ModeState)`
     - `WithPTPIPSim(*camera.PTPIPSim)`
     - `WithWatcher(*camera.Watcher)` (for `MarkSeen`)
     - `WithLiveView(*liveview.Service)`
     - `WithPrinter(printer.Printer)`
     - `WithSimStore(*printer.SimStore)`
     - `WithHTTPClient(*http.Client)`
   - Simple constructors (`NewBus`, `NewFileStore`, `NewWatcher`, `NewSimStore`) use plain parameters.
5. **Context Cancellation (goroutine lifecycle)**
   - Root `ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)` in `cmd/photobooth-agent/main.go`.
   - Every background service exposes `Run(ctx context.Context) error` (or `Start(ctx)`): `camera.Watcher`, `ftp.Server`, `server.Server`, `camera.PTPIPSim`, `printer.Agent`.
   - `liveview` uses `exec.CommandContext(r.Context(), ...)` for `gphoto2 --capture-movie` and stops sim streaming when `r.Context()` ends.
   - `cmd/photobooth-agent/runtime.go` holds the active service `cancel` func and `sync.WaitGroup` so **Apply & Restart** runs **in-process**: it cancels and waits for the old run before starting the new run with a fresh `config.Config` snapshot. Process re-exec is reserved for a separate **Relaunch** button/action shown after a self-update succeeds.
   - `runtime.go` keeps the existing startup gate for the printer WS agent (`EnablePrint && PrintWSURL != "" && PrintToken != ""`).
   - Besides `WatchDir` (`Watcher.SetWatchDir`) and `CameraMode` (`ModeState`), other settings edited in the UI take effect on **Apply & Restart**. Saving the first-run **Home Dir** modal updates `WatchDir` and triggers an in-process restart so services switch off the fallback directory cleanly.
   - `internal/ui/fyne/app.go` manages a per-page `pageCtx` cancelled on navigation change and `w.SetOnClosed`.
6. **Store / Repository Pattern (thin)**
   - Reuse `config.Store` (`Load() (Persisted, error)`, `Save(Persisted) error`).
   - Load `config.json` **once** in `cmd/photobooth-agent/main.go` for **both** GUI and `-headless` modes (removes duplicate load in old `gui.go:52`).
   - **Precedence:** defaults/env → `config.json` → explicit CLI flags (tracked via `flag.Visit`). `WatchDir` creation and default `cert.pem`/`key.pem` path resolution run *after* config merge.
   - Fyne pages call `store.Save(...)` only; never call `os.ReadFile`/`os.WriteFile` for `config.json`.

---

## 7. Code Smell Cleanup Targets

| Smell | Concrete Fixes in `camera-agent/` |
|---|---|
| **Duplicate / stale state** | Remove shadowed `seen`/`mu` in old TUI branch (`main.go:1698–1703`); single `seen` map owned by `camera.Watcher` with `MarkSeen`; remove duplicate `loadPersistedConfig` (`gui.go:52`); delete root `config_store.go` & `events.go`; pass immutable `config.Config` snapshots per run instead of mutating shared `cfg`. |
| **Hidden global state** | Eliminate `runtimeCameraMode` (`gphoto_tools.go:202`), `simFrame*` (`liveview.go:42–46`), `simPrintJobs` (`print_sim.go:31`), `activeSimProfile` (`ptpip_sim.go:71`). Move `lastTriggerAt`, `lastSimShotID`, `lastRemoteTriggerAt` from closure into `server.Server`. Only read-only `//go:embed` vars remain package-level. |
| **Goroutine leaks** | Bind `ftp.Server` (`ln.Close()` on `ctx.Done()`), `server.Server` (`http.Server.Shutdown`), `camera.Watcher`, `camera.PTPIPSim` (`ln.Close()`), `printer.Agent` (close WS on `ctx.Done()` + cancellable reconnect backoff), and Dashboard live preview (`pageCtx`). |
| **Swallowed / uncontextualized errors** | Log or wrap (`fmt.Errorf("...: %w", err)`) failures previously ignored: cloud trigger `postJSON` (`main.go:1179,1256,1325,1591`), `json.NewDecoder.Decode` handling `io.EOF` vs malformed JSON (`main.go:1083,1133`, `ptpip_sim.go:100`), WS `sendJSON` (`print_agent.go:329,394`), `saveSimulatedPrint` (`print_sim.go:173`), `updater` rollback/chmod (`updater.go:149,188,190`), `writePTPIPPacket` errors (close/return conn in `ptpip_sim.go:256–300`). Remove dead vars `_ = prev` (`gui.go:114`) and `_ = activePage` (`gui.go:1032`). Benign `defer Close()`, temp `os.Remove()`, and `Flush()` stay quiet. |
| **God files / huge functions** | Break up `main.go` (1,774 lines), `gui.go` (1,136 lines), and delete `tui.go` (1,301 lines) into single-responsibility files and one file per Fyne page. |
| **Premature / bloated interfaces** | Only 3 small 2-method interfaces: `config.Store`, `camera.Backend`, `printer.Printer`. Everything else uses concrete structs. |

---

## 8. Concurrency & Thread Safety

1. **No shared mutable `Config`:** `camera.Watcher`, `server.Server`, `ftp.Server`, and `printer.Agent` operate on snapshots passed at start (or synchronized via `sync.RWMutex` if dynamically updated, e.g., `Watcher.SetWatchDir`). Eliminates the existing `cfg.WatchDir` data race (`main.go:1544`).
2. **Dashboard preview cancellation:** `internal/ui/fyne/app.go` cancels `pageCtx` whenever the active page changes or the window closes, stopping the MJPEG HTTP reader and JPEG decode loop immediately.
3. **FTP listener shutdown:** On `<-ctx.Done()`, close the TCP listener; exit the accept loop when `errors.Is(err, net.ErrClosed)` or `ctx.Err() != nil` (never busy-spin).
4. **Printer WS agent shutdown:** Keep `writeMu` around WS writes (`heartbeat` + `job_ack`). Start a `ctx.Done()` watcher per connection that closes `conn` to unblock `ReadMessage()`. Use `select { case <-ctx.Done(): return; case <-time.After(delay): }` for reconnect backoff.
5. **Unlock before callbacks / non-blocking fan-out:** Keep `events.Bus.Emit` unlocking before `sendFn(ev)`. In `server.SSEHub.Broadcast`, send non-blocking (`select { case ch <- msg: default: }`) so a slow browser cannot stall other clients.
6. **Fyne UI thread safety:** Every widget mutation initiated from a goroutine must be wrapped in `fyne.Do(...)`.

---

## 9. Testability & Verification Gate

Pure stdlib tests (`testing`, `httptest`, `t.TempDir()`), matching existing `store_test.go` and `bus_test.go`:
- `internal/events/logwriter_test.go`: `parseLogLine` tags/levels, ring-buffer cap at `MaxLogEntries`.
- `internal/config/store_test.go`: `Apply`/`ToPersisted` round-trip (including `*bool` fields) and precedence (defaults/env → `config.json` → explicit flags).
- `internal/camera/`: `watcher_test.go` (startup seeding, `MarkSeen` dedup, dir switch under `-race`, `ctx` cancel), `gphoto_test.go` (`parseGphotoCameraList`, `filterCameras`), `ptpip_sim_test.go` (profile get/set without global state).
- `internal/liveview/service_test.go`: concurrent push/read under `-race`, freshness timeout, MJPEG streaming + `r.Context()` cancel.
- `internal/printer/printer_test.go`: strategy factory, `SimStore` cap (50 jobs) & lookup, `decodeImageDataURL`, `derivePrintWSURL`.
- `internal/server/server_test.go`: `SSEHub` fan-out/non-blocking/remove, `POST /trigger-camera` 600ms debounce + fake `camera.Backend`, `POST /sim/upload` calling `MarkSeen`, `/api/sim/profile` round-trip.
- `internal/ftp/server_test.go`: TCP smoke test (`USER`/`PASS`/`STOR` into `t.TempDir()` + `ctx` shutdown).

No brittle Fyne screenshot tests or hardware-dependent unit tests.

Required gate command:
```bash
cd camera-agent
go mod tidy
go test -race ./...
go vet ./...
go build -tags gui ./cmd/photobooth-agent
go build ./cmd/photobooth-agent
go build ./gphoto-daemon
```

---

## 10. Build, Packaging & Dependency Hygiene

- `camera-agent/go.mod` & `go.sum`: run `go mod tidy` to drop `charmbracelet/bubbles`, `charmbracelet/bubbletea`, `charmbracelet/lipgloss`, terminal indirect deps, and `golang.org/x/term` if unused.
- `camera-agent/build.sh`: update `build_agent` target from `.` to `./cmd/photobooth-agent` (keep `./gphoto-daemon`).
- `.github/workflows/build-agent.yml`: update build target from `.` to `./cmd/photobooth-agent` (keep `-tags gui` and Windows `-ldflags "-H=windowsgui"`).
- `camera-agent/installer/build-macos-dmg.sh:46`: update `$ROOT_DIR/icon.png` → `$ROOT_DIR/internal/ui/fyne/icon.png`.
- `camera-agent/README.md`: update `go build` commands and remove legacy TUI wizard documentation.
- Unchanged: `upload-release.sh`, `build-linux-deb.sh`, `build-macos-pkg.sh`, `photobooth.iss`, `photobooth.nsi`, and all `dist/` artifact filenames.

---

## 11. Calls Made & What's Left to the Builder

### Calls recorded in this design
- Remove `relaunchInTerminalIfNeeded()` and unused dead code `loadOrCreatePrintToken()`.
- Do not add a separate `internal/app/` package; keep a tiny `runtime.go` in `cmd/photobooth-agent/` to match the approved folder tree.
- Config precedence (confirmed): load `config.json` in both GUI and `-headless` modes, with explicit CLI flags (`flag.Visit`) winning over `config.json`.
- Restart semantics (confirmed): *Apply & Restart* runs in-process via `ctx` cancel + `WaitGroup`; self-update shows a separate **Relaunch** action to re-exec the new binary.
- Async trigger & camera modes (confirmed): `ptpip`/`hybrid` `Trigger` stays async on service `ctx` with `OnError` → SSE `camera-error`; UI keeps the 3 existing modes (`ftp`, `ptpip`, `hybrid`).
- Printer `SimStore` & legacy `/print` (confirmed): `/api/print` and `printer.Agent` keep recording to `SimStore` when `dryRun || runtime.GOOS != "windows"`; legacy `/print` and `/printers` use the direct OS `printer.Printer` without `dryRun`/`SimStore` (preserving JSON response shapes).
- Printer WS startup gate (confirmed): keep `EnablePrint && PrintWSURL != "" && PrintToken != ""`.
- Note: `server.Server` holds `camera.PTPIPSim` / callback for `/api/sim/profile` so `ptpip_sim` stays owned via DI rather than globals.
- Keep `run-camera-agent.sh` untouched (pre-existing mismatch, out of scope).
- Keep `camera-agent/gphoto-daemon/` at its current path.

### Left to the builder during planning/implementation
- Exact incremental commit breakdown (recommended: bottom-up — `config`/`events` → `camera`/`ftp`/`liveview`/`printer`/`updater` → `server` → `ui/fyne` → `cmd/photobooth-agent` + delete root legacy files + update `build.sh`/CI/installer/`go.mod`).
- Exact helper function names and test fixture layouts inside each package.
- Whether `liveview.Service` receives camera mode/profile/gphoto path via a small `SourceConfig` struct/callback (either avoids a `liveview` → `camera` import cleanly).
- Whether `cmd/photobooth-agent/main.go` defaults to `-headless` automatically when compiled with `!gui` or returns the stub message (keep existing flag `-gui` defaulting to `guiDefaultEnabled`, and add `-headless` flag alias or clear stderr notice if `-gui=true` on a `!gui` build).
