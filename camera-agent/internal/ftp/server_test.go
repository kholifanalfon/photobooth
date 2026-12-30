package ftp

import (
	"bufio"
	"context"
	"fmt"
	"net"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"testing"
	"time"

	"photobooth-camera-agent/internal/events"
)

func waitForAddr(t *testing.T, srv *Server) string {
	t.Helper()
	deadline := time.Now().Add(2 * time.Second)
	for time.Now().Before(deadline) {
		if addr := srv.Addr(); addr != "" {
			return addr
		}
		time.Sleep(10 * time.Millisecond)
	}
	t.Fatal("ftp server did not bind address in time")
	return ""
}

func TestFTPServerAuthStorAndTraversal(t *testing.T) {
	watchDir := t.TempDir()
	bus := events.NewBus()
	srv := NewServer("127.0.0.1:0", watchDir, "127.0.0.1", bus)

	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	done := make(chan error, 1)
	go func() { done <- srv.Run(ctx) }()

	addr := waitForAddr(t, srv)
	conn, err := net.DialTimeout("tcp", addr, 2*time.Second)
	if err != nil {
		t.Fatalf("dial ftp: %v", err)
	}
	defer conn.Close()
	r := bufio.NewReader(conn)

	readLine := func() string {
		t.Helper()
		line, err := r.ReadString('\n')
		if err != nil {
			t.Fatalf("read ftp line: %v", err)
		}
		return strings.TrimSpace(line)
	}
	send := func(cmd string) string {
		t.Helper()
		_, _ = fmt.Fprintf(conn, "%s\r\n", cmd)
		return readLine()
	}

	if got := readLine(); !strings.HasPrefix(got, "220") {
		t.Fatalf("greeting = %q, want 220", got)
	}
	if got := send("USER photobooth"); !strings.HasPrefix(got, "331") {
		t.Fatalf("USER = %q, want 331", got)
	}
	if got := send("PASS 1234"); !strings.HasPrefix(got, "230") {
		t.Fatalf("PASS = %q, want 230", got)
	}
	if got := send("STOR before_pasv.jpg"); !strings.HasPrefix(got, "425") {
		t.Fatalf("STOR before PASV = %q, want 425", got)
	}

	pasv := send("PASV")
	if !strings.HasPrefix(pasv, "227") {
		t.Fatalf("PASV = %q, want 227", pasv)
	}
	start := strings.Index(pasv, "(")
	end := strings.Index(pasv, ")")
	parts := strings.Split(pasv[start+1:end], ",")
	p1, _ := strconv.Atoi(parts[4])
	p2, _ := strconv.Atoi(parts[5])
	dataPort := p1*256 + p2

	dataConn, err := net.DialTimeout("tcp", fmt.Sprintf("127.0.0.1:%d", dataPort), 2*time.Second)
	if err != nil {
		t.Fatalf("dial data conn: %v", err)
	}
	if got := send("STOR ../../escape.jpg"); !strings.HasPrefix(got, "150") {
		t.Fatalf("STOR = %q, want 150", got)
	}
	_, _ = dataConn.Write([]byte("jpegdata"))
	_ = dataConn.Close()
	if got := readLine(); !strings.HasPrefix(got, "226") {
		t.Fatalf("STOR done = %q, want 226", got)
	}

	gotBytes, err := os.ReadFile(filepath.Join(watchDir, "escape.jpg"))
	if err != nil {
		t.Fatalf("expected sanitized file escape.jpg in watchDir: %v", err)
	}
	if string(gotBytes) != "jpegdata" {
		t.Fatalf("file content = %q, want jpegdata", string(gotBytes))
	}
	if _, err := os.Stat(filepath.Join(filepath.Dir(watchDir), "escape.jpg")); !os.IsNotExist(err) {
		t.Fatalf("path traversal escaped watchDir!")
	}

	if got := send("QUIT"); !strings.HasPrefix(got, "221") {
		t.Fatalf("QUIT = %q, want 221", got)
	}
	cancel()
	<-done
}

func TestFTPServerCtxCancel(t *testing.T) {
	srv := NewServer("127.0.0.1:0", t.TempDir(), "127.0.0.1", events.NewBus())
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan error, 1)
	go func() { done <- srv.Run(ctx) }()

	_ = waitForAddr(t, srv)
	cancel()

	select {
	case err := <-done:
		if err != nil {
			t.Fatalf("Run returned error: %v", err)
		}
	case <-time.After(1 * time.Second):
		t.Fatal("ftp server did not stop promptly on ctx cancel")
	}
}
