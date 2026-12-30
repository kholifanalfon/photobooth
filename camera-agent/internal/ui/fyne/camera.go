//go:build gui

package fyneui

import (
	"fmt"
	"strings"

	"fyne.io/fyne/v2"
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

	saveStatus := makeMuted("")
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

	profileIDs := make([]string, 0, len(camera.SimProfiles))
	for _, p := range camera.SimProfiles {
		profileIDs = append(profileIDs, p.ID)
	}
	profileSelect := widget.NewSelect(profileIDs, func(id string) {
		if u.cb.OnSetSimProfile != nil {
			u.cb.OnSetSimProfile(id)
		}
	})
	if u.cb.GetSimProfile != nil {
		profileSelect.SetSelected(u.cb.GetSimProfile().ID)
	}

	leftCol := container.NewVBox(
		makeMuted("Mode Kamera"),
		modeRadio,
		modeHint,
		makeHairline(),
		makeMuted("IP Kamera (PTP/IP)"),
		ipEntry,
		makeMuted("Watch Dir (Inbox Foto)"),
		container.NewBorder(nil, nil, nil, watchBrowse, watchEntry),
		container.NewHBox(saveCamBtn, saveStatus, layout.NewSpacer()),
	)
	rightCol := container.NewVBox(
		makeMuted("Profil Simulator PTP/IP"),
		profileSelect,
		makeMuted("Digunakan untuk /camera-sim dan simulator TCP port 15740."),
	)
	configTab := container.NewVScroll(container.NewPadded(
		container.NewGridWithColumns(2, container.NewPadded(leftCol), container.NewPadded(rightCol)),
	))

	output := newSelectableText("", true)
	output.SetMinRowsVisible(10)
	var allCameras []string
	filterEntry := widget.NewEntry()
	filterEntry.SetPlaceHolder("Filter kamera (mis: canon 70d)...")
	filterEntry.OnChanged = func(q string) {
		filtered := camera.FilterCameras(allCameras, q)
		setSelectableText(output, strings.Join(filtered, "\n"))
	}

	resolveGphoto := func() string {
		if strings.TrimSpace(u.cfg.Gphoto2Path) != "" {
			return u.cfg.Gphoto2Path
		}
		p, _ := camera.ResolveGphoto2Path()
		return p
	}

	runAction := func(action string, args ...string) {
		setSelectableText(output, "Menjalankan gphoto2...")
		go func() {
			res := camera.RunGphotoCommand(resolveGphoto(), action, args...)
			fyne.Do(func() {
				if res.Err != nil {
					setSelectableText(output, fmt.Sprintf("ERROR: %v\n%s", res.Err, res.Output))
					return
				}
				if action == "list-cameras" && len(res.Cameras) > 0 {
					allCameras = res.Cameras
					setSelectableText(output, strings.Join(camera.FilterCameras(allCameras, filterEntry.Text), "\n"))
					return
				}
				setSelectableText(output, res.Output)
			})
		}()
	}

	exploreTab := container.NewVBox(
		container.NewHBox(
			widget.NewButton("Auto Detect", func() { runAction("auto-detect", "--auto-detect") }),
			widget.NewButton("Uji Koneksi", func() {
				if ip := strings.TrimSpace(ipEntry.Text); ip != "" {
					runAction("summary", "--port=ptpip:"+ip, "--summary")
				}
			}),
			widget.NewButton("Test Capture", func() {
				if ip := strings.TrimSpace(ipEntry.Text); ip != "" {
					runAction("capture", "--port=ptpip:"+ip, "--trigger-capture")
				}
			}),
			widget.NewButton("Load List", func() { runAction("list-cameras", "--list-cameras") }),
		),
		filterEntry,
		output,
	)

	tabs := container.NewAppTabs(
		container.NewTabItem("Konfigurasi", configTab),
		container.NewTabItem("Explore Camera", exploreTab),
	)

	return container.NewBorder(container.NewVBox(makeHeading("Kamera"), makeHairline()), nil, nil, nil, tabs)
}
