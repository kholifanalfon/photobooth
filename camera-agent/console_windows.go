//go:build windows

package main

import (
	"syscall"
	"unsafe"
)

const (
	enableVirtualTerminalProcessing = 0x0004
	utf8CodePage                    = 65001
)

func initConsole() {
	kernel32 := syscall.NewLazyDLL("kernel32.dll")
	setConsoleOutputCP := kernel32.NewProc("SetConsoleOutputCP")
	setConsoleCP := kernel32.NewProc("SetConsoleCP")
	getConsoleMode := kernel32.NewProc("GetConsoleMode")
	setConsoleMode := kernel32.NewProc("SetConsoleMode")

	// Set console input/output code page to UTF-8 for Unicode box-drawing characters
	setConsoleOutputCP.Call(uintptr(utf8CodePage))
	setConsoleCP.Call(uintptr(utf8CodePage))

	// Enable ANSI escape sequence (Virtual Terminal) processing on stdout and stderr
	for _, stdHandle := range []int{syscall.STD_OUTPUT_HANDLE, syscall.STD_ERROR_HANDLE} {
		h, err := syscall.GetStdHandle(stdHandle)
		if err != nil || h == 0 || h == syscall.InvalidHandle {
			continue
		}
		var mode uint32
		r, _, _ := getConsoleMode.Call(uintptr(h), uintptr(unsafe.Pointer(&mode)))
		if r != 0 {
			setConsoleMode.Call(uintptr(h), uintptr(mode|enableVirtualTerminalProcessing))
		}
	}
}
