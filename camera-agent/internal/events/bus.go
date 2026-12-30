package events

import (
	"fmt"
	"strings"
	"sync"
	"time"
)

const MaxLogEntries = 500

type Level string

const (
	LevelInfo  Level = "info"
	LevelWarn  Level = "warn"
	LevelError Level = "err"
)

type LogEntry struct {
	Time    time.Time
	Tag     string
	Level   Level
	Message string
}

func (l Level) Label() string {
	switch l {
	case LevelWarn:
		return "WARN"
	case LevelError:
		return "ERROR"
	default:
		return "INFO"
	}
}

func (e LogEntry) FormatPlain() string {
	return fmt.Sprintf("%s\t%s\t[%s]\t%s", e.Time.Format("2006-01-02 15:04:05.000"), e.Level.Label(), e.Tag, e.Message)
}

type Stats struct {
	Shots    int
	Uploaded int
	Failed   int
	Printed  int
}

type Kind string

const (
	KindLog        Kind = "log"
	KindShot       Kind = "shot"
	KindUploadOK   Kind = "upload_ok"
	KindUploadFail Kind = "upload_fail"
	KindPrintOK    Kind = "print_ok"
	KindSimClient  Kind = "sim_client"
)

type Event struct {
	Kind     Kind
	Log      LogEntry
	ClientIP string
}

// Bus dispatches runtime events to an optional subscriber (GUI/TUI)
// and keeps a bounded ring buffer of recent logs.
type Bus struct {
	mu     sync.Mutex
	logs   []LogEntry
	stats  Stats
	sendFn func(Event)
}

func NewBus() *Bus {
	return &Bus{
		logs: make([]LogEntry, 0, 128),
	}
}

func (b *Bus) SetSender(fn func(Event)) {
	b.mu.Lock()
	b.sendFn = fn
	b.mu.Unlock()
}

func (b *Bus) Snapshot() ([]LogEntry, Stats) {
	b.mu.Lock()
	defer b.mu.Unlock()
	copied := make([]LogEntry, len(b.logs))
	copy(copied, b.logs)
	return copied, b.stats
}

func (b *Bus) ClearLogs() {
	b.mu.Lock()
	b.logs = b.logs[:0]
	b.mu.Unlock()
}

func (b *Bus) Emit(ev Event) {
	b.mu.Lock()
	switch ev.Kind {
	case KindShot:
		b.stats.Shots++
	case KindUploadOK:
		b.stats.Uploaded++
	case KindUploadFail:
		b.stats.Failed++
	case KindPrintOK:
		b.stats.Printed++
	}
	if ev.Kind == KindLog {
		b.logs = append(b.logs, ev.Log)
		if len(b.logs) > MaxLogEntries {
			copy(b.logs, b.logs[len(b.logs)-MaxLogEntries:])
			b.logs = b.logs[:MaxLogEntries]
		}
	}
	fn := b.sendFn
	b.mu.Unlock()

	if fn != nil {
		fn(ev)
	}
}

func (b *Bus) Log(tag string, level Level, msg string) {
	b.Emit(Event{
		Kind: KindLog,
		Log: LogEntry{
			Time:    time.Now(),
			Tag:     tag,
			Level:   level,
			Message: strings.TrimSpace(msg),
		},
	})
}
