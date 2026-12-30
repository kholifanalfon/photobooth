//go:build gui

package fyneui

import (
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strings"
	"time"

	"fyne.io/fyne/v2"
	"fyne.io/fyne/v2/container"
	"fyne.io/fyne/v2/dialog"
	"fyne.io/fyne/v2/layout"
	"fyne.io/fyne/v2/widget"

	"photobooth-camera-agent/internal/server"
	"photobooth-camera-agent/internal/updater"
)

func (u *appUI) buildSettingsPage() fyne.CanvasObject {
	homeEntry := widget.NewEntry()
	homeEntry.SetText(u.cfg.HomeDir)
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
		if err := server.RegenerateSelfSignedCert(strings.TrimSpace(certEntry.Text), strings.TrimSpace(keyEntry.Text), u.localIP); err != nil {
			status.Text = fmt.Sprintf("Gagal buat sertifikat: %v", err)
			status.Refresh()
			return
		}
		status.Text = "Sertifikat TLS diperbarui (file lama di-backup ke .bak). Klik Apply & Restart."
		status.Refresh()
	})

	var applyBtn *widget.Button
	applyBtn = widget.NewButton("Apply & Restart", func() {
		applyBtn.Disable()
		applyBtn.SetText("Restarting...")
		status.Text = "Menyimpan & merestart service..."
		status.Refresh()

		oldHome := strings.TrimSpace(u.cfg.HomeDir)
		newHome := strings.TrimSpace(homeEntry.Text)
		if newHome != "" && newHome != oldHome {
			oldCert := u.cfg.TLSCert
			oldKey := u.cfg.TLSKey
			u.cfg.HomeDir = newHome
			u.cfg.WatchDir = filepath.Join(newHome, "tether-inbox")
			u.cfg.TLSCert = filepath.Join(newHome, "cert.pem")
			u.cfg.TLSKey = filepath.Join(newHome, "key.pem")
			_ = os.MkdirAll(u.cfg.WatchDir, 0o755)
			_ = copyFileIfExists(oldCert, u.cfg.TLSCert)
			_ = copyFileIfExists(oldKey, u.cfg.TLSKey)
			certEntry.SetText(u.cfg.TLSCert)
			keyEntry.SetText(u.cfg.TLSKey)
		} else {
			u.cfg.TLSCert = strings.TrimSpace(certEntry.Text)
			u.cfg.TLSKey = strings.TrimSpace(keyEntry.Text)
		}
		u.cfg.ServerURL = strings.TrimRight(strings.TrimSpace(serverEntry.Text), "/")
		u.cfg.EventID = strings.TrimSpace(eventEntry.Text)
		u.cfg.SimPort = strings.TrimSpace(portEntry.Text)
		u.cfg.Gphoto2Path = strings.TrimSpace(gphotoEntry.Text)
		u.saveCfg()
		updated := *u.cfg

		go func() {
			if u.cb.OnApplyRestart != nil {
				u.cb.OnApplyRestart(updated)
			}
			fyne.Do(func() {
				applyBtn.SetText("Applied ✓")
				status.Text = "Konfigurasi diterapkan & service di-restart."
				status.Refresh()
			})
			time.Sleep(1500 * time.Millisecond)
			fyne.Do(func() {
				applyBtn.SetText("Apply & Restart")
				applyBtn.Enable()
			})
		}()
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

	browseHome := widget.NewButton("Browse...", func() {
		dialog.ShowFolderOpen(func(uri fyne.ListableURI, err error) {
			if err == nil && uri != nil {
				homeEntry.SetText(uri.Path())
			}
		}, u.win)
	})

	browseGphoto := widget.NewButton("Browse...", func() {
		dialog.ShowFileOpen(func(r fyne.URIReadCloser, err error) {
			if err == nil && r != nil {
				gphotoEntry.SetText(r.URI().Path())
				_ = r.Close()
			}
		}, u.win)
	})

	themeRadio := widget.NewRadioGroup([]string{"light", "dark"}, func(val string) {
		if val == "" || val == u.cfg.Theme {
			return
		}
		u.setTheme(val)
	})
	themeRadio.Horizontal = true
	if u.cfg.Theme == "dark" {
		themeRadio.SetSelected("dark")
	} else {
		themeRadio.SetSelected("light")
	}

	leftCol := container.NewVBox(
		makeMuted("Umum & Server"),
		makeMuted("Tema Tampilan"),
		themeRadio,
		makeMuted("Home Dir (Folder Kerja Utama)"),
		container.NewBorder(nil, nil, nil, browseHome, homeEntry),
		makeMuted("Cloud Server URL"),
		serverEntry,
		makeMuted("Event ID"),
		eventEntry,
		makeMuted("Port Server Lokal"),
		portEntry,
		makeMuted("Path gphoto2 (opsional)"),
		container.NewBorder(nil, nil, nil, browseGphoto, gphotoEntry),
	)
	rightCol := container.NewVBox(
		makeMuted("Keamanan TLS"),
		httpsCheck,
		makeMuted("TLS Cert Path"),
		certEntry,
		makeMuted("TLS Key Path"),
		keyEntry,
		container.NewHBox(regenBtn, layout.NewSpacer()),
		makeHairline(),
		makeMuted("Pembaruan Aplikasi"),
		container.NewHBox(updateBtn, relaunchBtn, layout.NewSpacer()),
		status,
	)

	header := container.NewVBox(
		container.NewHBox(makeHeading("Settings"), layout.NewSpacer(), applyBtn),
		makeHairline(),
	)
	return container.NewBorder(header, nil, nil, nil, container.NewVScroll(
		container.NewGridWithColumns(2, leftCol, rightCol),
	))
}

func copyFileIfExists(src, dst string) error {
	if src == "" || dst == "" || src == dst {
		return nil
	}
	in, err := os.Open(src)
	if err != nil {
		return err
	}
	defer in.Close()
	if err := os.MkdirAll(filepath.Dir(dst), 0o755); err != nil {
		return err
	}
	out, err := os.Create(dst)
	if err != nil {
		return err
	}
	if _, err := io.Copy(out, in); err != nil {
		_ = out.Close()
		return err
	}
	return out.Close()
}
