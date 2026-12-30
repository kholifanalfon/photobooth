package camera

import (
	"context"
	"encoding/binary"
	"errors"
	"fmt"
	"io"
	"net"
	"sync"
	"time"
	"unicode/utf16"

	"photobooth-camera-agent/internal/events"
)

// SimProfile describes a simulated PTP/IP camera identity.
type SimProfile struct {
	ID              string `json:"id"`
	Manufacturer    string `json:"manufacturer"`
	Model           string `json:"model"`
	FriendlyName    string `json:"friendlyName"`
	FirmwareVersion string `json:"firmwareVersion"`
	SingleSession   bool   `json:"singleSession"`
	SupportsPreview bool   `json:"supportsPreview"`
	PreviewFPS      int    `json:"previewFps"`
}

// SimProfiles is the read-only catalog of simulated camera profiles.
var SimProfiles = []SimProfile{
	{
		ID:              "direct-mjpeg",
		Manufacturer:    "Photobooth",
		Model:           "Direct MJPEG",
		FriendlyName:    "Direct MJPEG (No gphoto2)",
		FirmwareVersion: "1.0.0-sim",
		SingleSession:   false,
		SupportsPreview: true,
		PreviewFPS:      30,
	},
	{
		ID:              "canon-70d",
		Manufacturer:    "Canon Inc.",
		Model:           "Canon EOS 70D",
		FriendlyName:    "Canon EOS 70D (Sim)",
		FirmwareVersion: "1.1.2-sim",
		SingleSession:   true,
		SupportsPreview: true,
		PreviewFPS:      12,
	},
	{
		ID:              "sony-a7iii",
		Manufacturer:    "Sony Corporation",
		Model:           "ILCE-7M3",
		FriendlyName:    "Sony A7 III (Sim)",
		FirmwareVersion: "4.01-sim",
		SingleSession:   false,
		SupportsPreview: true,
		PreviewFPS:      20,
	},
	{
		ID:              "nikon-z6",
		Manufacturer:    "Nikon Corporation",
		Model:           "NIKON Z 6",
		FriendlyName:    "Nikon Z6 (Sim)",
		FirmwareVersion: "3.60-sim",
		SingleSession:   false,
		SupportsPreview: true,
		PreviewFPS:      18,
	},
	{
		ID:              "fuji-xt4",
		Manufacturer:    "FUJIFILM",
		Model:           "X-T4",
		FriendlyName:    "Fujifilm X-T4 (Sim)",
		FirmwareVersion: "2.10-sim",
		SingleSession:   false,
		SupportsPreview: true,
		PreviewFPS:      15,
	},
}

const (
	ptpipInitCommandRequest uint32 = 1
	ptpipInitCommandAck     uint32 = 2
	ptpipInitEventRequest   uint32 = 3
	ptpipInitEventAck       uint32 = 4
	ptpipCmdRequest         uint32 = 6
	ptpipCmdResponse        uint32 = 7
	ptpipStartData          uint32 = 9
	ptpipEndData            uint32 = 12
	ptpipProbeRequest       uint32 = 13
	ptpipProbeResponse      uint32 = 14

	ptpOpGetDeviceInfo       uint16 = 0x1001
	ptpOpOpenSession         uint16 = 0x1002
	ptpOpCloseSession        uint16 = 0x1003
	ptpOpInitiateCapture     uint16 = 0x100E
	ptpOpCanonSetPropEx      uint16 = 0x9110
	ptpOpCanonSetRemoteMode  uint16 = 0x9114
	ptpOpCanonSetEventMode   uint16 = 0x9115
	ptpOpCanonGetEvent       uint16 = 0x9116
	ptpOpCanonGetViewFinder  uint16 = 0x9153
	ptpRespOK                uint16 = 0x2001
)

// PTPIPSim serves a simulated PTP/IP camera over TCP with owned profile state.
type PTPIPSim struct {
	addr      string
	bus       *events.Bus
	onCapture func()

	mu            sync.RWMutex
	active        SimProfile
	frameProvider func() []byte
}

// SetFrameProvider registers a callback returning the latest JPEG frame for vendor viewfinder opcodes.
func (s *PTPIPSim) SetFrameProvider(fn func() []byte) {
	s.mu.Lock()
	s.frameProvider = fn
	s.mu.Unlock()
}

// NewPTPIPSim constructs a new PTPIPSim bound to addr.
func NewPTPIPSim(addr string, bus *events.Bus, onCapture func()) *PTPIPSim {
	return &PTPIPSim{
		addr:      addr,
		bus:       bus,
		onCapture: onCapture,
		active:    SimProfiles[0],
	}
}

// Profiles returns a copy of the available camera profiles.
func (s *PTPIPSim) Profiles() []SimProfile {
	out := make([]SimProfile, len(SimProfiles))
	copy(out, SimProfiles)
	return out
}

// ActiveProfile returns the currently selected simulated camera profile.
func (s *PTPIPSim) ActiveProfile() SimProfile {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return s.active
}

// SetActiveProfile switches the active simulated camera profile by ID.
func (s *PTPIPSim) SetActiveProfile(id string) (SimProfile, bool) {
	for _, p := range SimProfiles {
		if p.ID == id {
			s.mu.Lock()
			s.active = p
			s.mu.Unlock()
			if s.bus != nil {
				s.bus.Log("ptpip", events.LevelInfo, fmt.Sprintf("switched active camera profile to %s (%s)", p.Model, p.ID))
			}
			return p, true
		}
	}
	return s.ActiveProfile(), false
}

// Run listens for PTP/IP connections until ctx is cancelled.
func (s *PTPIPSim) Run(ctx context.Context) error {
	ln, err := net.Listen("tcp", s.addr)
	if err != nil {
		if s.bus != nil {
			s.bus.Log("ptpip", events.LevelWarn, fmt.Sprintf("skipped listening on %s: %v", s.addr, err))
		}
		return nil
	}
	if s.bus != nil {
		s.bus.Log("ptpip", events.LevelInfo, fmt.Sprintf("%s simulator listening on %s", s.ActiveProfile().Model, ln.Addr().String()))
	}

	stopDone := make(chan struct{})
	go func() {
		select {
		case <-ctx.Done():
			_ = ln.Close()
		case <-stopDone:
		}
	}()
	defer func() {
		close(stopDone)
		_ = ln.Close()
	}()

	var nextConnID uint32 = 1
	for {
		conn, err := ln.Accept()
		if err != nil {
			if errors.Is(err, net.ErrClosed) || ctx.Err() != nil {
				return nil
			}
			continue
		}
		connID := nextConnID
		nextConnID++
		go s.handleConn(conn, connID)
	}
}

func writePTPIPPacket(w io.Writer, pktType uint32, payload []byte) error {
	hdr := make([]byte, 8)
	binary.LittleEndian.PutUint32(hdr[0:4], uint32(8+len(payload)))
	binary.LittleEndian.PutUint32(hdr[4:8], pktType)
	if _, err := w.Write(hdr); err != nil {
		return err
	}
	if len(payload) > 0 {
		_, err := w.Write(payload)
		return err
	}
	return nil
}

func ptpString(s string) []byte {
	if s == "" {
		return []byte{0}
	}
	u16 := utf16.Encode([]rune(s))
	buf := make([]byte, 1+(len(u16)+1)*2)
	buf[0] = byte(len(u16) + 1)
	for i, v := range u16 {
		binary.LittleEndian.PutUint16(buf[1+i*2:], v)
	}
	return buf
}

func (s *PTPIPSim) buildDeviceInfoPayload() []byte {
	var b []byte
	addU16 := func(v uint16) {
		tmp := make([]byte, 2)
		binary.LittleEndian.PutUint16(tmp, v)
		b = append(b, tmp...)
	}
	addU32 := func(v uint32) {
		tmp := make([]byte, 4)
		binary.LittleEndian.PutUint32(tmp, v)
		b = append(b, tmp...)
	}
	addU16Arr := func(arr []uint16) {
		addU32(uint32(len(arr)))
		for _, v := range arr {
			addU16(v)
		}
	}

	p := s.ActiveProfile()
	addU16(100) // StandardVersion 1.00
	addU32(0)   // VendorExtensionID
	addU16(100) // VendorExtensionVersion
	b = append(b, ptpString(p.FriendlyName)...)
	addU16(0) // FunctionalMode
	ops := []uint16{ptpOpGetDeviceInfo, ptpOpOpenSession, ptpOpCloseSession, 0x1004, ptpOpInitiateCapture}
	if p.ID == "canon-70d" {
		ops = append(ops, ptpOpCanonSetPropEx, ptpOpCanonSetRemoteMode, ptpOpCanonSetEventMode, ptpOpCanonGetEvent, ptpOpCanonGetViewFinder)
	}
	addU16Arr(ops)
	addU16Arr(nil) // EventsSupported
	addU16Arr(nil) // DevicePropertiesSupported
	addU16Arr([]uint16{0x3801}) // CaptureFormats: JPEG
	addU16Arr([]uint16{0x3801}) // ImageFormats: JPEG
	b = append(b, ptpString(p.Manufacturer)...)
	b = append(b, ptpString(p.Model)...)
	b = append(b, ptpString(p.FirmwareVersion)...)
	b = append(b, ptpString("000000000001")...)
	return b
}

func (s *PTPIPSim) handleConn(conn net.Conn, connID uint32) {
	defer conn.Close()
	hdr := make([]byte, 8)
	for {
		if _, err := io.ReadFull(conn, hdr); err != nil {
			return
		}
		pktLen := binary.LittleEndian.Uint32(hdr[0:4])
		pktType := binary.LittleEndian.Uint32(hdr[4:8])
		if pktLen < 8 || pktLen > 16*1024*1024 {
			return
		}
		payload := make([]byte, pktLen-8)
		if len(payload) > 0 {
			if _, err := io.ReadFull(conn, payload); err != nil {
				return
			}
		}

		switch pktType {
		case ptpipInitCommandRequest:
			p := s.ActiveProfile()
			ack := make([]byte, 4+16)
			binary.LittleEndian.PutUint32(ack[0:4], connID)
			copy(ack[4:20], []byte(p.ID+"-0000000000000000"))
			name := utf16.Encode([]rune(p.FriendlyName + "\x00"))
			nameBytes := make([]byte, len(name)*2)
			for i, v := range name {
				binary.LittleEndian.PutUint16(nameBytes[i*2:], v)
			}
			ack = append(ack, nameBytes...)
			ver := make([]byte, 4)
			binary.LittleEndian.PutUint32(ver, 0x00010000)
			ack = append(ack, ver...)
			if err := writePTPIPPacket(conn, ptpipInitCommandAck, ack); err != nil {
				return
			}

		case ptpipInitEventRequest:
			if err := writePTPIPPacket(conn, ptpipInitEventAck, nil); err != nil {
				return
			}

		case ptpipProbeRequest:
			if err := writePTPIPPacket(conn, ptpipProbeResponse, nil); err != nil {
				return
			}

		case ptpipCmdRequest:
			if len(payload) < 10 {
				continue
			}
			opcode := binary.LittleEndian.Uint16(payload[4:6])
			txID := binary.LittleEndian.Uint32(payload[6:10])
			switch opcode {
			case ptpOpGetDeviceInfo:
				data := s.buildDeviceInfoPayload()
				start := make([]byte, 12)
				binary.LittleEndian.PutUint32(start[0:4], txID)
				binary.LittleEndian.PutUint64(start[4:12], uint64(len(data)))
				if err := writePTPIPPacket(conn, ptpipStartData, start); err != nil {
					return
				}
				chunk := make([]byte, 4+len(data))
				binary.LittleEndian.PutUint32(chunk[0:4], txID)
				copy(chunk[4:], data)
				if err := writePTPIPPacket(conn, ptpipEndData, chunk); err != nil {
					return
				}
			case ptpOpOpenSession, ptpOpCloseSession:
				// Respond OK.
			case 0x1004, 0x1007: // GetStorageIDs / GetObjectHandles (return empty uint32 array)
				data := make([]byte, 4)
				start := make([]byte, 12)
				binary.LittleEndian.PutUint32(start[0:4], txID)
				binary.LittleEndian.PutUint64(start[4:12], uint64(len(data)))
				if err := writePTPIPPacket(conn, ptpipStartData, start); err != nil {
					return
				}
				chunk := make([]byte, 4+len(data))
				binary.LittleEndian.PutUint32(chunk[0:4], txID)
				copy(chunk[4:], data)
				if err := writePTPIPPacket(conn, ptpipEndData, chunk); err != nil {
					return
				}
			case ptpOpCanonSetRemoteMode, ptpOpCanonSetEventMode, ptpOpCanonSetPropEx:
				// Respond OK for Canon EOS liveview setup opcodes.
			case ptpOpCanonGetEvent:
				// Return empty Canon EOS event queue (uint32 count = 0).
				data := make([]byte, 4)
				start := make([]byte, 12)
				binary.LittleEndian.PutUint32(start[0:4], txID)
				binary.LittleEndian.PutUint64(start[4:12], uint64(len(data)))
				if err := writePTPIPPacket(conn, ptpipStartData, start); err != nil {
					return
				}
				chunk := make([]byte, 4+len(data))
				binary.LittleEndian.PutUint32(chunk[0:4], txID)
				copy(chunk[4:], data)
				if err := writePTPIPPacket(conn, ptpipEndData, chunk); err != nil {
					return
				}
			case ptpOpCanonGetViewFinder:
				if s.ActiveProfile().ID == "canon-70d" {
					s.mu.RLock()
					fp := s.frameProvider
					s.mu.RUnlock()
					var frame []byte
					if fp != nil {
						frame = fp()
					}
					if s.bus != nil {
						s.bus.Log("ptpip", events.LevelInfo, fmt.Sprintf("GetViewFinderData via gphoto2 (canon-70d, %d bytes)", len(frame)))
					}
					start := make([]byte, 12)
					binary.LittleEndian.PutUint32(start[0:4], txID)
					binary.LittleEndian.PutUint64(start[4:12], uint64(len(frame)))
					if err := writePTPIPPacket(conn, ptpipStartData, start); err != nil {
						return
					}
					chunk := make([]byte, 4+len(frame))
					binary.LittleEndian.PutUint32(chunk[0:4], txID)
					copy(chunk[4:], frame)
					if err := writePTPIPPacket(conn, ptpipEndData, chunk); err != nil {
						return
					}
				}
			case ptpOpInitiateCapture:
				if s.bus != nil {
					s.bus.Log("ptpip", events.LevelInfo, fmt.Sprintf("InitiateCapture received (tx=%d)", txID))
				}
				if s.onCapture != nil {
					go s.onCapture()
				}
			default:
				if s.bus != nil {
					s.bus.Log("ptpip", events.LevelWarn, fmt.Sprintf("unhandled opcode 0x%04X (tx=%d)", opcode, txID))
				}
			}
			resp := make([]byte, 6)
			binary.LittleEndian.PutUint16(resp[0:2], ptpRespOK)
			binary.LittleEndian.PutUint32(resp[2:6], txID)
			if err := writePTPIPPacket(conn, ptpipCmdResponse, resp); err != nil {
				return
			}
		}
		_ = conn.SetDeadline(time.Now().Add(5 * time.Minute))
	}
}
