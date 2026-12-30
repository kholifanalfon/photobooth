package events

import "strings"

// LogWriter adapts Go's standard logger output to Bus.
type LogWriter struct {
	Bus *Bus
}

func (w LogWriter) Write(p []byte) (int, error) {
	if w.Bus == nil {
		return len(p), nil
	}
	raw := strings.TrimSpace(string(p))
	if raw == "" {
		return len(p), nil
	}
	for _, line := range strings.Split(raw, "\n") {
		line = strings.TrimSpace(line)
		if line == "" {
			continue
		}
		tag, msg, lvl := parseLogLine(line)
		w.Bus.Log(tag, lvl, msg)
	}
	return len(p), nil
}

func parseLogLine(line string) (tag string, msg string, lvl Level) {
	tag = "agent"
	// Strip standard Go log timestamp prefix ("YYYY/MM/DD HH:MM:SS ") if present.
	if len(line) >= 20 && line[4] == '/' && line[7] == '/' && line[10] == ' ' && line[13] == ':' && line[16] == ':' && line[19] == ' ' {
		line = strings.TrimSpace(line[20:])
	}
	msg = line
	lvl = LevelInfo

	lower := strings.ToLower(line)
	switch {
	case strings.Contains(lower, "error") || strings.Contains(lower, "fail") || strings.Contains(lower, "panic"):
		lvl = LevelError
	case strings.Contains(lower, "warn") || strings.Contains(lower, "retry"):
		lvl = LevelWarn
	}

	if strings.HasPrefix(line, "[") {
		if idx := strings.Index(line, "]"); idx > 1 {
			prefix := strings.TrimSpace(line[1:idx])
			rest := strings.TrimSpace(line[idx+1:])
			switch {
			case strings.Contains(strings.ToLower(prefix), "ftp"):
				tag = "ftp"
			case strings.Contains(strings.ToLower(prefix), "simulator"):
				tag = "http"
			case strings.Contains(strings.ToLower(prefix), "print"):
				tag = "print"
			case strings.Contains(strings.ToLower(prefix), "camera"):
				tag = "cam"
			case strings.Contains(strings.ToLower(prefix), "gphoto"):
				tag = "gphoto"
			default:
				tag = strings.ToLower(prefix)
				if len(tag) > 8 {
					tag = tag[:8]
				}
			}
			msg = rest
		}
	}
	if strings.Contains(lower, "detected ") && strings.Contains(lower, "trigger") {
		tag = "shot"
	} else if strings.Contains(lower, "uploaded to cloud") {
		tag = "cloud"
	} else if strings.Contains(lower, "removed from work dir") {
		tag = "clean"
	}
	return tag, msg, lvl
}
