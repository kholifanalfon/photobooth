//go:build gui

package fyneui

import (
	"context"
	_ "embed"
	"fmt"
	"image/color"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"fyne.io/fyne/v2"
	"fyne.io/fyne/v2/app"
	"fyne.io/fyne/v2/canvas"
	"fyne.io/fyne/v2/container"
	"fyne.io/fyne/v2/dialog"
	"fyne.io/fyne/v2/layout"
	"fyne.io/fyne/v2/widget"

	"photobooth-camera-agent/internal/camera"
	"photobooth-camera-agent/internal/config"
	"photobooth-camera-agent/internal/events"
	"photobooth-camera-agent/internal/updater"
)

//go:embed icon.png
var appIconBytes []byte

// DefaultEnabled indicates whether the Fyne GUI is compiled into this binary.
const DefaultEnabled = true

// Page identifies a top-level navigation page in the GUI.
type Page int

const (
	PageDashboard Page = iota
	PageCamera
	PagePrinter
	PageLogs
	PageSettings
)

// Callbacks wires GUI actions back into the runtime orchestrator.
type Callbacks struct {
	OnApplyRestart     func(config.Config)
	OnRelaunch         func() error
	OnSimTest          func()
	OnWatchDirChange   func(string)
	OnCameraModeChange func(string)
	GetSimProfile      func() camera.SimProfile
	OnSetSimProfile    func(id string) (camera.SimProfile, bool)
	OnHomeDirSaved     func(config.Config)
}

type appUI struct {
	cfg     *config.Config
	store   config.Store
	localIP string
	bus     *events.Bus
	cb      Callbacks

	fyneApp fyne.App
	win     fyne.Window

	content       *fyne.Container
	railBG        *canvas.Rectangle
	brandText     *canvas.Text
	ipText        *canvas.Text
	versionFooter *canvas.Text
	navBtns       map[Page]*widget.Button
	statShots     *canvas.Text
	statUploaded  *canvas.Text
	statFailed    *canvas.Text
	statPrinted   *canvas.Text
	activityBox   *fyne.Container
	logsBox       *fyne.Container
	logsPlainText *widget.Entry

	pageMu     sync.Mutex
	pageCancel context.CancelFunc
	activePage Page
}

// Run starts the Fyne desktop application shell and blocks until closed.
func Run(cfg *config.Config, store config.Store, localIP string, bus *events.Bus, cb Callbacks, initialPage Page) error {
	a := app.NewWithID("id.photobooth.camera-agent")
	isLight := strings.ToLower(strings.TrimSpace(cfg.Theme)) != "dark"
	if isLight {
		cfg.Theme = "light"
	}
	applyPalette(isLight)
	a.Settings().SetTheme(&darkroomTheme{light: isLight})
	if len(appIconBytes) > 0 {
		a.SetIcon(fyne.NewStaticResource("icon.png", appIconBytes))
	}

	w := a.NewWindow("Photobooth Camera Agent")
	w.Resize(fyne.NewSize(1180, 740))

	u := &appUI{
		cfg:     cfg,
		store:   store,
		localIP: localIP,
		bus:     bus,
		cb:      cb,
		fyneApp: a,
		win:     w,
		navBtns: make(map[Page]*widget.Button),
	}

	u.content = container.NewStack()
	versionFooter := makeMuted(strings.TrimPrefix(updater.ReleaseTag, "photobooth-agent-"))

	brand := canvas.NewText("PHOTOBOOTH AGENT", colorInk)
	brand.TextSize = 12
	brand.TextStyle = fyne.TextStyle{Bold: true}
	ipText := makeMuted(localIP)
	u.brandText = brand
	u.ipText = ipText
	u.versionFooter = versionFooter

	var brandHeader fyne.CanvasObject = container.NewVBox(brand, ipText)
	if len(appIconBytes) > 0 {
		logo := canvas.NewImageFromResource(fyne.NewStaticResource("sidebar-icon.png", appIconBytes))
		logo.FillMode = canvas.ImageFillContain
		logo.SetMinSize(fyne.NewSize(28, 28))
		brandHeader = container.NewHBox(logo, container.NewVBox(brand, ipText))
	}

	navDef := []struct {
		page  Page
		label string
	}{
		{PageDashboard, "Dashboard"},
		{PageCamera, "Kamera"},
		{PagePrinter, "Printer"},
		{PageLogs, "Logs"},
		{PageSettings, "Settings"},
	}

	railItems := []fyne.CanvasObject{
		container.NewPadded(brandHeader),
		makeHairline(),
	}
	for _, item := range navDef {
		p := item.page
		btn := widget.NewButton(item.label, func() { u.setPage(p) })
		btn.Alignment = widget.ButtonAlignLeading
		u.navBtns[p] = btn
		railItems = append(railItems, btn)
	}
	railItems = append(railItems, layout.NewSpacer(), makeHairline(), container.NewPadded(versionFooter))

	railBG := canvas.NewRectangle(colorRail)
	railBG.SetMinSize(fyne.NewSize(196, 0))
	u.railBG = railBG
	rail := container.NewStack(railBG, container.NewVBox(railItems...))

	root := container.NewBorder(nil, nil, rail, nil, container.NewPadded(u.content))

	splashTitle := canvas.NewText("PHOTOBOOTH AGENT", colorInk)
	splashTitle.TextSize = 18
	splashTitle.TextStyle = fyne.TextStyle{Bold: true}
	splashTitle.Alignment = fyne.TextAlignCenter
	splashSub := makeMuted(fmt.Sprintf("Memuat konfigurasi...  ·  %s", strings.TrimPrefix(updater.ReleaseTag, "photobooth-agent-")))
	splashSub.Alignment = fyne.TextAlignCenter
	progress := widget.NewProgressBarInfinite()
	splashItems := []fyne.CanvasObject{}
	if len(appIconBytes) > 0 {
		splashLogo := canvas.NewImageFromResource(fyne.NewStaticResource("splash-icon.png", appIconBytes))
		splashLogo.FillMode = canvas.ImageFillContain
		splashLogo.SetMinSize(fyne.NewSize(64, 64))
		splashItems = append(splashItems, container.NewCenter(splashLogo))
	}
	splashItems = append(splashItems, splashTitle, splashSub, container.NewGridWrap(fyne.NewSize(260, 10), progress))
	splash := container.NewStack(
		canvas.NewRectangle(colorCanvas),
		container.NewCenter(container.NewVBox(splashItems...)),
	)
	w.SetContent(splash)

	w.SetOnClosed(func() {
		u.cancelActivePage()
	})

	if u.bus != nil {
		u.bus.SetSender(func(events.Event) {
			fyne.Do(u.refreshData)
		})
	}

	go func() {
		time.Sleep(650 * time.Millisecond)
		fyne.Do(func() {
			u.setPage(initialPage)
			if strings.TrimSpace(u.cfg.HomeDir) == "" {
				scrim := canvas.NewRectangle(color.NRGBA{R: 0x00, G: 0x00, B: 0x00, A: 0xB8})
				w.SetContent(container.NewStack(root, scrim))
				u.showHomeDirModal(func() {
					w.SetContent(root)
				})
				return
			}
			w.SetContent(root)
		})
	}()

	w.ShowAndRun()
	return nil
}

func (u *appUI) cancelActivePage() {
	u.pageMu.Lock()
	cancel := u.pageCancel
	u.pageCancel = nil
	u.pageMu.Unlock()
	if cancel != nil {
		cancel()
	}
}

func (u *appUI) setPage(p Page) {
	u.cancelActivePage()
	pageCtx, cancel := context.WithCancel(context.Background())
	u.pageMu.Lock()
	u.pageCancel = cancel
	u.activePage = p
	u.pageMu.Unlock()

	for page, btn := range u.navBtns {
		if page == p {
			btn.Importance = widget.HighImportance
		} else {
			btn.Importance = widget.LowImportance
		}
		btn.Refresh()
	}

	var view fyne.CanvasObject
	switch p {
	case PageCamera:
		view = u.buildCameraPage()
	case PagePrinter:
		view = u.buildPrinterPage()
	case PageLogs:
		view = u.buildLogsPage()
	case PageSettings:
		view = u.buildSettingsPage()
	default:
		view = u.buildDashboardPage(pageCtx)
	}
	u.content.Objects = []fyne.CanvasObject{view}
	u.content.Refresh()
	u.refreshData()
}

func (u *appUI) setTheme(mode string) {
	mode = strings.ToLower(strings.TrimSpace(mode))
	if mode != "dark" {
		mode = "light"
	}
	u.cfg.Theme = mode
	isLight := mode == "light"
	applyPalette(isLight)
	u.fyneApp.Settings().SetTheme(&darkroomTheme{light: isLight})
	if u.railBG != nil {
		u.railBG.FillColor = colorRail
		u.railBG.Refresh()
	}
	if u.brandText != nil {
		u.brandText.Color = colorInk
		u.brandText.Refresh()
	}
	if u.ipText != nil {
		u.ipText.Color = colorStone
		u.ipText.Refresh()
	}
	if u.versionFooter != nil {
		u.versionFooter.Color = colorStone
		u.versionFooter.Refresh()
	}
	u.saveCfg()
	u.setPage(u.activePage)
}

func (u *appUI) saveCfg() {
	if u.store == nil {
		return
	}
	if err := u.store.Save(config.ToPersisted(*u.cfg)); err != nil && u.bus != nil {
		u.bus.Log("cfg", events.LevelWarn, fmt.Sprintf("gagal menyimpan config.json: %v", err))
	}
}

func (u *appUI) refreshData() {
	if u.bus == nil {
		return
	}
	logs, stats := u.bus.Snapshot()
	if u.statShots != nil {
		u.statShots.Text = fmt.Sprintf("%d", stats.Shots)
		u.statShots.Refresh()
	}
	if u.statUploaded != nil {
		u.statUploaded.Text = fmt.Sprintf("%d", stats.Uploaded)
		u.statUploaded.Refresh()
	}
	if u.statFailed != nil {
		u.statFailed.Text = fmt.Sprintf("%d", stats.Failed)
		u.statFailed.Refresh()
	}
	if u.statPrinted != nil {
		u.statPrinted.Text = fmt.Sprintf("%d", stats.Printed)
		u.statPrinted.Refresh()
	}

	if u.activityBox != nil {
		start := len(logs) - 8
		if start < 0 {
			start = 0
		}
		rows := make([]fyne.CanvasObject, 0, len(logs)-start)
		for i := len(logs) - 1; i >= start; i-- {
			rows = append(rows, makeLogRow(logs[i]))
		}
		u.activityBox.Objects = rows
		u.activityBox.Refresh()
	}

	if u.logsBox != nil {
		rows := make([]fyne.CanvasObject, 0, len(logs))
		lines := make([]string, 0, len(logs))
		for _, entry := range logs {
			rows = append(rows, makeLogRow(entry))
			lines = append(lines, formatLogEntry(entry))
		}
		u.logsBox.Objects = rows
		u.logsBox.Refresh()
		if u.logsPlainText != nil {
			setSelectableText(u.logsPlainText, strings.Join(lines, "\n"))
		}
	}
}

func (u *appUI) showHomeDirModal(onSaved func()) {
	entry := widget.NewEntry()
	entry.SetPlaceHolder("/home/user/Photobooth")
	browseBtn := widget.NewButton("Pilih Folder...", func() {
		dialog.ShowFolderOpen(func(uri fyne.ListableURI, err error) {
			if err == nil && uri != nil {
				entry.SetText(uri.Path())
			}
		}, u.win)
	})
	desc := widget.NewLabel("Pilih folder kerja utama untuk inbox foto, sertifikat TLS, dan simulasi cetak. Folder wajib dipilih sebelum service dijalankan.")
	desc.Wrapping = fyne.TextWrapWord

	hint := makeMuted("")
	var d *dialog.CustomDialog
	saveBtn := widget.NewButton("Simpan & Mulai", func() {
		dir := strings.TrimSpace(entry.Text)
		if dir == "" {
			hint.Text = "Folder kerja belum dipilih."
			hint.Refresh()
			return
		}
		u.cfg.HomeDir = dir
		if u.cfg.WatchDir == "" || u.cfg.WatchDir == "./tether-inbox" {
			u.cfg.WatchDir = filepath.Join(dir, "tether-inbox")
		}
		if u.cfg.TLSCert == "" || u.cfg.TLSCert == "./cert.pem" {
			u.cfg.TLSCert = filepath.Join(dir, "cert.pem")
		}
		if u.cfg.TLSKey == "" || u.cfg.TLSKey == "./key.pem" {
			u.cfg.TLSKey = filepath.Join(dir, "key.pem")
		}
		u.saveCfg()
		if u.cb.OnHomeDirSaved != nil {
			u.cb.OnHomeDirSaved(*u.cfg)
		}
		d.Hide()
		if onSaved != nil {
			onSaved()
		}
		u.setPage(u.activePage)
	})
	saveBtn.Importance = widget.HighImportance

	inner := container.NewVBox(
		desc,
		container.NewBorder(nil, nil, nil, browseBtn, entry),
		container.NewHBox(hint, layout.NewSpacer(), saveBtn),
	)
	content := container.NewGridWrap(fyne.NewSize(480, 128), inner)
	d = dialog.NewCustomWithoutButtons("Setup Home Dir", content, u.win)
	d.Resize(fyne.NewSize(520, 220))
	d.Show()
}
