package camera

import (
	"context"
	"encoding/binary"
	"io"
	"net"
	"testing"
	"time"

	"photobooth-camera-agent/internal/events"
)

func TestPTPIPSimProfileIsolation(t *testing.T) {
	bus := events.NewBus()
	s1 := NewPTPIPSim("127.0.0.1:0", bus, nil)
	s2 := NewPTPIPSim("127.0.0.1:0", bus, nil)

	p, ok := s1.SetActiveProfile("sony-a7iii")
	if !ok || p.ID != "sony-a7iii" {
		t.Fatalf("expected sony-a7iii, got (%+v, %v)", p, ok)
	}
	if s2.ActiveProfile().ID != SimProfiles[0].ID {
		t.Fatalf("s2 profile leaked from s1: got %q", s2.ActiveProfile().ID)
	}
	if _, ok := s1.SetActiveProfile("nonexistent"); ok {
		t.Fatal("expected false for unknown profile id")
	}
	if s1.ActiveProfile().ID != "sony-a7iii" {
		t.Fatalf("unknown profile changed s1 state: got %q", s1.ActiveProfile().ID)
	}
}

func TestPTPIPSimRunCtxCancelAndMalformedPacket(t *testing.T) {
	bus := events.NewBus()
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatalf("listen: %v", err)
	}
	addr := ln.Addr().String()
	_ = ln.Close()

	sim := NewPTPIPSim(addr, bus, nil)
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()

	done := make(chan error, 1)
	go func() {
		done <- sim.Run(ctx)
	}()

	var conn net.Conn
	deadline := time.Now().Add(2 * time.Second)
	for time.Now().Before(deadline) {
		conn, err = net.DialTimeout("tcp", addr, 100*time.Millisecond)
		if err == nil {
			break
		}
		time.Sleep(15 * time.Millisecond)
	}
	if err != nil {
		t.Fatalf("failed to connect to ptpip sim: %v", err)
	}
	defer conn.Close()

	// Send malformed packet with pktLen = 4 (< 8).
	hdr := make([]byte, 8)
	binary.LittleEndian.PutUint32(hdr[0:4], 4)
	binary.LittleEndian.PutUint32(hdr[4:8], ptpipProbeRequest)
	_, _ = conn.Write(hdr)
	_ = conn.SetReadDeadline(time.Now().Add(1 * time.Second))
	buf := make([]byte, 1)
	if _, err := conn.Read(buf); err != io.EOF {
		t.Fatalf("expected EOF after malformed packet, got %v", err)
	}

	cancel()
	select {
	case err := <-done:
		if err != nil {
			t.Fatalf("Run returned error: %v", err)
		}
	case <-time.After(1 * time.Second):
		t.Fatal("Run did not stop promptly after ctx cancel")
	}
}
