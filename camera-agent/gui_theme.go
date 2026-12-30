//go:build gui

package main

import (
	"image/color"

	"fyne.io/fyne/v2"
	"fyne.io/fyne/v2/theme"
)

// Matte darkroom palette inspired by studio camera software (design #2).
var (
	colorCanvas   = color.NRGBA{R: 0x14, G: 0x14, B: 0x13, A: 0xFF} // #141413
	colorRail     = color.NRGBA{R: 0x1B, G: 0x1B, B: 0x19, A: 0xFF} // #1B1B19
	colorActive   = color.NRGBA{R: 0x24, G: 0x24, B: 0x21, A: 0xFF} // #242421
	colorHairline = color.NRGBA{R: 0x2A, G: 0x29, B: 0x26, A: 0xFF} // #2A2926
	colorInk      = color.NRGBA{R: 0xE8, G: 0xE6, B: 0xE1, A: 0xFF} // #E8E6E1
	colorStone    = color.NRGBA{R: 0x9A, G: 0x98, B: 0x91, A: 0xFF} // #9A9891
	colorLive     = color.NRGBA{R: 0x2E, G: 0x8B, B: 0x57, A: 0xFF} // #2E8B57
	colorWarnDot  = color.NRGBA{R: 0xC9, G: 0x97, B: 0x3E, A: 0xFF} // #C9973E
	colorErrDot   = color.NRGBA{R: 0xC4, G: 0x5B, B: 0x5B, A: 0xFF} // #C45B5B
	colorAccent   = color.NRGBA{R: 0xE1, G: 0x1D, B: 0x48, A: 0xFF} // #E11D48 (rose-600 from photobooth client)
	colorSelect   = color.NRGBA{R: 0xF4, G: 0x3F, B: 0x5E, A: 0x70} // rose-500 semi-transparent selection
)

type darkroomTheme struct{}

var _ fyne.Theme = (*darkroomTheme)(nil)

func (d *darkroomTheme) Color(name fyne.ThemeColorName, _ fyne.ThemeVariant) color.Color {
	switch name {
	case theme.ColorNameBackground:
		return colorCanvas
	case theme.ColorNameButton:
		return colorActive
	case theme.ColorNameHover:
		return color.NRGBA{R: 0xE1, G: 0x1D, B: 0x48, A: 0x38}
	case theme.ColorNamePressed:
		return color.NRGBA{R: 0x36, G: 0x35, B: 0x30, A: 0xFF}
	case theme.ColorNameFocus:
		return color.NRGBA{R: 0xF4, G: 0x3F, B: 0x5E, A: 0x99}
	case theme.ColorNameDisabled:
		return color.NRGBA{R: 0x52, G: 0x51, B: 0x4C, A: 0xFF}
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
		return colorRail
	default:
		return theme.DefaultTheme().Color(name, theme.VariantDark)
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
		return 10
	case theme.SizeNameSeparatorThickness:
		return 1
	case theme.SizeNameInputRadius:
		return 4
	default:
		return theme.DefaultTheme().Size(name)
	}
}
