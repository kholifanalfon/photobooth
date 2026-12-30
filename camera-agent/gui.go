//go:build gui

package main

import (
	"context"
	"crypto/tls"
	_ "embed"
	"fmt"
	"image/jpeg"
	"io"
	"mime/multipart"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"time"

	"fyne.io/fyne/v2"
	"fyne.io/fyne/v2/app"
	"fyne.io/fyne/v2/canvas"
	"fyne.io/fyne/v2/container"
	"fyne.io/fyne/v2/dialog"
	"fyne.io/fyne/v2/layout"
	"fyne.io/fyne/v2/theme"
	"fyne.io/fyne/v2/widget"
)

const guiDefaultEnabled = true

//go:embed icon.png
var appIconBytes []byte

type guiPage int

const (
	pageDashboard guiPage = iota
	pageCamera
	pagePrinter
	pageLogs
	pageSettings
)

func runGUI(cfg *Config, localIP string, bus *EventBus, onStart func(*Config), onSimTest func()) error {
	return runGUIAtPage(cfg, localIP, bus, onStart, onSimTest, pageDashboard)
}

func runGUIAtPage(cfg *Config, localIP string, bus *EventBus, onStart func(*Config), onSimTest func(), initialPage guiPage) error {
	if err := loadPersistedConfig(cfg); err == nil {
		bus.Log("config", levelInfo, "Loaded saved configuration")
	}
	saveCfg := func() {
		if err := savePersistedConfig(cfg); err != nil {
			bus.Log("config", levelWarn, fmt.Sprintf("Failed to save config: %v", err))
		}
	}

	a := app.NewWithID("com.photobooth.agent")
	a.Settings().SetTheme(&darkroomTheme{})

	appIconRes := fyne.NewStaticResource("icon.png", appIconBytes)
	a.SetIcon(appIconRes)

	w := a.NewWindow("Photobooth Agent")
	w.SetIcon(appIconRes)
	w.Resize(fyne.NewSize(1040, 760))

	if onStart != nil {
		onStart(cfg)
	}

	activePage := pageDashboard

	formatLogEntry := func(e LogEntry) string {
		lvl := "INFO   "
		switch e.Level {
		case levelWarn:
			lvl = "WARNING"
		case levelError:
			lvl = "ERROR  "
		}
		return fmt.Sprintf("[%s] %s  [%s] %s", e.Time.Format("2006-01-02 15:04:05"), lvl, e.Tag, e.Message)
	}

	// Read-only multiline entry helper so users can drag-select and Ctrl+C any portion of text.
	newSelectableText := func(initial string, mono bool) *widget.Entry {
		e := widget.NewMultiLineEntry()
		e.Wrapping = fyne.TextWrapWord
		if mono {
			e.TextStyle = fyne.TextStyle{Monospace: true}
		}
		e.SetText(initial)
		locked := initial
		e.OnChanged = func(s string) {
			if s != locked {
				e.SetText(locked)
			}
		}
		return e
	}
	setSelectableText := func(e *widget.Entry, text string) {
		prev := e.OnChanged
		e.OnChanged = nil
		e.SetText(text)
		locked := text
		e.OnChanged = func(s string) {
			if s != locked {
				e.SetText(locked)
			}
		}
		_ = prev
	}

	// Helper to render a single colored log row (compact=true for narrow Dashboard Activity, nowrap).
	makeLogRow := func(e LogEntry, compact bool) fyne.CanvasObject {
		lvlText := "INFO   "
		lvlColor := colorLive
		switch e.Level {
		case levelWarn:
			lvlText = "WARNING"
			lvlColor = colorWarnDot
		case levelError:
			lvlText = "ERROR  "
			lvlColor = colorAccent
		}

		timeFmt := "2006-01-02 15:04:05"
		if compact {
			timeFmt = "15:04:05"
		}
		ts := canvas.NewText("["+e.Time.Format(timeFmt)+"]", colorStone)
		ts.TextStyle = fyne.TextStyle{Monospace: true}
		ts.TextSize = 12

		lv := canvas.NewText(lvlText, lvlColor)
		lv.TextStyle = fyne.TextStyle{Bold: true, Monospace: true}
		lv.TextSize = 12

		if compact {
			msg := canvas.NewText(fmt.Sprintf("[%s] %s", e.Tag, e.Message), colorInk)
			msg.TextStyle = fyne.TextStyle{Monospace: true}
			msg.TextSize = 12
			return container.NewHBox(ts, lv, msg)
		}

		msg := widget.NewLabel(fmt.Sprintf("[%s] %s", e.Tag, e.Message))
		msg.Wrapping = fyne.TextWrapWord
		msg.TextStyle = fyne.TextStyle{Monospace: true}
		leftMeta := container.NewVBox(container.NewHBox(ts, lv))
		return container.NewBorder(nil, nil, leftMeta, nil, msg)
	}

	// Live colored log containers updated from EventBus
	activityBox := container.NewVBox()
	logsBox := container.NewVBox()
	logsPlainText := ""

	statsSummary := widget.NewLabel("0 shots · 0 uploaded · 0 printed")
	statsSummary.TextStyle = fyne.TextStyle{Monospace: false}

	refreshData := func() {
		entries, stats := bus.Snapshot()
		statsSummary.SetText(fmt.Sprintf("%d shots · %d uploaded · %d failed · %d printed",
			stats.Shots, stats.Uploaded, stats.Failed, stats.Printed))

		// Recent 12 lines for Dashboard Activity panel (newest first)
		start := len(entries) - 12
		if start < 0 {
			start = 0
		}
		actObjs := make([]fyne.CanvasObject, 0, 12)
		if len(entries) == 0 {
			empty := canvas.NewText("No recent activity yet", colorStone)
			empty.TextSize = 12
			actObjs = append(actObjs, empty)
		} else {
			for i := len(entries) - 1; i >= start; i-- {
				actObjs = append(actObjs, makeLogRow(entries[i], true))
			}
		}
		activityBox.Objects = actObjs
		activityBox.Refresh()

		// Full colored log buffer for Logs page
		logObjs := make([]fyne.CanvasObject, 0, len(entries))
		plainLines := make([]string, 0, len(entries))
		for _, e := range entries {
			logObjs = append(logObjs, makeLogRow(e, false))
			plainLines = append(plainLines, formatLogEntry(e))
		}
		logsPlainText = strings.Join(plainLines, "\n")
		logsBox.Objects = logObjs
		logsBox.Refresh()
	}

	bus.SetSender(func(_ AgentEvent) {
		fyne.Do(refreshData)
	})
	refreshData()

	makeMuted := func(text string) *canvas.Text {
		t := canvas.NewText(text, colorStone)
		t.TextSize = 12
		return t
	}

	makeHeading := func(text string) *canvas.Text {
		t := canvas.NewText(text, colorInk)
		t.TextSize = 18
		t.TextStyle = fyne.TextStyle{Bold: true}
		return t
	}

	makeHairline := func() *canvas.Rectangle {
		r := canvas.NewRectangle(colorHairline)
		r.SetMinSize(fyne.NewSize(0, 1))
		return r
	}

	makeLedgerRow := func(label, value, sub string) fyne.CanvasObject {
		lbl := makeMuted(label)
		val := canvas.NewText(value, colorInk)
		val.TextSize = 14
		val.TextStyle = fyne.TextStyle{Bold: true}
		subTxt := makeMuted(sub)
		return container.NewVBox(lbl, val, subTxt)
	}

	buildDashboard := func() fyne.CanvasObject {
		// Left: matte viewfinder placeholder + live canvas.Image + toggle
		frameBg := canvas.NewRectangle(colorRail)
		frameBg.SetMinSize(fyne.NewSize(460, 280))
		frameTitle := canvas.NewText("Live viewfinder paused (hemat RAM/CPU)", colorStone)
		frameTitle.TextSize = 13
		frameTitle.Alignment = fyne.TextAlignCenter
		previewImg := &canvas.Image{FillMode: canvas.ImageFillContain}
		previewImg.Hide()
		viewfinder := container.NewStack(
			frameBg,
			previewImg,
			container.NewCenter(frameTitle),
		)

		var previewCancel context.CancelFunc
		stopPreview := func() {
			if previewCancel != nil {
				previewCancel()
				previewCancel = nil
			}
		}

		livePreviewCheck := widget.NewCheck("Live preview", func(enabled bool) {
			stopPreview()
			if enabled {
				frameTitle.Text = ""
				frameTitle.Refresh()
				previewImg.Show()
				ctx, cancel := context.WithCancel(context.Background())
				previewCancel = cancel
				bus.Log("liveview", levelInfo, "Live preview enabled")
				go func() {
					scheme := "http"
					if cfg.UseHTTPS {
						scheme = "https"
					}
					url := fmt.Sprintf("%s://127.0.0.1:%s/liveview", scheme, cfg.SimPort)
					hc := &http.Client{
						Timeout: 0,
						Transport: &http.Transport{
							TLSClientConfig: &tls.Config{InsecureSkipVerify: true},
						},
					}
					req, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
					if err != nil {
						return
					}
					resp, err := hc.Do(req)
					if err != nil {
						return
					}
					defer resp.Body.Close()
					mr := multipart.NewReader(resp.Body, "frame")
					for {
						part, err := mr.NextPart()
						if err != nil {
							return
						}
						img, err := jpeg.Decode(part)
						_, _ = io.Copy(io.Discard, part)
						part.Close()
						if err != nil {
							continue
						}
						fyne.Do(func() {
							previewImg.Image = img
							previewImg.Refresh()
						})
					}
				}()
			} else {
				previewImg.Hide()
				previewImg.Image = nil
				previewImg.Refresh()
				frameTitle.Text = "Live viewfinder paused (hemat RAM/CPU)"
				frameTitle.Refresh()
				bus.Log("liveview", levelInfo, "Live preview disabled")
			}
		})
		livePreviewCheck.SetChecked(false)

		camMode := strings.ToUpper(cfg.CameraMode)
		if camMode == "" {
			camMode = "FTP"
		}
		scheme := "http"
		if cfg.UseHTTPS {
			scheme = "https"
		}
		agentURL := fmt.Sprintf("%s://%s:%s", scheme, localIP, cfg.SimPort)
		endpointsInfo := fmt.Sprintf(
			"Agent URL : %s\nCam Sim   : %s/camera-sim\nPrint Sim : %s/print-sim\nFTP       : %s:2121  (user: photobooth  pass: 1234)",
			agentURL, agentURL, agentURL, localIP,
		)
		endpointsLabel := newSelectableText(endpointsInfo, true)
		endpointsLabel.SetMinRowsVisible(5)

		specText := fmt.Sprintf("%s/%s  ·  Mode: %s  ·  Watch: %s", runtime.GOOS, runtime.GOARCH, camMode, cfg.WatchDir)
		captureBtn := widget.NewButton("Test capture", func() {
			if onSimTest != nil {
				onSimTest()
				bus.Log("camera", levelInfo, "Manual test capture triggered")
			}
		})

		copyEndpointsBtn := widget.NewButton("Copy", func() {
			w.Clipboard().SetContent(endpointsInfo)
			bus.Log("ui", levelInfo, "Endpoints & FTP copied to clipboard")
		})

		left := container.NewVBox(
			makeHeading("Dashboard"),
			makeMuted(specText),
			container.NewPadded(viewfinder),
			container.NewHBox(livePreviewCheck, layout.NewSpacer(), captureBtn),
			statsSummary,
			makeHairline(),
			container.NewHBox(makeMuted("Endpoints & FTP"), layout.NewSpacer(), copyEndpointsBtn),
			endpointsLabel,
		)

		// Right: hairline-separated ledger (Server, Printer, Services, Activity)
		serverHost := cfg.ServerURL
		if serverHost == "" {
			serverHost = "Local only"
		}
		printerName := cfg.PrinterName
		printerState := "Off"
		if cfg.EnablePrint {
			printerState = "Active (Direct LAN / SSE)"
			if cfg.PrintDryRun {
				printerState = "Dry run"
			}
		}

		httpsState := "Off"
		if cfg.UseHTTPS {
			httpsState = "Active"
		}
		ptpipState := "Not configured"
		if cfg.CameraIP != "" {
			ptpipState = cfg.CameraIP
		}
		printSvc := "Off"
		if cfg.EnablePrint {
			printSvc = "Active"
		}
		servicesText := fmt.Sprintf(
			"Kamera : Ready (%s)\nHTTPS  : %s\nFTP    : Active\nPrint  : %s\nPTP/IP : %s",
			strings.ToLower(camMode), httpsState, printSvc, ptpipState,
		)
		servicesLabel := newSelectableText(servicesText, true)
		servicesLabel.SetMinRowsVisible(5)

		rightTop := container.NewVBox(
			makeLedgerRow("Server", serverHost, fmt.Sprintf("Event: %s", cfg.EventID)),
			makeHairline(),
			makeLedgerRow("Printer", printerName, printerState),
			makeHairline(),
			container.NewVBox(
				makeMuted("Services"),
				servicesLabel,
			),
			makeHairline(),
			makeMuted("Activity"),
		)
		right := container.NewBorder(rightTop, nil, nil, nil, container.NewScroll(activityBox))

		return container.NewPadded(container.NewHSplit(left, right))
	}

	buildCamera := func() fyne.CanvasObject {
		gphotoPath := strings.TrimSpace(cfg.Gphoto2Path)
		if gphotoPath == "" {
			gphotoPath, _ = resolveGphoto2Path()
		}
		gphotoStatus := makeMuted(fmt.Sprintf("gphoto2: %s", gphotoPath))
		if gphotoPath == "" {
			gphotoStatus = makeMuted("gphoto2: tidak ditemukan di bin/ atau PATH")
		}

		// ---- Tab 1: Konfigurasi ----
		modeRadio := widget.NewRadioGroup([]string{"ftp", "ptpip", "hybrid"}, func(val string) {
			if val == "" {
				return
			}
			cfg.CameraMode = val
			saveCfg()
			bus.Log("camera", levelInfo, fmt.Sprintf("Camera mode changed to %s", val))
		})
		modeRadio.Horizontal = true
		if cfg.CameraMode == "" {
			modeRadio.SetSelected("ftp")
		} else {
			modeRadio.SetSelected(strings.ToLower(cfg.CameraMode))
		}

		ipEntry := widget.NewEntry()
		ipEntry.SetPlaceHolder("192.168.1.50 (untuk PTP/IP atau hybrid)")
		ipEntry.SetText(cfg.CameraIP)
		ipEntry.OnChanged = func(val string) {
			cfg.CameraIP = strings.TrimSpace(val)
			saveCfg()
		}

		watchEntry := widget.NewEntry()
		watchEntry.SetPlaceHolder("./tether-inbox")
		watchEntry.SetText(cfg.WatchDir)
		watchEntry.OnChanged = func(val string) {
			cfg.WatchDir = strings.TrimSpace(val)
			saveCfg()
		}
		browseWatchBtn := widget.NewButton("Browse...", func() {
			dialog.NewFolderOpen(func(uri fyne.ListableURI, err error) {
				if err != nil || uri == nil {
					return
				}
				path := uri.Path()
				cfg.WatchDir = path
				watchEntry.SetText(path)
				bus.Log("camera", levelInfo, fmt.Sprintf("Watch folder changed to %s", path))
			}, w).Show()
		})

		connLog := newSelectableText("Belum ada pengujian koneksi kamera.", true)
		connLog.SetMinRowsVisible(10)

		testConnBtn := widget.NewButton("Uji Koneksi", func() {
			ip := strings.TrimSpace(ipEntry.Text)
			if ip == "" {
				setSelectableText(connLog, "Isi Camera IP terlebih dahulu untuk uji koneksi PTP/IP.")
				return
			}
			setSelectableText(connLog, fmt.Sprintf("Menguji koneksi PTP/IP ke %s:15740...", ip))
			go func() {
				addr := net.JoinHostPort(ip, "15740")
				c, err := net.DialTimeout("tcp", addr, 3*time.Second)
				if err != nil {
					fyne.Do(func() {
						setSelectableText(connLog, fmt.Sprintf("[GAGAL] Tidak dapat terhubung ke %s\nError: %v", addr, err))
						bus.Log("camera", levelError, fmt.Sprintf("PTP/IP test failed (%s): %v", addr, err))
					})
					return
				}
				c.Close()

				sumRes := runGphotoCommand(gphotoPath, "summary", "--summary", "--port", "ptpip:"+ip)
				abRes := runGphotoCommand(gphotoPath, "abilities", "--abilities", "--port", "ptpip:"+ip)
				var sb strings.Builder
				sb.WriteString(fmt.Sprintf("[BERHASIL] Terhubung ke %s\n", addr))
				sb.WriteString("\n--- SUMMARY ---\n")
				if sumRes.Err != nil {
					sb.WriteString(fmt.Sprintf("Error: %v\n%s\n", sumRes.Err, sumRes.Output))
				} else {
					sb.WriteString(sumRes.Output + "\n")
				}
				sb.WriteString("\n--- ABILITIES ---\n")
				if abRes.Err != nil {
					sb.WriteString(fmt.Sprintf("Error: %v\n%s\n", abRes.Err, abRes.Output))
				} else {
					sb.WriteString(abRes.Output + "\n")
				}
				fyne.Do(func() {
					setSelectableText(connLog, sb.String())
					bus.Log("camera", levelInfo, fmt.Sprintf("PTP/IP connected: %s", addr))
				})
			}()
		})

		autoDetectBtn := widget.NewButton("Auto Detect", func() {
			dlgText := newSelectableText("Menjalankan gphoto2 --auto-detect...", true)
			dlgText.SetMinRowsVisible(10)
			dlg := dialog.NewCustom("Auto Detect Kamera (gphoto2)", "Tutup", container.NewVScroll(dlgText), w)
			dlg.Resize(fyne.NewSize(620, 360))
			dlg.Show()

			go func() {
				res := runGphotoCommand(gphotoPath, "auto-detect", "--auto-detect")
				fyne.Do(func() {
					var msg string
					if res.Err != nil {
						msg = fmt.Sprintf("[AUTO DETECT GAGAL] %v\n\n%s", res.Err, res.Output)
						bus.Log("gphoto2", levelError, fmt.Sprintf("auto-detect failed: %v", res.Err))
					} else {
						msg = fmt.Sprintf("[AUTO DETECT OK (%s)]\n\n%s", res.Duration.Round(10*time.Millisecond), res.Output)
						bus.Log("gphoto2", levelInfo, fmt.Sprintf("auto-detect ok (%s)", res.Duration.Round(10*time.Millisecond)))
					}
					setSelectableText(dlgText, msg)
					setSelectableText(connLog, msg)
				})
			}()
		})

		captureBtn := widget.NewButton("Test capture", func() {
			if onSimTest != nil {
				onSimTest()
				bus.Log("camera", levelInfo, "Manual test capture triggered")
			}
		})

		copyConnBtn := widget.NewButton("Copy log", func() {
			w.Clipboard().SetContent(connLog.Text)
			bus.Log("ui", levelInfo, "Camera connection log copied")
		})

		simProfileLabels := make([]string, 0, len(simCameraProfiles))
		simProfileIDByLabel := make(map[string]string, len(simCameraProfiles))
		activeLabel := ""
		activeProf := getActiveSimProfile()
		for _, p := range simCameraProfiles {
			lbl := fmt.Sprintf("%s (%s)", p.Model, p.Manufacturer)
			simProfileLabels = append(simProfileLabels, lbl)
			simProfileIDByLabel[lbl] = p.ID
			if p.ID == activeProf.ID {
				activeLabel = lbl
			}
		}
		simProfileSelect := widget.NewSelect(simProfileLabels, func(lbl string) {
			if id, ok := simProfileIDByLabel[lbl]; ok {
				if p, changed := setActiveSimProfile(id); changed {
					bus.Log("ptpip-sim", levelInfo, fmt.Sprintf("Simulator model switched to %s (%s)", p.Model, p.ID))
				}
			}
		})
		if activeLabel != "" {
			simProfileSelect.SetSelected(activeLabel)
		}

		configTop := container.NewVBox(
			container.NewVBox(makeMuted("Camera mode"), modeRadio),
			container.NewVBox(makeMuted("Simulator camera model (PTP/IP & /camera-sim)"), simProfileSelect),
			container.NewVBox(
				makeMuted("Camera IP (Wi-Fi PTP/IP)"),
				container.NewBorder(nil, nil, nil, testConnBtn, ipEntry),
			),
			container.NewVBox(
				makeMuted("Watch folder"),
				container.NewBorder(nil, nil, nil, browseWatchBtn, watchEntry),
			),
			container.NewHBox(captureBtn, autoDetectBtn, layout.NewSpacer(), gphotoStatus),
			makeHairline(),
			container.NewHBox(makeMuted("Log koneksi kamera, summary & abilities"), layout.NewSpacer(), copyConnBtn),
		)

		tabConfig := container.NewPadded(container.NewBorder(
			configTop,
			nil, nil, nil,
			container.NewVScroll(connLog),
		))

		// ---- Tab 2: Explore Camera ----
		exploreOutput := newSelectableText("Klik \"Load List\" atau tunggu daftar kamera dimuat...", true)
		exploreOutput.SetMinRowsVisible(14)

		var supportedCameras []string
		var filteredCameras []string

		cameraList := widget.NewList(
			func() int { return len(filteredCameras) },
			func() fyne.CanvasObject { return widget.NewLabel("Camera name") },
			func(id widget.ListItemID, obj fyne.CanvasObject) {
				obj.(*widget.Label).SetText(filteredCameras[id])
			},
		)
		cameraList.OnSelected = func(id widget.ListItemID) {
			if id < 0 || id >= len(filteredCameras) {
				return
			}
			camName := filteredCameras[id]
			setSelectableText(exploreOutput, fmt.Sprintf("Memuat abilities untuk %q (tanpa connect kamera)...", camName))
			go func() {
				res := runGphotoCommand(gphotoPath, "abilities", "--abilities", "--camera", camName, "--port", "usb:")
				fyne.Do(func() {
					if res.Err != nil {
						setSelectableText(exploreOutput, fmt.Sprintf("Error (%s): %v\n\n%s", camName, res.Err, res.Output))
						bus.Log("gphoto2", levelError, fmt.Sprintf("abilities %s failed: %v", camName, res.Err))
						return
					}
					msg := fmt.Sprintf("=== %s ===\n(Offline via gphoto2 --abilities --port usb:; --summary membutuhkan kamera fisik terhubung)\n\n%s", camName, res.Output)
					setSelectableText(exploreOutput, msg)
					bus.Log("gphoto2", levelInfo, fmt.Sprintf("abilities %s ok (%s)", camName, res.Duration.Round(10*time.Millisecond)))
				})
			}()
		}

		filterEntry := widget.NewEntry()
		filterEntry.SetPlaceHolder("Cari kamera (mis. Canon EOS, Sony, Nikon)...")
		filterEntry.OnChanged = func(q string) {
			if len(supportedCameras) == 0 {
				return
			}
			matches := filterCameras(supportedCameras, q)
			if len(matches) > 200 {
				matches = matches[:200]
			}
			filteredCameras = matches
			cameraList.UnselectAll()
			cameraList.Refresh()
			if len(matches) == 0 {
				setSelectableText(exploreOutput, "Tidak ada kamera yang cocok dengan pencarian.")
			} else {
				setSelectableText(exploreOutput, fmt.Sprintf("%d kamera ditemukan. Klik nama kamera di kiri untuk melihat abilities.", len(matches)))
			}
		}

		loadCameras := func() {
			setSelectableText(exploreOutput, "Memuat daftar kamera dari gphoto2 --list-cameras...")
			go func() {
				res := runGphotoCommand(gphotoPath, "list-cameras", "--list-cameras")
				fyne.Do(func() {
					if res.Err != nil {
						setSelectableText(exploreOutput, fmt.Sprintf("Error: %v\n\n%s", res.Err, res.Output))
						bus.Log("gphoto2", levelError, fmt.Sprintf("list-cameras failed: %v", res.Err))
						return
					}
					supportedCameras = res.Cameras
					filterEntry.OnChanged(filterEntry.Text)
					bus.Log("gphoto2", levelInfo, fmt.Sprintf("list-cameras ok (%d cameras)", len(supportedCameras)))
				})
			}()
		}
		loadBtn := widget.NewButton("Load List", loadCameras)
		copyExploreBtn := widget.NewButton("Copy", func() {
			w.Clipboard().SetContent(exploreOutput.Text)
			bus.Log("ui", levelInfo, "Explore camera output copied")
		})

		exploreTop := container.NewVBox(
			container.NewBorder(nil, nil, nil, container.NewHBox(loadBtn, copyExploreBtn), filterEntry),
		)
		split := container.NewHSplit(cameraList, container.NewVScroll(exploreOutput))
		split.Offset = 0.38

		tabExplore := container.NewPadded(container.NewBorder(
			exploreTop,
			nil, nil, nil,
			split,
		))

		tabs := container.NewAppTabs(
			container.NewTabItem("Konfigurasi", tabConfig),
			container.NewTabItem("Explore Camera", tabExplore),
		)
		tabs.OnSelected = func(ti *container.TabItem) {
			if ti.Text == "Explore Camera" && len(supportedCameras) == 0 {
				loadCameras()
			}
		}

		return container.NewPadded(container.NewBorder(
			container.NewVBox(makeHeading("Camera"), makeHairline()),
			nil, nil, nil,
			tabs,
		))
	}

	buildPrinter := func() fyne.CanvasObject {
		scheme := "http"
		if cfg.UseHTTPS {
			scheme = "https"
		}
		endpointURL := fmt.Sprintf("%s://%s:%s/api/print", scheme, localIP, cfg.SimPort)
		simURL := fmt.Sprintf("%s://%s:%s/print-sim", scheme, localIP, cfg.SimPort)

		statusLbl := widget.NewLabel("")
		statusLbl.Wrapping = fyne.TextWrapWord
		updateStatus := func() {
			if cfg.EnablePrint {
				mode := "Active"
				if cfg.PrintDryRun {
					mode = "Dry run"
				}
				statusLbl.SetText(fmt.Sprintf("%s (Direct LAN / SSE)\nEndpoint : %s\nPrint Sim: %s", mode, endpointURL, simURL))
			} else {
				statusLbl.SetText("Off — aktifkan checkbox di atas untuk cetak otomatis via Direct LAN / SSE.")
			}
		}
		updateStatus()

		enableCheck := widget.NewCheck("Enable Printer Agent (auto-print Direct LAN / SSE)", func(checked bool) {
			cfg.EnablePrint = checked
			saveCfg()
			updateStatus()
			if checked {
				bus.Log("printer", levelInfo, "Printer agent enabled (Direct LAN / SSE)")
			} else {
				bus.Log("printer", levelInfo, "Printer agent disabled")
			}
		})
		enableCheck.SetChecked(cfg.EnablePrint)

		dryRunCheck := widget.NewCheck("Dry run (simulasi cetak tanpa mengirim ke printer fisik)", func(checked bool) {
			cfg.PrintDryRun = checked
			saveCfg()
			updateStatus()
		})
		dryRunCheck.SetChecked(cfg.PrintDryRun)

		printerEntry := widget.NewEntry()
		printerEntry.SetPlaceHolder("EPSON L3250 Series")
		printerEntry.SetText(cfg.PrinterName)
		printerEntry.OnChanged = func(val string) {
			cfg.PrinterName = strings.TrimSpace(val)
			saveCfg()
		}

		return container.NewPadded(container.NewVBox(
			makeHeading("Printer"),
			makeHairline(),
			enableCheck,
			dryRunCheck,
			container.NewVBox(makeMuted("Default printer"), printerEntry),
			makeHairline(),
			statusLbl,
		))
	}

	buildLogs := func() fyne.CanvasObject {
		copyLogsBtn := widget.NewButton("Copy", func() {
			w.Clipboard().SetContent(logsPlainText)
			bus.Log("ui", levelInfo, "Logs copied to clipboard")
		})
		clearBtn := widget.NewButton("Clear", func() {
			bus.ClearLogs()
			refreshData()
		})
		header := container.NewHBox(makeHeading("Logs"), layout.NewSpacer(), copyLogsBtn, clearBtn)
		scroll := container.NewVScroll(logsBox)
		return container.NewPadded(container.NewBorder(
			container.NewVBox(header, makeHairline()),
			nil, nil, nil,
			scroll,
		))
	}

	buildSettings := func() fyne.CanvasObject {
		serverText := cfg.ServerURL
		if serverText == "" {
			serverText = "Local only"
		}

		httpsCheck := widget.NewCheck("Use HTTPS (aktif setelah restart)", func(checked bool) {
			cfg.UseHTTPS = checked
			saveCfg()
			bus.Log("settings", levelInfo, fmt.Sprintf("HTTPS set to %v (restart to apply)", checked))
		})
		httpsCheck.SetChecked(cfg.UseHTTPS)

		portEntry := widget.NewEntry()
		portEntry.SetPlaceHolder("8088")
		portEntry.SetText(cfg.SimPort)
		portEntry.OnChanged = func(val string) {
			cfg.SimPort = strings.TrimSpace(val)
			saveCfg()
		}

		certEntry := widget.NewEntry()
		certEntry.SetPlaceHolder("./cert.pem")
		certEntry.SetText(cfg.TLSCert)
		certEntry.OnChanged = func(val string) {
			cfg.TLSCert = strings.TrimSpace(val)
			saveCfg()
		}
		browseCertBtn := widget.NewButton("Browse...", func() {
			dialog.NewFileOpen(func(r fyne.URIReadCloser, err error) {
				if err != nil || r == nil {
					return
				}
				path := r.URI().Path()
				r.Close()
				cfg.TLSCert = path
				certEntry.SetText(path)
				bus.Log("settings", levelInfo, fmt.Sprintf("TLS cert set to %s (restart to apply)", path))
			}, w).Show()
		})

		keyEntry := widget.NewEntry()
		keyEntry.SetPlaceHolder("./key.pem")
		keyEntry.SetText(cfg.TLSKey)
		keyEntry.OnChanged = func(val string) {
			cfg.TLSKey = strings.TrimSpace(val)
			saveCfg()
		}
		browseKeyBtn := widget.NewButton("Browse...", func() {
			dialog.NewFileOpen(func(r fyne.URIReadCloser, err error) {
				if err != nil || r == nil {
					return
				}
				path := r.URI().Path()
				r.Close()
				cfg.TLSKey = path
				keyEntry.SetText(path)
				bus.Log("settings", levelInfo, fmt.Sprintf("TLS key set to %s (restart to apply)", path))
			}, w).Show()
		})

		updateStatus := widget.NewLabel(fmt.Sprintf("Release channel: %s", releaseTag))
		updateStatus.Wrapping = fyne.TextWrapWord

		var updateBtn *widget.Button
		updateBtn = widget.NewButton("Check & Install Update", func() {
			updateBtn.Disable()
			updateStatus.SetText("Mengecek dan mengunduh update dari GitHub Release...")
			go func() {
				err := runSelfUpdate()
				fyne.Do(func() {
					updateBtn.Enable()
					if err != nil {
						updateStatus.SetText(fmt.Sprintf("Update gagal: %v", err))
						bus.Log("updater", levelError, err.Error())
					} else {
						updateStatus.SetText("Update berhasil dipasang. Silakan restart agent.")
						bus.Log("updater", levelInfo, "Update berhasil dipasang")
					}
				})
			}()
		})

		watchSettingsEntry := widget.NewEntry()
		watchSettingsEntry.SetPlaceHolder("./tether-inbox")
		watchSettingsEntry.SetText(cfg.WatchDir)
		watchSettingsEntry.OnChanged = func(val string) {
			cfg.WatchDir = strings.TrimSpace(val)
			saveCfg()
		}
		browseWatchSettingsBtn := widget.NewButton("Browse...", func() {
			dialog.NewFolderOpen(func(uri fyne.ListableURI, err error) {
				if err != nil || uri == nil {
					return
				}
				path := uri.Path()
				cfg.WatchDir = path
				watchSettingsEntry.SetText(path)
				saveCfg()
				bus.Log("settings", levelInfo, fmt.Sprintf("Watch folder changed to %s", path))
			}, w).Show()
		})

		gphotoEntry := widget.NewEntry()
		gphotoEntry.SetPlaceHolder("/usr/bin/gphoto2 (kosongkan untuk auto-detect)")
		gphotoEntry.SetText(cfg.Gphoto2Path)
		gphotoEntry.OnChanged = func(val string) {
			cfg.Gphoto2Path = strings.TrimSpace(val)
			saveCfg()
		}
		browseGphotoBtn := widget.NewButton("Browse...", func() {
			dialog.NewFileOpen(func(r fyne.URIReadCloser, err error) {
				if err != nil || r == nil {
					return
				}
				path := r.URI().Path()
				r.Close()
				cfg.Gphoto2Path = path
				gphotoEntry.SetText(path)
				saveCfg()
				bus.Log("settings", levelInfo, fmt.Sprintf("gphoto2 path set to %s", path))
			}, w).Show()
		})

		certStatus := makeMuted("")
		regenCertBtn := widget.NewButton("Regenerate Cert", func() {
			certPath := strings.TrimSpace(certEntry.Text)
			keyPath := strings.TrimSpace(keyEntry.Text)
			if certPath == "" {
				certPath = "./cert.pem"
			}
			if keyPath == "" {
				keyPath = "./key.pem"
			}
			_ = os.Remove(certPath)
			_ = os.Remove(keyPath)
			if err := ensureSelfSignedCert(certPath, keyPath, localIP); err != nil {
				certStatus.Text = fmt.Sprintf("Gagal regenerate cert: %v", err)
				certStatus.Refresh()
				bus.Log("settings", levelError, fmt.Sprintf("regenerate cert failed: %v", err))
				return
			}
			cfg.TLSCert = certPath
			cfg.TLSKey = keyPath
			saveCfg()
			certEntry.SetText(certPath)
			keyEntry.SetText(keyPath)
			certStatus.Text = "Cert baru berhasil dibuat. Klik Apply & Restart untuk memakai."
			certStatus.Refresh()
			bus.Log("settings", levelInfo, fmt.Sprintf("Self-signed cert regenerated (%s)", certPath))
		})

		applyRestartBtn := widget.NewButton("Apply & Restart", func() {
			cfg.UseHTTPS = httpsCheck.Checked
			cfg.SimPort = strings.TrimSpace(portEntry.Text)
			cfg.TLSCert = strings.TrimSpace(certEntry.Text)
			cfg.TLSKey = strings.TrimSpace(keyEntry.Text)
			cfg.WatchDir = strings.TrimSpace(watchSettingsEntry.Text)
			saveCfg()

			exe, err := os.Executable()
			if err != nil {
				bus.Log("settings", levelError, fmt.Sprintf("gagal deteksi executable untuk restart: %v", err))
				return
			}
			args := []string{
				"-gui=true",
				fmt.Sprintf("-https=%v", cfg.UseHTTPS),
				"-sim-port", cfg.SimPort,
				"-cert", cfg.TLSCert,
				"-key-file", cfg.TLSKey,
				"-watch", cfg.WatchDir,
				"-camera-mode", cfg.CameraMode,
			}
			if cfg.CameraIP != "" {
				args = append(args, "-camera-ip", cfg.CameraIP)
			}
			if cfg.EnablePrint {
				args = append(args, "-print")
			}
			if cfg.PrintDryRun {
				args = append(args, "-print-dry-run")
			}
			if cfg.PrinterName != "" {
				args = append(args, "-printer", cfg.PrinterName)
			}
			if cfg.ServerURL != "" {
				args = append(args, "-server", cfg.ServerURL)
			}

			cmd := exec.Command(exe, args...)
			if err := cmd.Start(); err != nil {
				bus.Log("settings", levelError, fmt.Sprintf("gagal restart app: %v", err))
				return
			}
			a.Quit()
		})
		applyRestartBtn.Importance = widget.HighImportance

		body := container.NewVBox(
			makeHeading("Settings"),
			makeHairline(),
			makeLedgerRow("Server URL", serverText, fmt.Sprintf("Event: %s", cfg.EventID)),
			container.NewVBox(
				makeMuted(fmt.Sprintf("Watch folder (poll: %s)", cfg.PollInterval)),
				container.NewBorder(nil, nil, nil, browseWatchSettingsBtn, watchSettingsEntry),
			),
			container.NewVBox(
				makeMuted("gphoto2 binary path"),
				container.NewBorder(nil, nil, nil, browseGphotoBtn, gphotoEntry),
			),
			makeHairline(),
			makeMuted("Simulator & TLS"),
			httpsCheck,
			container.NewVBox(makeMuted("Simulator Port"), portEntry),
			container.NewVBox(
				makeMuted("TLS Cert (.pem)"),
				container.NewBorder(nil, nil, nil, browseCertBtn, certEntry),
			),
			container.NewVBox(
				makeMuted("TLS Key (.pem)"),
				container.NewBorder(nil, nil, nil, browseKeyBtn, keyEntry),
			),
			container.NewHBox(applyRestartBtn, regenCertBtn),
			certStatus,
			makeHairline(),
			makeMuted("Update"),
			updateStatus,
			container.NewHBox(updateBtn),
		)

		return container.NewPadded(container.NewVScroll(body))
	}

	content := container.NewStack(buildDashboard())
	navButtons := make(map[guiPage]*widget.Button, 5)

	updateNavActive := func(active guiPage) {
		for p, b := range navButtons {
			if p == active {
				b.Importance = widget.HighImportance
			} else {
				b.Importance = widget.LowImportance
			}
			b.Refresh()
		}
	}

	setPage := func(p guiPage) {
		activePage = p
		switch p {
		case pageDashboard:
			content.Objects = []fyne.CanvasObject{buildDashboard()}
		case pageCamera:
			content.Objects = []fyne.CanvasObject{buildCamera()}
		case pagePrinter:
			content.Objects = []fyne.CanvasObject{buildPrinter()}
		case pageLogs:
			content.Objects = []fyne.CanvasObject{buildLogs()}
		case pageSettings:
			content.Objects = []fyne.CanvasObject{buildSettings()}
		}
		content.Refresh()
		updateNavActive(p)
		_ = activePage
	}

	navBtn := func(label string, icon fyne.Resource, p guiPage) *widget.Button {
		b := widget.NewButtonWithIcon(label, icon, func() { setPage(p) })
		b.Alignment = widget.ButtonAlignLeading
		b.Importance = widget.LowImportance
		navButtons[p] = b
		return b
	}

	dot := canvas.NewCircle(colorLive)
	dotWrap := container.NewGridWrap(fyne.NewSize(8, 8), dot)
	statusFooter := container.NewHBox(dotWrap, makeMuted("Agent online"))

	brandIcon := canvas.NewImageFromResource(appIconRes)
	brandIcon.FillMode = canvas.ImageFillContain
	brandIcon.SetMinSize(fyne.NewSize(24, 24))
	brandTitle := canvas.NewText("Photobooth Agent", colorInk)
	brandTitle.TextSize = 14
	brandTitle.TextStyle = fyne.TextStyle{Bold: true}
	brandHeader := container.NewHBox(brandIcon, brandTitle)

	railContent := container.NewBorder(
		container.NewVBox(
			brandHeader,
			makeHairline(),
			navBtn("Dashboard", theme.HomeIcon(), pageDashboard),
			navBtn("Camera", theme.MediaPhotoIcon(), pageCamera),
			navBtn("Printer", theme.DocumentPrintIcon(), pagePrinter),
			navBtn("Logs", theme.ListIcon(), pageLogs),
			navBtn("Settings", theme.SettingsIcon(), pageSettings),
		),
		container.NewVBox(
			makeHairline(),
			statusFooter,
		),
		nil, nil, nil,
	)

	railBg := canvas.NewRectangle(colorRail)
	rail := container.NewStack(
		railBg,
		container.NewPadded(railContent),
	)

	setPage(initialPage)
	root := container.NewBorder(nil, nil, rail, nil, content)
	w.SetContent(root)

	if strings.TrimSpace(cfg.HomeDir) == "" {
		defaultHome := "./photobooth-home"
		if uh, err := os.UserHomeDir(); err == nil && uh != "" {
			defaultHome = filepath.Join(uh, "Pictures", "Photobooth")
		}
		homeEntry := widget.NewEntry()
		homeEntry.SetText(defaultHome)
		errLbl := makeMuted("Folder ini digunakan untuk watch folder (tether-inbox) dan sertifikat TLS (cert.pem / key.pem).")

		var modal *dialog.CustomDialog
		browseHomeBtn := widget.NewButton("Browse...", func() {
			dialog.NewFolderOpen(func(uri fyne.ListableURI, err error) {
				if err != nil || uri == nil {
					return
				}
				homeEntry.SetText(uri.Path())
			}, w).Show()
		})
		saveHomeBtn := widget.NewButton("Simpan & Lanjutkan", func() {
			dir := strings.TrimSpace(homeEntry.Text)
			if dir == "" {
				errLbl.Text = "Home dir wajib diisi."
				errLbl.Refresh()
				return
			}
			watchDir := filepath.Join(dir, "tether-inbox")
			if err := os.MkdirAll(watchDir, 0o755); err != nil {
				errLbl.Text = fmt.Sprintf("Gagal membuat folder: %v", err)
				errLbl.Refresh()
				return
			}
			cfg.HomeDir = dir
			cfg.WatchDir = watchDir
			cfg.TLSCert = filepath.Join(dir, "cert.pem")
			cfg.TLSKey = filepath.Join(dir, "key.pem")
			saveCfg()
			bus.Log("config", levelInfo, fmt.Sprintf("Home dir saved: %s", dir))
			modal.Hide()
			setPage(initialPage)
		})
		saveHomeBtn.Importance = widget.HighImportance

		modalBody := container.NewVBox(
			errLbl,
			container.NewBorder(nil, nil, nil, browseHomeBtn, homeEntry),
			container.NewHBox(layout.NewSpacer(), saveHomeBtn),
		)
		modal = dialog.NewCustomWithoutButtons("Pilih Photobooth Home Dir", modalBody, w)
		modal.Resize(fyne.NewSize(560, 180))
		modal.Show()
	}

	w.ShowAndRun()
	return nil
}
