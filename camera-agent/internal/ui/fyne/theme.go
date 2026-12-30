//go:build gui

package fyneui

import (
	"image/color"

	"fyne.io/fyne/v2"
	"fyne.io/fyne/v2/theme"
)

// Active palette colors updated when switching between light (default) and dark themes.
var (
	colorCanvas   = color.NRGBA{R: 0xF7, G: 0xF7, B: 0xF5, A: 0xFF}
	colorRail     = color.NRGBA{R: 0xEE, G: 0xEE, B: 0xEA, A: 0xFF}
	colorActive   = color.NRGBA{R: 0xE2, G: 0xE2, B: 0xDC, A: 0xFF}
	colorHairline = color.NRGBA{R: 0xD4, G: 0xD4, B: 0xCE, A: 0xFF}
	colorInk      = color.NRGBA{R: 0x18, G: 0x18, B: 0x16, A: 0xFF}
	colorStone    = color.NRGBA{R: 0x62, G: 0x62, B: 0x5C, A: 0xFF}
	colorLive     = color.NRGBA{R: 0x1E, G: 0x7A, B: 0x46, A: 0xFF}
	colorWarnDot  = color.NRGBA{R: 0xB8, G: 0x7A, B: 0x1E, A: 0xFF}
	colorErrDot   = color.NRGBA{R: 0xC4, G: 0x3E, B: 0x3E, A: 0xFF}
	colorAccent   = color.NRGBA{R: 0xE1, G: 0x1D, B: 0x48, A: 0xFF}
	colorSelect   = color.NRGBA{R: 0xF4, G: 0x3F, B: 0x5E, A: 0x40}
)

type darkroomTheme struct {
	light bool
}

var _ fyne.Theme = (*darkroomTheme)(nil)

func applyPalette(light bool) {
	if light {
		colorCanvas = color.NRGBA{R: 0xF7, G: 0xF7, B: 0xF5, A: 0xFF}
		colorRail = color.NRGBA{R: 0xEE, G: 0xEE, B: 0xEA, A: 0xFF}
		colorActive = color.NRGBA{R: 0xE2, G: 0xE2, B: 0xDC, A: 0xFF}
		colorHairline = color.NRGBA{R: 0xD4, G: 0xD4, B: 0xCE, A: 0xFF}
		colorInk = color.NRGBA{R: 0x18, G: 0x18, B: 0x16, A: 0xFF}
		colorStone = color.NRGBA{R: 0x62, G: 0x62, B: 0x5C, A: 0xFF}
		colorLive = color.NRGBA{R: 0x1E, G: 0x7A, B: 0x46, A: 0xFF}
		colorWarnDot = color.NRGBA{R: 0xB8, G: 0x7A, B: 0x1E, A: 0xFF}
		colorErrDot = color.NRGBA{R: 0xC4, G: 0x3E, B: 0x3E, A: 0xFF}
		colorSelect = color.NRGBA{R: 0xF4, G: 0x3F, B: 0x5E, A: 0x40}
		return
	}
	colorCanvas = color.NRGBA{R: 0x14, G: 0x14, B: 0x13, A: 0xFF}
	colorRail = color.NRGBA{R: 0x1B, G: 0x1B, B: 0x19, A: 0xFF}
	colorActive = color.NRGBA{R: 0x24, G: 0x24, B: 0x21, A: 0xFF}
	colorHairline = color.NRGBA{R: 0x2A, G: 0x29, B: 0x26, A: 0xFF}
	colorInk = color.NRGBA{R: 0xE8, G: 0xE6, B: 0xE1, A: 0xFF}
	colorStone = color.NRGBA{R: 0x9A, G: 0x98, B: 0x91, A: 0xFF}
	colorLive = color.NRGBA{R: 0x2E, G: 0x8B, B: 0x57, A: 0xFF}
	colorWarnDot = color.NRGBA{R: 0xC9, G: 0x97, B: 0x3E, A: 0xFF}
	colorErrDot = color.NRGBA{R: 0xC4, G: 0x5B, B: 0x5B, A: 0xFF}
	colorSelect = color.NRGBA{R: 0xF4, G: 0x3F, B: 0x5E, A: 0x70}
}

func (d *darkroomTheme) Color(name fyne.ThemeColorName, _ fyne.ThemeVariant) color.Color {
	switch name {
	case theme.ColorNameBackground:
		return colorCanvas
	case theme.ColorNameButton:
		return colorActive
	case theme.ColorNameHover:
		return color.NRGBA{R: 0xE1, G: 0x1D, B: 0x48, A: 0x28}
	case theme.ColorNamePressed:
		return colorActive
	case theme.ColorNameFocus:
		return color.NRGBA{R: 0xF4, G: 0x3F, B: 0x5E, A: 0x99}
	case theme.ColorNameDisabled:
		return colorStone
	case theme.ColorNameDisabledButton:
		return colorRail
	case theme.ColorNameForeground:
		return colorInk
	case theme.ColorNamePlaceHolder:
		return colorStone
	case theme.ColorNameInputBackground:
		return colorRail
	case theme.ColorNameInputBorder:
		return colorHairline
	case theme.ColorNameSeparator:
		return colorHairline
	case theme.ColorNamePrimary:
		return colorAccent
	case theme.ColorNameShadow:
		return color.Transparent
	case theme.ColorNameScrollBar:
		return colorHairline
	case theme.ColorNameSelection:
		return colorSelect
	case theme.ColorNameMenuBackground:
		return colorRail
	case theme.ColorNameOverlayBackground:
		return colorActive
	default:
		v := theme.VariantDark
		if d.light {
			v = theme.VariantLight
		}
		return theme.DefaultTheme().Color(name, v)
	}
}

func (d *darkroomTheme) Font(style fyne.TextStyle) fyne.Resource {
	return theme.DefaultTheme().Font(style)
}

func (d *darkroomTheme) Icon(name fyne.ThemeIconName) fyne.Resource {
	return theme.DefaultTheme().Icon(name)
}

func (d *darkroomTheme) Size(name fyne.ThemeSizeName) float32 {
	switch name {
	case theme.SizeNameText:
		return 13
	case theme.SizeNameHeadingText:
		return 20
	case theme.SizeNameSubHeadingText:
		return 15
	case theme.SizeNamePadding:
		return 8
	case theme.SizeNameInnerPadding:
		return 6
	case theme.SizeNameSeparatorThickness:
		return 1
	case theme.SizeNameInputRadius:
		return 4
	default:
		return theme.DefaultTheme().Size(name)
	}
}
