//go:build gui

package main

import (
	"fmt"
	"strings"

	"fyne.io/fyne/v2"
	"fyne.io/fyne/v2/app"
	"fyne.io/fyne/v2/canvas"
	"fyne.io/fyne/v2/container"
	"fyne.io/fyne/v2/layout"
	"fyne.io/fyne/v2/theme"
	"fyne.io/fyne/v2/widget"
)

const guiDefaultEnabled = true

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
	a := app.NewWithID("com.photobooth.agent")
	a.Settings().SetTheme(&darkroomTheme{})

	w := a.NewWindow("Photobooth Agent")
	w.Resize(fyne.NewSize(980, 620))

	if onStart != nil {
		onStart(cfg)
	}

	activePage := pageDashboard

	// Live widgets updated from EventBus
	activityLabel := widget.NewLabel("Waiting for activity...")
	activityLabel.Wrapping = fyne.TextWrapWord

	statsSummary := widget.NewLabel("0 shots · 0 uploaded · 0 printed")
	statsSummary.TextStyle = fyne.TextStyle{Monospace: false}

	logsText := widget.NewLabel("")
	logsText.Wrapping = fyne.TextWrapWord

	refreshData := func() {
		entries, stats := bus.Snapshot()
		statsSummary.SetText(fmt.Sprintf("%d shots · %d uploaded · %d failed · %d printed",
			stats.Shots, stats.Uploaded, stats.Failed, stats.Printed))

		// Recent 3 lines for Dashboard ledger
		start := len(entries) - 3
		if start < 0 {
			start = 0
		}
		if len(entries) == 0 {
			activityLabel.SetText("No recent activity yet")
		} else {
			lines := make([]string, 0, 3)
			for i := len(entries) - 1; i >= start; i-- {
				e := entries[i]
				lines = append(lines, fmt.Sprintf("%s  %s", e.Time.Format("15:04"), e.Message))
			}
			activityLabel.SetText(strings.Join(lines, "\n"))
		}

		// Full log buffer for Logs page
		allLines := make([]string, 0, len(entries))
		for _, e := range entries {
			allLines = append(allLines, e.FormatPlain())
		}
		logsText.SetText(strings.Join(allLines, "\n"))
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
		// Left: matte viewfinder placeholder + exposure specs + Test capture
		frameBg := canvas.NewRectangle(colorRail)
		frameBg.SetMinSize(fyne.NewSize(460, 320))
		frameTitle := canvas.NewText("Live viewfinder", colorStone)
		frameTitle.TextSize = 13
		frameTitle.Alignment = fyne.TextAlignCenter
		viewfinder := container.NewStack(
			frameBg,
			container.NewCenter(frameTitle),
		)

		camMode := strings.ToUpper(cfg.CameraMode)
		if camMode == "" {
			camMode = "FTP"
		}
		specText := fmt.Sprintf("Mode: %s  ·  Port: %s  ·  Local IP: %s", camMode, cfg.SimPort, localIP)
		captureBtn := widget.NewButton("Test capture", func() {
			if onSimTest != nil {
				onSimTest()
				bus.Log("camera", levelInfo, "Manual test capture triggered")
			}
		})

		left := container.NewVBox(
			makeHeading("Dashboard"),
			container.NewPadded(viewfinder),
			container.NewHBox(makeMuted(specText), layout.NewSpacer(), captureBtn),
			statsSummary,
		)

		// Right: hairline-separated ledger (Server, Printer, Activity)
		serverHost := cfg.ServerURL
		if serverHost == "" {
			serverHost = "Local only"
		}
		printerName := cfg.PrinterName
		printerState := "Disabled"
		if cfg.EnablePrint {
			printerState = "Ready"
			if cfg.PrintDryRun {
				printerState = "Dry run"
			}
		}

		right := container.NewVBox(
			makeLedgerRow("Server", serverHost, fmt.Sprintf("Event: %s", cfg.EventID)),
			makeHairline(),
			makeLedgerRow("Printer", printerName, printerState),
			makeHairline(),
			container.NewVBox(
				makeMuted("Activity"),
				activityLabel,
			),
		)

		return container.NewPadded(container.NewHSplit(left, right))
	}

	buildCamera := func() fyne.CanvasObject {
		gphotoPath, _ := resolveGphoto2Path()
		modeSelect := widget.NewSelect([]string{"ftp", "ptpip", "hybrid"}, func(val string) {
			cfg.CameraMode = val
			bus.Log("camera", levelInfo, fmt.Sprintf("Camera mode changed to %s", val))
		})
		if cfg.CameraMode == "" {
			modeSelect.SetSelected("ftp")
		} else {
			modeSelect.SetSelected(strings.ToLower(cfg.CameraMode))
		}

		ipEntry := widget.NewEntry()
		ipEntry.SetPlaceHolder("192.168.1.50 (untuk PTP/IP atau hybrid)")
		ipEntry.SetText(cfg.CameraIP)
		ipEntry.OnChanged = func(val string) {
			cfg.CameraIP = strings.TrimSpace(val)
		}

		gphotoOutput := widget.NewLabel("Belum ada perintah gphoto2 dijalankan.")
		gphotoOutput.Wrapping = fyne.TextWrapWord
		gphotoStatus := makeMuted(fmt.Sprintf("gphoto2: %s", gphotoPath))
		if gphotoPath == "" {
			gphotoStatus = makeMuted("gphoto2: tidak ditemukan di bin/ atau PATH")
		}

		runAction := func(action string, args ...string) {
			gphotoOutput.SetText(fmt.Sprintf("Menjalankan gphoto2 %s...", strings.Join(args, " ")))
			go func() {
				res := runGphotoCommand(gphotoPath, action, args...)
				fyne.Do(func() {
					if res.Err != nil {
						if res.Output != "" {
							gphotoOutput.SetText(fmt.Sprintf("Error: %v\n\n%s", res.Err, res.Output))
						} else {
							gphotoOutput.SetText(fmt.Sprintf("Error: %v", res.Err))
						}
						bus.Log("gphoto2", levelError, fmt.Sprintf("%s failed: %v", action, res.Err))
						return
					}
					if res.Output == "" {
						gphotoOutput.SetText("(tidak ada output)")
					} else {
						gphotoOutput.SetText(res.Output)
					}
					bus.Log("gphoto2", levelInfo, fmt.Sprintf("%s ok (%s)", action, res.Duration.Round(10*1e6)))
				})
			}()
		}

		detectBtn := widget.NewButton("Auto Detect", func() { runAction("auto-detect", "--auto-detect") })
		abilitiesBtn := widget.NewButton("Abilities", func() { runAction("abilities", "--abilities") })
		summaryBtn := widget.NewButton("Summary", func() { runAction("summary", "--summary") })
		captureBtn := widget.NewButton("Test capture", func() {
			if onSimTest != nil {
				onSimTest()
				bus.Log("camera", levelInfo, "Manual test capture triggered")
			}
		})

		controls := container.NewVBox(
			makeHeading("Camera"),
			makeHairline(),
			container.NewGridWithColumns(2,
				container.NewVBox(makeMuted("Camera mode"), modeSelect),
				container.NewVBox(makeMuted("Camera IP (Wi-Fi PTP/IP)"), ipEntry),
			),
			makeLedgerRow("Watch folder", cfg.WatchDir, fmt.Sprintf("Poll: %s", cfg.PollInterval)),
			container.NewHBox(captureBtn),
			makeHairline(),
			makeMuted("gphoto2 tools & abilities"),
			gphotoStatus,
			container.NewHBox(detectBtn, abilitiesBtn, summaryBtn),
		)

		return container.NewPadded(container.NewBorder(
			controls,
			nil, nil, nil,
			container.NewVScroll(gphotoOutput),
		))
	}

	buildPrinter := func() fyne.CanvasObject {
		state := "Disabled"
		if cfg.EnablePrint {
			state = "Enabled"
		}
		return container.NewPadded(container.NewVBox(
			makeHeading("Printer"),
			makeHairline(),
			makeLedgerRow("Default printer", cfg.PrinterName, state),
			makeLedgerRow("WebSocket", cfg.PrintWSURL, fmt.Sprintf("Dry run: %v", cfg.PrintDryRun)),
		))
	}

	buildLogs := func() fyne.CanvasObject {
		clearBtn := widget.NewButton("Clear", func() {
			bus.ClearLogs()
			refreshData()
		})
		header := container.NewHBox(makeHeading("Logs"), layout.NewSpacer(), clearBtn)
		scroll := container.NewVScroll(logsText)
		return container.NewPadded(container.NewBorder(
			container.NewVBox(header, makeHairline()),
			nil, nil, nil,
			scroll,
		))
	}

	buildSettings := func() fyne.CanvasObject {
		scheme := "HTTP"
		if cfg.UseHTTPS {
			scheme = "HTTPS"
		}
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

		return container.NewPadded(container.NewVBox(
			makeHeading("Settings"),
			makeHairline(),
			makeLedgerRow("Server URL", cfg.ServerURL, fmt.Sprintf("Event: %s", cfg.EventID)),
			makeLedgerRow("Simulator", fmt.Sprintf("%s · %s:%s", scheme, localIP, cfg.SimPort), fmt.Sprintf("Cert: %s", cfg.TLSCert)),
			makeLedgerRow("Watch folder", cfg.WatchDir, fmt.Sprintf("Poll interval: %s", cfg.PollInterval)),
			makeHairline(),
			makeMuted("Update"),
			updateStatus,
			container.NewHBox(updateBtn),
		))
	}

	content := container.NewStack(buildDashboard())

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
		_ = activePage
	}

	navBtn := func(label string, icon fyne.Resource, p guiPage) *widget.Button {
		b := widget.NewButtonWithIcon(label, icon, func() { setPage(p) })
		b.Alignment = widget.ButtonAlignLeading
		b.Importance = widget.LowImportance
		return b
	}

	dot := canvas.NewCircle(colorLive)
	dotWrap := container.NewGridWrap(fyne.NewSize(8, 8), dot)
	statusFooter := container.NewHBox(dotWrap, makeMuted("Agent online"))

	railContent := container.NewBorder(
		container.NewVBox(
			canvas.NewText("Photobooth", colorInk),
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
	w.ShowAndRun()
	return nil
}
