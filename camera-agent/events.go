package main

import (
	"fmt"
	"strings"
	"sync"
	"time"
)

const maxLogEntries = 500

type logLevel string

const (
	levelInfo  logLevel = "info"
	levelWarn  logLevel = "warn"
	levelError logLevel = "err"
)

type LogEntry struct {
	Time    time.Time
	Tag     string
	Level   logLevel
	Message string
}

func (e LogEntry) FormatPlain() string {
	return fmt.Sprintf("%s [%s] %s", e.Time.Format("15:04:05"), e.Tag, e.Message)
}

type AgentStats struct {
	Shots    int
	Uploaded int
	Failed   int
	Printed  int
}

type AgentEventKind string

const (
	EventLog        AgentEventKind = "log"
	EventShot       AgentEventKind = "shot"
	EventUploadOK   AgentEventKind = "upload_ok"
	EventUploadFail AgentEventKind = "upload_fail"
	EventPrintOK    AgentEventKind = "print_ok"
	EventSimClient  AgentEventKind = "sim_client"
)

type AgentEvent struct {
	Kind     AgentEventKind
	Log      LogEntry
	ClientIP string
}

// EventBus dispatches runtime events to the active TUI listener (if any)
// and keeps a bounded ring buffer of recent logs.
type EventBus struct {
	mu      sync.Mutex
	logs    []LogEntry
	stats   AgentStats
	sendFn  func(AgentEvent)
	started bool
}

func newEventBus() *EventBus {
	return &EventBus{
		logs: make([]LogEntry, 0, 128),
	}
}

func (b *EventBus) SetSender(fn func(AgentEvent)) {
	b.mu.Lock()
	b.sendFn = fn
	b.started = fn != nil
	b.mu.Unlock()
}

func (b *EventBus) Snapshot() ([]LogEntry, AgentStats) {
	b.mu.Lock()
	defer b.mu.Unlock()
	copied := make([]LogEntry, len(b.logs))
	copy(copied, b.logs)
	return copied, b.stats
}

func (b *EventBus) ClearLogs() {
	b.mu.Lock()
	b.logs = b.logs[:0]
	b.mu.Unlock()
}

func (b *EventBus) Emit(ev AgentEvent) {
	b.mu.Lock()
	switch ev.Kind {
	case EventShot:
		b.stats.Shots++
	case EventUploadOK:
		b.stats.Uploaded++
	case EventUploadFail:
		b.stats.Failed++
	case EventPrintOK:
		b.stats.Printed++
	}
	if ev.Kind == EventLog {
		b.appendLogLocked(ev.Log)
	}
	fn := b.sendFn
	b.mu.Unlock()

	if fn != nil {
		fn(ev)
	}
}

func (b *EventBus) Log(tag string, level logLevel, msg string) {
	entry := LogEntry{
		Time:    time.Now(),
		Tag:     tag,
		Level:   level,
		Message: strings.TrimSpace(msg),
	}
	b.Emit(AgentEvent{Kind: EventLog, Log: entry})
}

func (b *EventBus) appendLogLocked(entry LogEntry) {
	if len(b.logs) >= maxLogEntries {
		copy(b.logs, b.logs[1:])
		b.logs[len(b.logs)-1] = entry
		return
	}
	b.logs = append(b.logs, entry)
}

// LogWriter adapts Go's standard logger output to EventBus.
type LogWriter struct {
	bus *EventBus
}

func (w LogWriter) Write(p []byte) (int, error) {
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
		w.bus.Log(tag, lvl, msg)
	}
	return len(p), nil
}

func parseLogLine(line string) (tag string, msg string, lvl logLevel) {
	tag = "agent"
	msg = line
	lvl = levelInfo

	lower := strings.ToLower(line)
	switch {
	case strings.Contains(lower, "error") || strings.Contains(lower, "fail") || strings.Contains(lower, "panic"):
		lvl = levelError
	case strings.Contains(lower, "warn") || strings.Contains(lower, "retry"):
		lvl = levelWarn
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
