//go:build gui

package fyneui

import (
	"fmt"
	"image/color"
	"strings"
	"time"

	"fyne.io/fyne/v2"
	"fyne.io/fyne/v2/canvas"
	"fyne.io/fyne/v2/container"
	"fyne.io/fyne/v2/dialog"
	"fyne.io/fyne/v2/layout"
	"fyne.io/fyne/v2/widget"

	"photobooth-camera-agent/internal/camera"
)

func modeHintText(mode string) string {
	switch mode {
	case "ptpip":
		return "Trigger & unduh foto langsung melalui Wi-Fi PTP/IP (gphoto2)."
	case "hybrid":
		return "Trigger via PTP/IP (gphoto2), foto dikirim otomatis lewat FTP Wi-Fi."
	default:
		return "Kamera mengirim foto otomatis ke server FTP lokal (port 2121)."
	}
}

func (u *appUI) buildCameraPage() fyne.CanvasObject {
	modeHint := makeMuted(modeHintText(u.cfg.CameraMode))
	modeRadio := widget.NewRadioGroup([]string{"ftp", "ptpip", "hybrid"}, func(val string) {
		if val == "" {
			return
		}
		u.cfg.CameraMode = val
		modeHint.Text = modeHintText(val)
		modeHint.Refresh()
		u.saveCfg()
		if u.cb.OnCameraModeChange != nil {
			u.cb.OnCameraModeChange(val)
		}
	})
	modeRadio.Horizontal = true
	modeRadio.SetSelected(u.cfg.CameraMode)

	ipEntry := widget.NewEntry()
	ipEntry.SetText(u.cfg.CameraIP)
	ipEntry.SetPlaceHolder("192.168.1.50")

	watchEntry := widget.NewEntry()
	watchEntry.SetText(u.cfg.WatchDir)
	watchBrowse := widget.NewButton("Browse...", func() {
		dialog.ShowFolderOpen(func(uri fyne.ListableURI, err error) {
			if err == nil && uri != nil {
				watchEntry.SetText(uri.Path())
			}
		}, u.win)
	})

	var refreshDaemon func()
	var refreshHistory func()
	addCameraHistory := func(ip string) {
		ip = strings.TrimSpace(ip)
		if ip == "" {
			return
		}
		next := []string{ip}
		for _, h := range u.cfg.CameraHistory {
			if h != ip && len(next) < 5 {
				next = append(next, h)
			}
		}
		u.cfg.CameraHistory = next
		u.saveCfg()
		if refreshHistory != nil {
			refreshHistory()
		}
	}

	saveStatus := makeMuted("")
	var testIPBtn *widget.Button
	testIPBtn = widget.NewButton("Uji Koneksi", func() {
		ip := strings.TrimSpace(ipEntry.Text)
		if ip == "" {
			saveStatus.Text = "Isi IP Kamera terlebih dahulu."
			saveStatus.Refresh()
			return
		}
		gp := strings.TrimSpace(u.cfg.Gphoto2Path)
		if gp == "" {
			gp, _ = camera.ResolveGphoto2Path()
		}
		if gp == "" {
			saveStatus.Text = "gphoto2 tidak ditemukan."
			saveStatus.Refresh()
			return
		}
		testIPBtn.Disable()
		testIPBtn.SetText("Menguji...")
		saveStatus.Text = "Menguji koneksi ke " + ip + "..."
		saveStatus.Refresh()

		go func() {
			res := camera.RunGphotoCommand(gp, "summary", "--port=ptpip:"+ip, "--summary")
			if res.Err != nil {
				fyne.Do(func() {
					saveStatus.Text = "Gagal terhubung ke " + ip
					saveStatus.Refresh()
					testIPBtn.SetText("Uji Koneksi")
					testIPBtn.Enable()
				})
				return
			}
			daemonErr := camera.EnsureGphotoDaemon(ip)
			fyne.Do(func() {
				addCameraHistory(ip)
				if daemonErr != nil {
					saveStatus.Text = fmt.Sprintf("Terhubung, gagal start daemon: %v", daemonErr)
				} else {
					saveStatus.Text = "Terhubung — daemon aktif."
				}
				saveStatus.Refresh()
				testIPBtn.SetText("Uji Koneksi")
				testIPBtn.Enable()
			})
			if daemonErr == nil && refreshDaemon != nil {
				time.Sleep(350 * time.Millisecond)
				refreshDaemon()
			}
		}()
	})

	saveCamBtn := widget.NewButton("Simpan Kamera", func() {
		u.cfg.CameraIP = strings.TrimSpace(ipEntry.Text)
		newDir := strings.TrimSpace(watchEntry.Text)
		if newDir != "" && newDir != u.cfg.WatchDir {
			u.cfg.WatchDir = newDir
			if u.cb.OnWatchDirChange != nil {
				u.cb.OnWatchDirChange(newDir)
			}
		}
		u.saveCfg()
		saveStatus.Text = "Tersimpan."
		saveStatus.Refresh()
	})
	saveCamBtn.Importance = widget.HighImportance

	leftCol := container.NewVBox(
		makeMuted("Mode Kamera"),
		modeRadio,
		modeHint,
		makeHairline(),
		makeMuted("IP Kamera (PTP/IP)"),
		container.NewBorder(nil, nil, nil, testIPBtn, ipEntry),
		makeMuted("Watch Dir (Inbox Foto)"),
		container.NewBorder(nil, nil, nil, watchBrowse, watchEntry),
		container.NewHBox(layout.NewSpacer(), saveStatus, saveCamBtn),
	)
	daemonStatusText := makeMuted("Memeriksa status daemon...")
	stopDaemonBtn := widget.NewButton("Stop Daemon", func() {
		camera.StopGphotoDaemon()
		refreshDaemon()
	})
	refreshDaemon = func() {
		go func() {
			st := camera.GetGphotoDaemonStatus()
			fyne.Do(func() {
				if !st.Running {
					daemonStatusText.Text = "Tidak aktif"
					stopDaemonBtn.Disable()
				} else if st.Connected {
					daemonStatusText.Text = fmt.Sprintf("Aktif — terhubung ke %s", st.IP)
					stopDaemonBtn.Enable()
				} else if st.LastError != "" {
					daemonStatusText.Text = fmt.Sprintf("Aktif (error: %s)", st.LastError)
					stopDaemonBtn.Enable()
				} else {
					daemonStatusText.Text = "Aktif — menunggu koneksi"
					stopDaemonBtn.Enable()
				}
				daemonStatusText.Refresh()
			})
		}()
	}
	refreshDaemon()

	historyBox := container.NewVBox()
	refreshHistory = func() {
		if len(u.cfg.CameraHistory) == 0 {
			historyBox.Objects = []fyne.CanvasObject{makeMuted("Belum ada riwayat kamera.")}
			historyBox.Refresh()
			return
		}
		rows := make([]fyne.CanvasObject, 0, len(u.cfg.CameraHistory))
		for _, ip := range u.cfg.CameraHistory {
			addr := ip
			lbl := widget.NewLabel(addr)
			reconnectBtn := widget.NewButton("Reconnect", func() {
				ipEntry.SetText(addr)
				saveStatus.Text = "Menghubungkan ulang ke " + addr + "..."
				saveStatus.Refresh()
				go func() {
					err := camera.EnsureGphotoDaemon(addr)
					fyne.Do(func() {
						if err != nil {
							saveStatus.Text = fmt.Sprintf("Gagal reconnect: %v", err)
						} else {
							saveStatus.Text = "Terhubung — daemon aktif."
						}
						saveStatus.Refresh()
					})
					if err == nil {
						time.Sleep(350 * time.Millisecond)
					}
					refreshDaemon()
				}()
			})
			forgotBtn := widget.NewButton("Forgot", func() {
				next := make([]string, 0, len(u.cfg.CameraHistory))
				for _, h := range u.cfg.CameraHistory {
					if h != addr {
						next = append(next, h)
					}
				}
				u.cfg.CameraHistory = next
				u.saveCfg()
				refreshHistory()
			})
			forgotBtn.Importance = widget.LowImportance
			rows = append(rows, container.NewBorder(nil, nil, nil, container.NewHBox(reconnectBtn, forgotBtn), lbl))
		}
		historyBox.Objects = rows
		historyBox.Refresh()
	}
	refreshHistory()

	rightCol := container.NewVBox(
		makeMuted("Status Daemon (gphoto-daemon)"),
		container.NewHBox(daemonStatusText, layout.NewSpacer(), stopDaemonBtn),
		makeHairline(),
		makeMuted("History IP Kamera"),
		historyBox,
	)
	configTab := container.NewVScroll(
		container.NewGridWithColumns(2, leftCol, rightCol),
	)

	resolveGphoto := func() string {
		if strings.TrimSpace(u.cfg.Gphoto2Path) != "" {
			return u.cfg.Gphoto2Path
		}
		p, _ := camera.ResolveGphoto2Path()
		return p
	}

	var allCameras []string
	var filteredCameras []string
	var selectedCamera string
	var selectedPort string

	detailTitle := makeHeading("Pilih Kamera")
	detailTitle.TextSize = 15
	detailStatus := makeMuted("Pilih kamera dari daftar di kiri atau klik Auto Detect.")
	detailOutput := newSelectableText("", true)

	loadCameraDetail := func(camName, port string) {
		selectedCamera = camName
		selectedPort = port
		detailTitle.Text = camName
		detailTitle.Refresh()
		detailStatus.Text = "Memuat abilities & summary..."
		detailStatus.Refresh()
		setSelectableText(detailOutput, "")

		go func() {
			gp := resolveGphoto()
			var parts []string
			if port != "" {
				sum := camera.RunGphotoCommand(gp, "summary", "--port="+port, "--summary")
				if sum.Err != nil {
					parts = append(parts, fmt.Sprintf("[Summary Error]\n%v\n%s", sum.Err, sum.Output))
				} else {
					parts = append(parts, "[Summary]\n"+sum.Output)
				}
				ab := camera.RunGphotoCommand(gp, "abilities", "--port="+port, "--abilities")
				if ab.Err != nil {
					parts = append(parts, fmt.Sprintf("[Abilities Error]\n%v\n%s", ab.Err, ab.Output))
				} else {
					parts = append(parts, "[Abilities]\n"+ab.Output)
				}
			} else {
				ab := camera.RunGphotoCommand(gp, "abilities", "--camera="+camName, "--abilities")
				if ab.Err != nil {
					parts = append(parts, fmt.Sprintf("[Abilities Error]\n%v\n%s", ab.Err, ab.Output))
				} else {
					parts = append(parts, "[Abilities]\n"+ab.Output)
				}
			}
			out := strings.Join(parts, "\n\n")
			fyne.Do(func() {
				detailStatus.Text = "Selesai"
				detailStatus.Refresh()
				setSelectableText(detailOutput, out)
			})
		}()
	}

	camList := widget.NewList(
		func() int { return len(filteredCameras) },
		func() fyne.CanvasObject { return widget.NewLabel("camera name") },
		func(id widget.ListItemID, obj fyne.CanvasObject) {
			if id >= 0 && id < len(filteredCameras) {
				obj.(*widget.Label).SetText(filteredCameras[id])
			}
		},
	)
	camList.OnSelected = func(id widget.ListItemID) {
		if id < 0 || id >= len(filteredCameras) {
			return
		}
		name := filteredCameras[id]
		port := ""
		if ip := strings.TrimSpace(ipEntry.Text); ip != "" {
			port = "ptpip:" + ip
		}
		loadCameraDetail(name, port)
	}

	filterEntry := widget.NewEntry()
	filterEntry.SetPlaceHolder("Filter kamera (mis: canon 70d)...")
	applyFilter := func(q string) {
		filteredCameras = camera.FilterCameras(allCameras, q)
		camList.Refresh()
	}
	filterEntry.OnChanged = applyFilter

	selectCameraInList := func(name string) {
		for i, c := range filteredCameras {
			if strings.EqualFold(c, name) || strings.Contains(strings.ToLower(c), strings.ToLower(name)) {
				camList.Select(i)
				return
			}
		}
	}

	runDeviceAction := func(action string, args ...string) {
		detailStatus.Text = "Menjalankan " + action + "..."
		detailStatus.Refresh()
		go func() {
			res := camera.RunGphotoCommand(resolveGphoto(), action, args...)
			fyne.Do(func() {
				if res.Err != nil {
					detailStatus.Text = "Error"
					detailStatus.Refresh()
					setSelectableText(detailOutput, fmt.Sprintf("ERROR: %v\n%s", res.Err, res.Output))
					return
				}
				detailStatus.Text = "Selesai"
				detailStatus.Refresh()
				setSelectableText(detailOutput, res.Output)
			})
		}()
	}

	testConnBtn := widget.NewButton("Uji Koneksi", func() {
		port := selectedPort
		if port == "" {
			if ip := strings.TrimSpace(ipEntry.Text); ip != "" {
				port = "ptpip:" + ip
			}
		}
		if port == "" {
			detailStatus.Text = "Isi IP Kamera atau pilih kamera dari Auto Detect."
			detailStatus.Refresh()
			return
		}
		runDeviceAction("summary", "--port="+port, "--summary")
	})

	testCapBtn := widget.NewButton("Test Capture", func() {
		port := selectedPort
		if port == "" {
			if ip := strings.TrimSpace(ipEntry.Text); ip != "" {
				port = "ptpip:" + ip
			}
		}
		if port == "" {
			detailStatus.Text = "Isi IP Kamera atau pilih kamera dari Auto Detect."
			detailStatus.Refresh()
			return
		}
		runDeviceAction("capture", "--port="+port, "--trigger-capture")
	})

	autoDetectBtn := widget.NewButton("Auto Detect", func() {
		go func() {
			res := camera.RunGphotoCommand(resolveGphoto(), "auto-detect", "--auto-detect")
			fyne.Do(func() {
				var rows []fyne.CanvasObject
				var dlg *dialog.CustomDialog
				if res.Err == nil {
					for _, line := range strings.Split(res.Output, "\n") {
						trimmed := strings.TrimSpace(line)
						if trimmed == "" || strings.HasPrefix(trimmed, "Model") || strings.HasPrefix(trimmed, "---") {
							continue
						}
						fields := strings.Fields(trimmed)
						if len(fields) < 2 {
							continue
						}
						port := fields[len(fields)-1]
						model := strings.TrimSpace(strings.TrimSuffix(trimmed, port))
						m, p := model, port
						btn := widget.NewButton(fmt.Sprintf("%s  (%s)", m, p), func() {
							dlg.Hide()
							selectCameraInList(m)
							loadCameraDetail(m, p)
						})
						btn.Alignment = widget.ButtonAlignLeading
						rows = append(rows, btn)
					}
				}
				var body fyne.CanvasObject
				if len(rows) == 0 {
					msg := "Tidak ada kamera yang terdeteksi oleh gphoto2."
					if res.Err != nil {
						msg = fmt.Sprintf("Error: %v", res.Err)
					}
					body = widget.NewLabel(msg)
				} else {
					body = container.NewVScroll(container.NewVBox(rows...))
				}
				dlg = dialog.NewCustom("Auto Detect Kamera (gphoto2)", "Tutup", container.NewGridWrap(fyne.NewSize(460, 220), body), u.win)
				dlg.Show()
			})
		}()
	})
	autoDetectBtn.Importance = widget.HighImportance

	leftTitle := makeHeading("Supported Camera (gphoto2)")
	leftTitle.TextSize = 15
	leftStatus := makeMuted("Memuat daftar kamera...")

	// Load supported cameras list automatically without a button.
	go func() {
		res := camera.RunGphotoCommand(resolveGphoto(), "list-cameras", "--list-cameras")
		if res.Err != nil || len(res.Cameras) == 0 {
			fyne.Do(func() {
				leftStatus.Text = "gphoto2 tidak tersedia / gagal memuat."
				leftStatus.Refresh()
			})
			return
		}
		fyne.Do(func() {
			allCameras = res.Cameras
			applyFilter(filterEntry.Text)
			leftStatus.Text = fmt.Sprintf("%d kamera ditemukan", len(allCameras))
			leftStatus.Refresh()
			if selectedCamera != "" {
				selectCameraInList(selectedCamera)
			}
		})
	}()

	topBar := container.NewBorder(nil, nil, nil, autoDetectBtn, filterEntry)
	alignSpacer := canvas.NewRectangle(color.Transparent)
	alignSpacer.SetMinSize(fyne.NewSize(0, testConnBtn.MinSize().Height))

	leftHeader := container.NewVBox(
		container.NewHBox(leftTitle, layout.NewSpacer(), alignSpacer),
		leftStatus,
		makeHairline(),
	)
	leftListPane := container.NewBorder(leftHeader, nil, nil, nil, camList)
	detailHeader := container.NewVBox(
		container.NewHBox(detailTitle, layout.NewSpacer(), testConnBtn, testCapBtn),
		detailStatus,
		makeHairline(),
	)
	rightDetail := container.NewBorder(detailHeader, nil, nil, nil, detailOutput)
	split := container.NewHSplit(leftListPane, rightDetail)
	split.SetOffset(0.38)

	exploreTab := container.NewBorder(topBar, nil, nil, nil, split)

	tabs := container.NewAppTabs(
		container.NewTabItem("Konfigurasi", configTab),
		container.NewTabItem("Explore Camera", exploreTab),
	)

	return container.NewBorder(container.NewVBox(makeHeading("Kamera"), makeHairline()), nil, nil, nil, tabs)
}
