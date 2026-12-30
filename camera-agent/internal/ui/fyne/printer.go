//go:build gui

package fyneui

import (
	"fmt"
	"strings"

	"fyne.io/fyne/v2"
	"fyne.io/fyne/v2/container"
	"fyne.io/fyne/v2/widget"
)

func (u *appUI) buildPrinterPage() fyne.CanvasObject {
	enableCheck := widget.NewCheck("Aktifkan Auto-Print WebSocket Agent", func(v bool) {
		u.cfg.EnablePrint = v
		u.saveCfg()
	})
	enableCheck.SetChecked(u.cfg.EnablePrint)

	dryRunCheck := widget.NewCheck("Mode Dry-Run (Simulasi tanpa cetak fisik)", func(v bool) {
		u.cfg.PrintDryRun = v
		u.saveCfg()
	})
	dryRunCheck.SetChecked(u.cfg.PrintDryRun)

	printerEntry := widget.NewEntry()
	printerEntry.SetText(u.cfg.PrinterName)
	printerEntry.SetPlaceHolder("EPSON L3250 Series")

	status := makeMuted("Perubahan memerlukan Apply & Restart di Settings agar WS agent memuat ulang.")
	saveBtn := widget.NewButton("Simpan Printer", func() {
		u.cfg.PrinterName = strings.TrimSpace(printerEntry.Text)
		u.saveCfg()
		status.Text = "Konfigurasi printer tersimpan."
		status.Refresh()
	})
	saveBtn.Importance = widget.HighImportance

	scheme := "http"
	if u.cfg.UseHTTPS {
		scheme = "https"
	}
	urls := newSelectableText(fmt.Sprintf(
		"Print Sim URL : %s://%s:%s/print-sim\nDirect LAN API: %s://%s:%s/api/print",
		scheme, u.localIP, u.cfg.SimPort, scheme, u.localIP, u.cfg.SimPort,
	), true)

	return container.NewVScroll(container.NewVBox(
		makeHeading("Printer"),
		makeHairline(),
		enableCheck,
		dryRunCheck,
		makeMuted("Nama Printer Default"),
		printerEntry,
		saveBtn,
		status,
		makeHairline(),
		makeMuted("URL Simulasi & API Lokal"),
		urls,
	))
}
