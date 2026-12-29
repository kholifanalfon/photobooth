package main

import (
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"time"
)

const (
	githubRepoSlug = "kholifanalfon/photobooth"
	releaseTag     = "photobooth-agent-v1.0.0"
)

type ghRelease struct {
	TagName string    `json:"tag_name"`
	Assets  []ghAsset `json:"assets"`
}

type ghAsset struct {
	Name               string `json:"name"`
	BrowserDownloadURL string `json:"browser_download_url"`
	Size               int64  `json:"size"`
}

func expectedAssetName() string {
	switch runtime.GOOS {
	case "windows":
		return fmt.Sprintf("photobooth-agent-windows-%s.exe", runtime.GOARCH)
	case "darwin":
		return fmt.Sprintf("photobooth-agent-macos-%s", runtime.GOARCH)
	default:
		return fmt.Sprintf("photobooth-agent-%s-%s", runtime.GOOS, runtime.GOARCH)
	}
}

func expectedDaemonAssetName() (assetName string, localName string) {
	switch runtime.GOOS {
	case "windows":
		n := fmt.Sprintf("photobooth-gphoto-daemon-windows-%s.exe", runtime.GOARCH)
		return n, n
	case "darwin":
		return fmt.Sprintf("photobooth-gphoto-daemon-macos-%s", runtime.GOARCH), "photobooth-gphoto-daemon"
	default:
		return "", ""
	}
}

func isDaemonRunning() bool {
	c := &http.Client{Timeout: 800 * time.Millisecond}
	resp, err := c.Get("http://127.0.0.1:8089/status")
	if err != nil {
		return false
	}
	resp.Body.Close()
	return true
}

func cleanupOldBinary() {
	exePath, err := os.Executable()
	if err != nil {
		return
	}
	_ = os.Remove(exePath + ".old")
}

func runSelfUpdate() error {
	exePath, err := os.Executable()
	if err != nil {
		return fmt.Errorf("gagal mendeteksi path executable: %w", err)
	}

	assetName := expectedAssetName()
	apiURL := fmt.Sprintf("https://api.github.com/repos/%s/releases/tags/%s", githubRepoSlug, releaseTag)
	fmt.Printf("Mengecek update dari %s (%s)...\n", releaseTag, assetName)

	client := &http.Client{Timeout: 2 * time.Minute}
	req, err := http.NewRequest("GET", apiURL, nil)
	if err != nil {
		return err
	}
	req.Header.Set("Accept", "application/vnd.github+json")
	req.Header.Set("User-Agent", "photobooth-agent-updater")

	resp, err := client.Do(req)
	if err != nil {
		return fmt.Errorf("gagal menghubungi GitHub API: %w", err)
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		return fmt.Errorf("GitHub API mengembalikan status %s", resp.Status)
	}

	var rel ghRelease
	if err := json.NewDecoder(resp.Body).Decode(&rel); err != nil {
		return fmt.Errorf("gagal membaca metadata release: %w", err)
	}

	var target *ghAsset
	for i := range rel.Assets {
		if rel.Assets[i].Name == assetName {
			target = &rel.Assets[i]
			break
		}
	}
	if target == nil {
		return fmt.Errorf("asset %s tidak ditemukan di release %s", assetName, rel.TagName)
	}

	fmt.Printf("Mengunduh %s (%.1f MB)...\n", target.Name, float64(target.Size)/(1024*1024))
	dlResp, err := client.Get(target.BrowserDownloadURL)
	if err != nil {
		return fmt.Errorf("gagal mengunduh binary: %w", err)
	}
	defer dlResp.Body.Close()

	if dlResp.StatusCode != http.StatusOK {
		return fmt.Errorf("download gagal dengan status %s", dlResp.Status)
	}

	tmpPath := exePath + ".new"
	out, err := os.OpenFile(tmpPath, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0755)
	if err != nil {
		return fmt.Errorf("gagal membuat file sementara: %w", err)
	}
	if _, err := io.Copy(out, dlResp.Body); err != nil {
		out.Close()
		_ = os.Remove(tmpPath)
		return fmt.Errorf("gagal menulis binary baru: %w", err)
	}
	if err := out.Close(); err != nil {
		_ = os.Remove(tmpPath)
		return fmt.Errorf("gagal menutup binary baru: %w", err)
	}

	oldPath := exePath + ".old"
	_ = os.Remove(oldPath)
	if runtime.GOOS == "windows" {
		if err := os.Rename(exePath, oldPath); err != nil {
			_ = os.Remove(tmpPath)
			return fmt.Errorf("gagal memindahkan binary lama: %w", err)
		}
		if err := os.Rename(tmpPath, exePath); err != nil {
			_ = os.Rename(oldPath, exePath)
			return fmt.Errorf("gagal memasang binary baru: %w", err)
		}
	} else {
		if err := os.Chmod(tmpPath, 0755); err != nil {
			_ = os.Remove(tmpPath)
			return fmt.Errorf("gagal set permission binary baru: %w", err)
		}
		if err := os.Rename(tmpPath, exePath); err != nil {
			_ = os.Remove(tmpPath)
			return fmt.Errorf("gagal memasang binary baru: %w", err)
		}
	}

	// Also download gphoto-daemon if present in the release and not currently running.
	if dAsset, dLocal := expectedDaemonAssetName(); dAsset != "" {
		if isDaemonRunning() {
			fmt.Println("gphoto-daemon sedang berjalan — dilewati agar koneksi kamera tidak terputus.")
		} else {
			for i := range rel.Assets {
				if rel.Assets[i].Name != dAsset {
					continue
				}
				dDest := filepath.Join(filepath.Dir(exePath), dLocal)
				dResp, err := client.Get(rel.Assets[i].BrowserDownloadURL)
				if err != nil || dResp.StatusCode != http.StatusOK {
					if dResp != nil {
						dResp.Body.Close()
					}
					break
				}
				dTmp := dDest + ".new"
				dOut, err := os.OpenFile(dTmp, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0755)
				if err == nil {
					_, copyErr := io.Copy(dOut, dResp.Body)
					_ = dOut.Close()
					if copyErr == nil {
						_ = os.Remove(dDest + ".old")
						if runtime.GOOS == "windows" {
							_ = os.Rename(dDest, dDest+".old")
						} else {
							_ = os.Chmod(dTmp, 0755)
						}
						if err := os.Rename(dTmp, dDest); err == nil {
							fmt.Printf("Daemon %s berhasil diperbarui.\n", dLocal)
						} else {
							_ = os.Remove(dTmp)
						}
					} else {
						_ = os.Remove(dTmp)
					}
				}
				dResp.Body.Close()
				break
			}
		}
	}

	fmt.Println("Update selesai! Silakan jalankan ulang photobooth-agent.")
	return nil
}

func reexecSelf() error {
	exePath, err := os.Executable()
	if err != nil {
		return err
	}
	cmd := exec.Command(exePath, os.Args[1:]...)
	cmd.Stdin = os.Stdin
	cmd.Stdout = os.Stdout
	cmd.Stderr = os.Stderr
	return cmd.Start()
}
