package ftp

import (
	"bufio"
	"context"
	"errors"
	"fmt"
	"io"
	"net"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"photobooth-camera-agent/internal/events"
)

// Server is a minimal passive-mode FTP server for Wi-Fi camera tethering.
type Server struct {
	addr    string
	localIP string
	bus     *events.Bus

	mu        sync.RWMutex
	watchDir  string
	boundAddr string
}

// NewServer constructs an FTP Server writing received files into watchDir.
func NewServer(addr, watchDir, localIP string, bus *events.Bus) *Server {
	return &Server{
		addr:     addr,
		watchDir: watchDir,
		localIP:  localIP,
		bus:      bus,
	}
}

// SetWatchDir updates the directory where uploaded files are saved.
func (s *Server) SetWatchDir(dir string) {
	s.mu.Lock()
	s.watchDir = dir
	s.mu.Unlock()
}

func (s *Server) getWatchDir() string {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return s.watchDir
}

// Addr returns the bound listener address once Run has started listening.
func (s *Server) Addr() string {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return s.boundAddr
}

// Run listens for FTP connections until ctx is cancelled.
func (s *Server) Run(ctx context.Context) error {
	ln, err := net.Listen("tcp", s.addr)
	if err != nil {
		if s.bus != nil {
			s.bus.Log("ftp", events.LevelError, fmt.Sprintf("failed to listen on %s: %v", s.addr, err))
		}
		return fmt.Errorf("ftp listen %q: %w", s.addr, err)
	}

	s.mu.Lock()
	s.boundAddr = ln.Addr().String()
	s.mu.Unlock()

	if s.bus != nil {
		s.bus.Log("ftp", events.LevelInfo, fmt.Sprintf("Listening for camera Wi-Fi FTP on %s:2121 (user=photobooth pass=1234)", s.localIP))
	}

	stopDone := make(chan struct{})
	go func() {
		select {
		case <-ctx.Done():
			_ = ln.Close()
		case <-stopDone:
		}
	}()

	var wg sync.WaitGroup
	defer func() {
		close(stopDone)
		_ = ln.Close()
		wg.Wait()
	}()

	for {
		conn, err := ln.Accept()
		if err != nil {
			if errors.Is(err, net.ErrClosed) || ctx.Err() != nil {
				return nil
			}
			continue
		}
		wg.Add(1)
		go func(c net.Conn) {
			defer wg.Done()
			s.handleConn(c)
		}(conn)
	}
}

func (s *Server) handleConn(conn net.Conn) {
	defer conn.Close()
	write := func(line string) { _, _ = conn.Write([]byte(line + "\r\n")) }
	write("220 Photobooth Camera Agent FTP Ready")

	reader := bufio.NewReader(conn)
	var pasvLn net.Listener
	defer func() {
		if pasvLn != nil {
			_ = pasvLn.Close()
		}
	}()

	for {
		line, err := reader.ReadString('\n')
		if err != nil {
			break
		}
		line = strings.TrimSpace(line)
		if line == "" {
			continue
		}
		parts := strings.SplitN(line, " ", 2)
		cmd := strings.ToUpper(parts[0])
		arg := ""
		if len(parts) > 1 {
			arg = strings.TrimSpace(parts[1])
		}

		switch cmd {
		case "USER":
			write("331 Password required")
		case "PASS":
			write("230 Logged in")
		case "SYST":
			write("215 UNIX Type: L8")
		case "FEAT":
			write("211-Features:\r\n PASV\r\n UTF8\r\n211 End")
		case "TYPE", "CWD", "CDUP", "MODE", "STRU", "NOOP", "OPTS":
			write("200 OK")
		case "PWD", "XPWD":
			write(`257 "/" is current directory`)
		case "PASV":
			if pasvLn != nil {
				_ = pasvLn.Close()
			}
			ln, err := net.Listen("tcp", ":0")
			if err != nil {
				write("425 Can't open data connection")
				continue
			}
			pasvLn = ln
			port := ln.Addr().(*net.TCPAddr).Port
			ipParts := strings.Split(s.localIP, ".")
			if len(ipParts) != 4 {
				ipParts = []string{"127", "0", "0", "1"}
			}
			write(fmt.Sprintf("227 Entering Passive Mode (%s,%s,%s,%s,%d,%d)",
				ipParts[0], ipParts[1], ipParts[2], ipParts[3], port/256, port%256))
		case "STOR":
			if pasvLn == nil {
				write("425 Use PASV first")
				continue
			}
			write("150 Opening binary mode data connection")
			dataConn, err := pasvLn.Accept()
			_ = pasvLn.Close()
			pasvLn = nil
			if err != nil {
				write("425 Data connection failed")
				continue
			}
			safeName := filepath.Base(arg)
			if safeName == "" || safeName == "." || safeName == "/" {
				safeName = fmt.Sprintf("cam_%d.jpg", time.Now().UnixMilli())
			}
			dstPath := filepath.Join(s.getWatchDir(), safeName)
			out, err := os.Create(dstPath)
			if err != nil {
				_ = dataConn.Close()
				write("550 Cannot create file")
				continue
			}
			n, _ := io.Copy(out, dataConn)
			_ = out.Close()
			_ = dataConn.Close()
			if s.bus != nil {
				s.bus.Log("ftp", events.LevelInfo, fmt.Sprintf("Received from camera: %s (%d bytes)", safeName, n))
			}
			write("226 Transfer complete")
		case "QUIT":
			write("221 Goodbye")
			return
		default:
			write("202 Command not implemented")
		}
	}
}
