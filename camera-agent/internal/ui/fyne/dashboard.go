//go:build gui

package fyneui

import (
	"bytes"
	"context"
	"crypto/tls"
	"fmt"
	"image/jpeg"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"

	"photobooth-camera-agent/internal/camera"
	"fyne.io/fyne/v2"
	"fyne.io/fyne/v2/canvas"
	"fyne.io/fyne/v2/container"
	"fyne.io/fyne/v2/layout"
	"fyne.io/fyne/v2/theme"
	"fyne.io/fyne/v2/widget"
)

func (u *appUI) buildDashboardPage(pageCtx context.Context) fyne.CanvasObject {
	scheme := "http"
	if u.cfg.UseHTTPS {
		scheme = "https"
	}
	baseURL := fmt.Sprintf("%s://%s:%s", scheme, u.localIP, u.cfg.SimPort)

	printStatus := "nonaktif"
	printDot := colorStone
	if u.cfg.EnablePrint {
		if u.cfg.PrintDryRun {
			printStatus = "dry-run"
			printDot = colorWarnDot
		} else {
			printStatus = "aktif"
			printDot = colorLive
		}
	}
	printerLabel := u.cfg.PrinterName
	if printerLabel == "" {
		printerLabel = "-"
	}
	cameraLabel := u.cfg.CameraIP
	if cameraLabel == "" || u.cfg.CameraMode == "ftp" {
		if u.cb.GetSimProfile != nil {
			cameraLabel = u.cb.GetSimProfile().Model
		} else {
			cameraLabel = u.cfg.CameraMode
		}
	}

	cameraRowVal := canvas.NewText(truncateMiddle(cameraLabel, 26), colorInk)
	cameraRowVal.TextSize = 12
	cameraRowVal.TextStyle = fyne.TextStyle{Monospace: true}
	cameraDot := canvas.NewCircle(colorStone)
	cameraDot.Resize(fyne.NewSize(8, 8))
	cameraLbl := canvas.NewText("Kamera", colorStone)
	cameraLbl.TextSize = 12
	cameraRow := container.NewHBox(container.NewCenter(container.NewGridWrap(fyne.NewSize(8, 8), cameraDot)), cameraLbl, layout.NewSpacer(), cameraRowVal)

	if u.cfg.CameraIP != "" && u.cfg.CameraMode != "ftp" {
		ip := u.cfg.CameraIP
		gp := u.cfg.Gphoto2Path
		go func() {
			if gp == "" {
				gp, _ = camera.ResolveGphoto2Path()
			}
			if gp == "" {
				return
			}
			res := camera.RunGphotoCommand(gp, "summary", "--port=ptpip:"+ip, "--summary")
			if res.Err != nil {
				return
			}
			for _, line := range strings.Split(res.Output, "\n") {
				trimmed := strings.TrimSpace(line)
				if strings.HasPrefix(strings.ToLower(trimmed), "model:") {
					model := strings.TrimSpace(trimmed[len("model:"):])
					if model != "" {
						fyne.Do(func() {
							cameraRowVal.Text = truncateMiddle(model, 26)
							cameraRowVal.Refresh()
							cameraDot.FillColor = colorLive
							cameraDot.Refresh()
						})
					}
					return
				}
			}
		}()
	}

	ledger := container.NewVBox(
		makeLedgerRow("HTTP/HTTPS", baseURL, colorLive),
		makeLedgerRow("FTP Wi-Fi", fmt.Sprintf("%s:2121", u.localIP), colorLive),
		makeLedgerRow("Print Agent", printStatus, printDot),
		makeLedgerRow("Printer", truncateMiddle(printerLabel, 26), colorStone),
		cameraRow,
		makeLedgerRow("Watch Dir", truncateMiddle(u.cfg.WatchDir, 26), colorStone),
	)

	makeEndpointRow := func(label, valText string) fyne.CanvasObject {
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

		actions := []fyne.CanvasObject{copyBtn}
		if strings.HasPrefix(valText, "http://") || strings.HasPrefix(valText, "https://") {
			openBtn := widget.NewButton("Open", func() {
				if parsed, err := url.Parse(valText); err == nil {
					_ = u.fyneApp.OpenURL(parsed)
				}
			})
			openBtn.Importance = widget.LowImportance
			actions = append([]fyne.CanvasObject{openBtn}, actions...)
		}
		return container.NewBorder(nil, nil, nil, container.NewHBox(actions...), container.NewVBox(lbl, val))
	}

	endpoints := container.NewVBox(
		makeEndpointRow("Web UI", baseURL+"/"),
		makeHairline(),
		makeEndpointRow("Kamera Sim", baseURL+"/camera-sim"),
		makeHairline(),
		makeEndpointRow("Print Sim", baseURL+"/print-sim"),
		makeHairline(),
		makeEndpointRow("Liveview", baseURL+"/liveview"),
		makeHairline(),
		makeEndpointRow("FTP Credentials", "photobooth / 1234"),
	)

	var simBtn *widget.Button
	simBtn = widget.NewButtonWithIcon("Test Shutter", theme.MediaRecordIcon(), func() {
		if u.cb.OnSimTest != nil {
			u.cb.OnSimTest()
		}
		simBtn.SetText("Triggered")
		simBtn.Disable()
		go func() {
			time.Sleep(800 * time.Millisecond)
			fyne.Do(func() {
				simBtn.SetText("Test Shutter")
				simBtn.Enable()
			})
		}()
	})
	simBtn.Importance = widget.HighImportance

	previewImg := canvas.NewImageFromResource(nil)
	previewImg.FillMode = canvas.ImageFillContain
	previewImg.SetMinSize(fyne.NewSize(360, 230))

	previewBG := canvas.NewRectangle(colorRail)
	previewPlaceholder := makeMuted("Live preview nonaktif — aktifkan toggle di atas")
	previewFrame := container.NewStack(previewBG, container.NewCenter(previewPlaceholder), previewImg)

	previewStatus := makeMuted("Mati")
	var previewCancel context.CancelFunc
	togglePreview := widget.NewCheck("Aktifkan Live Preview", func(on bool) {
		if previewCancel != nil {
			previewCancel()
			previewCancel = nil
		}
		if !on {
			previewStatus.Text = "Mati"
			previewStatus.Refresh()
			previewPlaceholder.Show()
			previewImg.Image = nil
			previewImg.Refresh()
			return
		}
		previewPlaceholder.Hide()
		streamCtx, cancel := context.WithCancel(pageCtx)
		previewCancel = cancel
		previewStatus.Text = "Menghubungkan..."
		previewStatus.Refresh()
		go streamLivePreview(streamCtx, baseURL+"/liveview?source=sim", previewImg, previewStatus)
	})

	leftCol := container.NewVBox(
		container.NewHBox(togglePreview, layout.NewSpacer(), previewStatus),
		previewFrame,
	)
	rightCol := container.NewVBox(
		makeMuted("Status Layanan"),
		ledger,
		makeHairline(),
		makeMuted("Endpoint Lokal"),
		endpoints,
	)
	mainGrid := container.NewGridWithColumns(2, container.NewPadded(leftCol), container.NewPadded(rightCol))

	u.activityBox = container.NewVBox()
	activityScroll := container.NewVScroll(container.NewPadded(u.activityBox))
	activityScroll.SetMinSize(fyne.NewSize(400, 140))

	makeStatCard := func(label string, val *canvas.Text) fyne.CanvasObject {
		val.TextSize = 18
		val.TextStyle = fyne.TextStyle{Bold: true, Monospace: true}
		lbl := canvas.NewText(label, colorStone)
		lbl.TextSize = 11
		return container.NewStack(
			canvas.NewRectangle(colorRail),
			container.NewPadded(container.NewVBox(lbl, val)),
		)
	}
	u.statShots = canvas.NewText("0", colorInk)
	u.statUploaded = canvas.NewText("0", colorLive)
	u.statFailed = canvas.NewText("0", colorErrDot)
	u.statPrinted = canvas.NewText("0", colorInk)
	statsStrip := container.NewGridWithColumns(4,
		makeStatCard("Shots", u.statShots),
		makeStatCard("Uploaded", u.statUploaded),
		makeStatCard("Failed", u.statFailed),
		makeStatCard("Printed", u.statPrinted),
	)

	body := container.NewVBox(
		container.NewHBox(makeHeading("Dashboard"), layout.NewSpacer(), simBtn),
		makeHairline(),
		statsStrip,
		mainGrid,
		makeHairline(),
		makeMuted("Aktivitas Terbaru"),
		activityScroll,
	)
	return container.NewVScroll(container.NewPadded(body))
}

func streamLivePreview(ctx context.Context, url string, img *canvas.Image, status *canvas.Text) {
	client := &http.Client{
		Transport: &http.Transport{
			TLSClientConfig: &tls.Config{InsecureSkipVerify: true},
		},
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
	if err != nil {
		return
	}
	resp, err := client.Do(req)
	if err != nil {
		if ctx.Err() == nil {
			fyne.Do(func() {
				status.Text = "Gagal terhubung"
				status.Refresh()
			})
		}
		return
	}
	defer resp.Body.Close()

	fyne.Do(func() {
		status.Text = "Aktif"
		status.Refresh()
	})

	buf := make([]byte, 32*1024)
	var accum bytes.Buffer
	soi := []byte{0xFF, 0xD8}
	eoi := []byte{0xFF, 0xD9}
	lastDraw := time.Time{}

	for {
		select {
		case <-ctx.Done():
			return
		default:
		}
		n, readErr := resp.Body.Read(buf)
		if n > 0 {
			accum.Write(buf[:n])
			for {
				data := accum.Bytes()
				start := bytes.Index(data, soi)
				if start == -1 {
					accum.Reset()
					break
				}
				end := bytes.Index(data[start+2:], eoi)
				if end == -1 {
					break
				}
				frameEnd := start + 2 + end + 2
				frame := append([]byte(nil), data[start:frameEnd]...)
				rem := append([]byte(nil), data[frameEnd:]...)
				accum.Reset()
				accum.Write(rem)

				if time.Since(lastDraw) >= 60*time.Millisecond {
					if decoded, err := jpeg.Decode(bytes.NewReader(frame)); err == nil {
						lastDraw = time.Now()
						fyne.Do(func() {
							img.Image = decoded
							img.Refresh()
						})
					}
				}
			}
		}
		if readErr != nil {
			if readErr == io.EOF || ctx.Err() != nil {
				return
			}
			return
		}
	}
}
