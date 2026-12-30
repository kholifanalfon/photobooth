package updater

import (
	"runtime"
	"strings"
	"testing"
)

func TestExpectedAssetNames(t *testing.T) {
	asset := ExpectedAssetName()
	if !strings.HasPrefix(asset, "photobooth-agent-") {
		t.Fatalf("ExpectedAssetName() = %q, want prefix photobooth-agent-", asset)
	}
	switch runtime.GOOS {
	case "windows":
		if !strings.HasSuffix(asset, ".exe") {
			t.Fatalf("windows asset should end with .exe: %q", asset)
		}
	case "darwin":
		if !strings.Contains(asset, "macos") {
			t.Fatalf("darwin asset should contain macos: %q", asset)
		}
	}

	dAsset, dLocal := ExpectedDaemonAssetName()
	if runtime.GOOS == "linux" {
		if dAsset != "" || dLocal != "" {
			t.Fatalf("expected empty daemon asset names on linux, got %q %q", dAsset, dLocal)
		}
	} else {
		if dAsset == "" || dLocal == "" {
			t.Fatalf("expected non-empty daemon asset names on %s", runtime.GOOS)
		}
	}
}
