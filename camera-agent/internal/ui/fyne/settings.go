//go:build gui

package fyneui

import (
	"fmt"
	"strings"

	"fyne.io/fyne/v2"
	"fyne.io/fyne/v2/container"
	"fyne.io/fyne/v2/dialog"
	"fyne.io/fyne/v2/widget"

	"photobooth-camera-agent/internal/server"
	"photobooth-camera-agent/internal/updater"
)

func (u *appUI) buildSettingsPage() fyne.CanvasObject {
	serverEntry := widget.NewEntry()
	serverEntry.SetText(u.cfg.ServerURL)
	eventEntry := widget.NewEntry()
	eventEntry.SetText(u.cfg.EventID)
	portEntry := widget.NewEntry()
	portEntry.SetText(u.cfg.SimPort)
	gphotoEntry := widget.NewEntry()
	gphotoEntry.SetText(u.cfg.Gphoto2Path)
	certEntry := widget.NewEntry()
	certEntry.SetText(u.cfg.TLSCert)
	keyEntry := widget.NewEntry()
	keyEntry.SetText(u.cfg.TLSKey)

	httpsCheck := widget.NewCheck("Gunakan HTTPS (TLS self-signed)", func(v bool) {
		u.cfg.UseHTTPS = v
	})
	httpsCheck.SetChecked(u.cfg.UseHTTPS)

	status := makeMuted(fmt.Sprintf("Versi rilis: %s", strings.TrimPrefix(updater.ReleaseTag, "photobooth-agent-")))

	regenBtn := widget.NewButton("Regenerate Cert", func() {
		if err := server.EnsureSelfSignedCert(strings.TrimSpace(certEntry.Text), strings.TrimSpace(keyEntry.Text), u.localIP); err != nil {
			status.Text = fmt.Sprintf("Gagal buat sertifikat: %v", err)
			status.Refresh()
			return
		}
		status.Text = "Sertifikat TLS siap."
		status.Refresh()
	})

	applyBtn := widget.NewButton("Apply & Restart", func() {
		u.cfg.ServerURL = strings.TrimRight(strings.TrimSpace(serverEntry.Text), "/")
		u.cfg.EventID = strings.TrimSpace(eventEntry.Text)
		u.cfg.SimPort = strings.TrimSpace(portEntry.Text)
		u.cfg.Gphoto2Path = strings.TrimSpace(gphotoEntry.Text)
		u.cfg.TLSCert = strings.TrimSpace(certEntry.Text)
		u.cfg.TLSKey = strings.TrimSpace(keyEntry.Text)
		u.saveCfg()
		if u.cb.OnApplyRestart != nil {
			u.cb.OnApplyRestart(*u.cfg)
		}
		status.Text = "Konfigurasi diterapkan & service di-restart."
		status.Refresh()
	})
	applyBtn.Importance = widget.HighImportance

	relaunchBtn := widget.NewButton("Relaunch", func() {
		if u.cb.OnRelaunch == nil {
			return
		}
		if err := u.cb.OnRelaunch(); err != nil {
			status.Text = fmt.Sprintf("Gagal relaunch: %v", err)
			status.Refresh()
			return
		}
		u.fyneApp.Quit()
	})
	relaunchBtn.Hide()

	updateBtn := widget.NewButton("Check & Install Update", func() {
		status.Text = "Mengecek update dari GitHub Releases..."
		status.Refresh()
		go func() {
			err := updater.RunSelfUpdate()
			fyne.Do(func() {
				if err != nil {
					status.Text = fmt.Sprintf("Update gagal: %v", err)
					status.Refresh()
					return
				}
				status.Text = "Update berhasil! Klik Relaunch untuk memuat versi baru."
				status.Refresh()
				relaunchBtn.Show()
			})
		}()
	})

	browseGphoto := widget.NewButton("Browse...", func() {
		dialog.ShowFileOpen(func(r fyne.URIReadCloser, err error) {
			if err == nil && r != nil {
				gphotoEntry.SetText(r.URI().Path())
				_ = r.Close()
			}
		}, u.win)
	})

	return container.NewVScroll(container.NewVBox(
		makeHeading("Settings"),
		makeHairline(),
		makeMuted("Cloud Server URL"),
		serverEntry,
		makeMuted("Event ID"),
		eventEntry,
		makeMuted("Port Server Lokal"),
		portEntry,
		makeMuted("Path gphoto2 (opsional)"),
		container.NewBorder(nil, nil, nil, browseGphoto, gphotoEntry),
		httpsCheck,
		makeMuted("TLS Cert Path"),
		certEntry,
		makeMuted("TLS Key Path"),
		keyEntry,
		container.NewHBox(regenBtn, applyBtn),
		makeHairline(),
		container.NewHBox(updateBtn, relaunchBtn),
		status,
	))
}
