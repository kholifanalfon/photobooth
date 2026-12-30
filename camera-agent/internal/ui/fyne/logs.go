//go:build gui

package fyneui

import (
	"strings"

	"fyne.io/fyne/v2"
	"fyne.io/fyne/v2/container"
	"fyne.io/fyne/v2/layout"
	"fyne.io/fyne/v2/widget"
)

func (u *appUI) buildLogsPage() fyne.CanvasObject {
	u.logsBox = container.NewVBox()
	u.logsPlainText = newSelectableText("", true)

	copyBtn := widget.NewButton("Copy", func() {
		if u.bus == nil {
			return
		}
		logs, _ := u.bus.Snapshot()
		lines := make([]string, 0, len(logs))
		for _, entry := range logs {
			lines = append(lines, formatLogEntry(entry))
		}
		u.win.Clipboard().SetContent(strings.Join(lines, "\n"))
	})
	clearBtn := widget.NewButton("Clear", func() {
		if u.bus != nil {
			u.bus.ClearLogs()
			u.refreshData()
		}
	})

	header := container.NewVBox(
		container.NewHBox(makeHeading("Logs"), layout.NewSpacer(), copyBtn, clearBtn),
		makeHairline(),
	)
	scroll := container.NewVScroll(u.logsBox)
	return container.NewBorder(header, nil, nil, nil, scroll)
}
