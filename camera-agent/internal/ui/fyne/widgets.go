//go:build gui

package fyneui

import (
	"fmt"
	"image/color"

	"fyne.io/fyne/v2"
	"fyne.io/fyne/v2/canvas"
	"fyne.io/fyne/v2/container"
	"fyne.io/fyne/v2/layout"
	"fyne.io/fyne/v2/widget"

	"photobooth-camera-agent/internal/events"
)

func newSelectableText(text string, mono bool) *widget.Entry {
	e := widget.NewMultiLineEntry()
	e.SetText(text)
	e.Wrapping = fyne.TextWrapWord
	if mono {
		e.TextStyle = fyne.TextStyle{Monospace: true}
	}
	e.OnChanged = func(string) {}
	return e
}

func setSelectableText(e *widget.Entry, text string) {
	if e == nil || e.Text == text {
		return
	}
	e.SetText(text)
}

func formatLogEntry(entry events.LogEntry) string {
	return entry.FormatPlain()
}

func logLevelColor(level events.Level) color.Color {
	switch level {
	case events.LevelError:
		return colorErrDot
	case events.LevelWarn:
		return colorWarnDot
	default:
		return colorInk
	}
}

func makeLogRow(entry events.LogEntry) fyne.CanvasObject {
	ts := canvas.NewText(entry.Time.Format("2006-01-02 15:04:05.000"), colorStone)
	ts.TextSize = 11
	ts.TextStyle = fyne.TextStyle{Monospace: true}

	lvlColor := colorLive
	switch entry.Level {
	case events.LevelError:
		lvlColor = colorErrDot
	case events.LevelWarn:
		lvlColor = colorWarnDot
	}
	lvl := canvas.NewText(fmt.Sprintf("%-5s", entry.Level.Label()), lvlColor)
	lvl.TextSize = 11
	lvl.TextStyle = fyne.TextStyle{Monospace: true, Bold: true}

	tag := canvas.NewText(fmt.Sprintf("[%-6s]", entry.Tag), colorAccent)
	tag.TextSize = 11
	tag.TextStyle = fyne.TextStyle{Monospace: true, Bold: true}

	msg := canvas.NewText(entry.Message, logLevelColor(entry.Level))
	msg.TextSize = 12
	msg.TextStyle = fyne.TextStyle{Monospace: true}

	return container.NewHBox(ts, lvl, tag, msg)
}

func makeMuted(text string) *canvas.Text {
	t := canvas.NewText(text, colorStone)
	t.TextSize = 12
	return t
}

func makeHeading(text string) *canvas.Text {
	t := canvas.NewText(text, colorInk)
	t.TextSize = 18
	t.TextStyle = fyne.TextStyle{Bold: true}
	return t
}

func makeHairline() fyne.CanvasObject {
	r := canvas.NewRectangle(colorHairline)
	r.SetMinSize(fyne.NewSize(1, 1))
	return r
}

func truncateMiddle(s string, maxLen int) string {
	if maxLen <= 6 || len(s) <= maxLen {
		return s
	}
	keep := (maxLen - 3) / 2
	return s[:keep] + "..." + s[len(s)-keep:]
}

func makeLedgerRow(label, value string, dotColor color.Color) fyne.CanvasObject {
	dot := canvas.NewCircle(dotColor)
	dot.Resize(fyne.NewSize(8, 8))
	dotWrap := container.NewCenter(container.NewGridWrap(fyne.NewSize(8, 8), dot))

	lbl := canvas.NewText(label, colorStone)
	lbl.TextSize = 12

	val := canvas.NewText(value, colorInk)
	val.TextSize = 12
	val.TextStyle = fyne.TextStyle{Monospace: true}

	return container.NewHBox(dotWrap, lbl, layout.NewSpacer(), val)
}
