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
	"time"

	"fyne.io/fyne/v2"
	"fyne.io/fyne/v2/canvas"
	"fyne.io/fyne/v2/container"
	"fyne.io/fyne/v2/layout"
	"fyne.io/fyne/v2/widget"
)

func (u *appUI) buildDashboardPage(pageCtx context.Context) fyne.CanvasObject {
	scheme := "http"
	if u.cfg.UseHTTPS {
		scheme = "https"
	}
	baseURL := fmt.Sprintf("%s://%s:%s", scheme, u.localIP, u.cfg.SimPort)

	endpoints := newSelectableText(fmt.Sprintf(
		"Web UI    : %s/\nKamera Sim: %s/camera-sim\nPrint Sim : %s/print-sim\nLiveview  : %s/liveview\nFTP Wi-Fi : %s:2121 (user=photobooth pass=1234)",
		baseURL, baseURL, baseURL, baseURL, u.localIP,
	), true)

	ledger := container.NewVBox(
		makeLedgerRow("HTTP/HTTPS Server", baseURL, colorLive),
		makeLedgerRow("FTP Tethering", fmt.Sprintf("%s:2121", u.localIP), colorLive),
		makeLedgerRow("Mode Kamera", u.cfg.CameraMode, colorAccent),
		makeLedgerRow("Watch Dir", u.cfg.WatchDir, colorStone),
	)

	simBtn := widget.NewButton("Test Shutter (Sim)", func() {
		if u.cb.OnSimTest != nil {
			u.cb.OnSimTest()
		}
	})
	simBtn.Importance = widget.HighImportance

	previewImg := canvas.NewImageFromResource(nil)
	previewImg.FillMode = canvas.ImageFillContain
	previewImg.SetMinSize(fyne.NewSize(360, 220))

	previewStatus := makeMuted("Live preview mati")
	var previewCancel context.CancelFunc
	togglePreview := widget.NewCheck("Aktifkan Live Preview", func(on bool) {
		if previewCancel != nil {
			previewCancel()
			previewCancel = nil
		}
		if !on {
			previewStatus.Text = "Live preview mati"
			previewStatus.Refresh()
			return
		}
		streamCtx, cancel := context.WithCancel(pageCtx)
		previewCancel = cancel
		previewStatus.Text = "Menghubungkan ke liveview..."
		previewStatus.Refresh()
		go streamLivePreview(streamCtx, baseURL+"/liveview?source=sim", previewImg, previewStatus)
	})

	u.activityBox = container.NewVBox()
	activityScroll := container.NewVScroll(u.activityBox)
	activityScroll.SetMinSize(fyne.NewSize(400, 160))

	return container.NewVScroll(container.NewVBox(
		container.NewHBox(makeHeading("Dashboard"), layout.NewSpacer(), simBtn),
		makeHairline(),
		ledger,
		makeHairline(),
		makeMuted("Endpoint Lokal"),
		endpoints,
		makeHairline(),
		container.NewHBox(togglePreview, layout.NewSpacer(), previewStatus),
		previewImg,
		makeHairline(),
		makeMuted("Aktivitas Terbaru"),
		activityScroll,
	))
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
				status.Text = "Gagal terhubung ke liveview"
				status.Refresh()
			})
		}
		return
	}
	defer resp.Body.Close()

	fyne.Do(func() {
		status.Text = "Live preview aktif"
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
