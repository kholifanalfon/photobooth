package main

import (
	"bytes"
	"context"
	"fmt"
	"os/exec"
	"runtime"
	"strings"
	"time"
)

const gphotoCmdTimeout = 15 * time.Second

type gphotoResult struct {
	Action   string
	Output   string
	Err      error
	Duration time.Duration
	Cameras  []string
}

func runGphotoCommand(gphotoPath string, action string, args ...string) gphotoResult {
	start := time.Now()
	if gphotoPath == "" {
		return gphotoResult{
			Action: action,
			Err:    fmt.Errorf("gphoto2 tidak ditemukan di bin/%s/ atau PATH", runtime.GOOS),
		}
	}

	ctx, cancel := context.WithTimeout(context.Background(), gphotoCmdTimeout)
	defer cancel()

	cmd := exec.CommandContext(ctx, gphotoPath, args...)
	var stdout, stderr bytes.Buffer
	cmd.Stdout = &stdout
	cmd.Stderr = &stderr

	err := cmd.Run()
	duration := time.Since(start)

	out := strings.TrimSpace(stdout.String())
	errOut := strings.TrimSpace(stderr.String())
	if errOut != "" {
		if out != "" {
			out += "\n\n[stderr]\n" + errOut
		} else {
			out = errOut
		}
	}
	if ctx.Err() == context.DeadlineExceeded {
		err = fmt.Errorf("timeout setelah %s", gphotoCmdTimeout)
	}

	res := gphotoResult{
		Action:   action,
		Output:   out,
		Err:      err,
		Duration: duration,
	}
	if action == "list-cameras" && err == nil {
		res.Cameras = parseGphotoCameraList(stdout.String())
	}
	return res
}

func parseGphotoCameraList(raw string) []string {
	lines := strings.Split(raw, "\n")
	cameras := make([]string, 0, len(lines))
	for _, line := range lines {
		line = strings.TrimSpace(line)
		if line == "" {
			continue
		}
		if strings.HasPrefix(line, "Supported cameras:") {
			continue
		}
		line = strings.TrimPrefix(line, "\"")
		line = strings.TrimSuffix(line, "\"")
		line = strings.TrimSpace(line)
		if line != "" {
			cameras = append(cameras, line)
		}
	}
	return cameras
}

func filterCameras(cameras []string, query string) []string {
	q := strings.ToLower(strings.TrimSpace(query))
	if q == "" {
		return cameras
	}
	tokens := strings.Fields(q)
	out := make([]string, 0, 64)
	for _, cam := range cameras {
		lc := strings.ToLower(cam)
		match := true
		for _, tok := range tokens {
			if !strings.Contains(lc, tok) {
				match = false
				break
			}
		}
		if match {
			out = append(out, cam)
		}
	}
	return out
}

func supportsWirelessLivePreview(abilitiesOutput string) bool {
	lower := strings.ToLower(abilitiesOutput)
	return strings.Contains(lower, ": preview") || strings.Contains(lower, "capture choices") && strings.Contains(lower, "preview")
}
