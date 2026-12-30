//go:build gui

package fyneui

import (
	"fmt"
	"net/url"
	"strings"
	"time"

	"fyne.io/fyne/v2"
	"fyne.io/fyne/v2/canvas"
	"fyne.io/fyne/v2/container"
	"fyne.io/fyne/v2/layout"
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

	status := makeMuted("Apply & Restart di Settings untuk memuat ulang WS agent.")
	saveBtn := widget.NewButton("Simpan Printer", func() {
		u.cfg.PrinterName = strings.TrimSpace(printerEntry.Text)
		u.saveCfg()
		status.Text = "Tersimpan."
		status.Refresh()
	})
	saveBtn.Importance = widget.HighImportance

	scheme := "http"
	if u.cfg.UseHTTPS {
		scheme = "https"
	}
	baseURL := fmt.Sprintf("%s://%s:%s", scheme, u.localIP, u.cfg.SimPort)

	makeURLRow := func(label, valText string) fyne.CanvasObject {
		lbl := canvas.NewText(label, colorStone)
		lbl.TextSize = 11
		val := canvas.NewText(valText, colorInk)
		val.TextSize = 11
		val.TextStyle = fyne.TextStyle{Monospace: true}

		var copyBtn *widget.Button
		copyBtn = widget.NewButton("Copy", func() {
			u.win.Clipboard().SetContent(valText)
			copyBtn.SetText("Copied")
			go func() {
				time.Sleep(1500 * time.Millisecond)
				fyne.Do(func() { copyBtn.SetText("Copy") })
			}()
		})
		copyBtn.Importance = widget.LowImportance

		openBtn := widget.NewButton("Open", func() {
			if parsed, err := url.Parse(valText); err == nil {
				_ = u.fyneApp.OpenURL(parsed)
			}
		})
		openBtn.Importance = widget.LowImportance

		return container.NewBorder(nil, nil, nil, container.NewHBox(openBtn, copyBtn), container.NewVBox(lbl, val))
	}

	leftCol := container.NewVBox(
		makeMuted("Konfigurasi Printer"),
		enableCheck,
		dryRunCheck,
		makeHairline(),
		makeMuted("Nama Printer Default"),
		printerEntry,
		container.NewHBox(layout.NewSpacer(), status, saveBtn),
	)
	rightCol := container.NewVBox(
		makeMuted("URL Simulasi & API Lokal"),
		makeURLRow("Print Sim URL", baseURL+"/print-sim"),
		makeHairline(),
		makeURLRow("Direct LAN API", baseURL+"/api/print"),
	)

	header := container.NewVBox(makeHeading("Printer"), makeHairline())
	return container.NewBorder(header, nil, nil, nil, container.NewVScroll(
		container.NewGridWithColumns(2, leftCol, rightCol),
	))
}
