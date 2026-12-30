package main

import (
	"encoding/binary"
	"encoding/json"
	"io"
	"log"
	"net"
	"net/http"
	"sync"
	"time"
	"unicode/utf16"
)

type simCameraProfile struct {
	ID              string `json:"id"`
	Manufacturer    string `json:"manufacturer"`
	Model           string `json:"model"`
	FriendlyName    string `json:"friendlyName"`
	FirmwareVersion string `json:"firmwareVersion"`
	SingleSession   bool   `json:"singleSession"`
	SupportsPreview bool   `json:"supportsPreview"`
	PreviewFPS      int    `json:"previewFps"`
}

var simCameraProfiles = []simCameraProfile{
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

var (
	simProfileMu     sync.RWMutex
	activeSimProfile = simCameraProfiles[0]
)

func getActiveSimProfile() simCameraProfile {
	simProfileMu.RLock()
	defer simProfileMu.RUnlock()
	return activeSimProfile
}

func setActiveSimProfile(id string) (simCameraProfile, bool) {
	for _, p := range simCameraProfiles {
		if p.ID == id {
			simProfileMu.Lock()
			activeSimProfile = p
			simProfileMu.Unlock()
			log.Printf("[ptpip-sim] switched active camera profile to %s (%s)", p.Model, p.ID)
			return p, true
		}
	}
	return getActiveSimProfile(), false
}

func registerSimProfileRoutes(mux *http.ServeMux) {
	mux.HandleFunc("/api/sim/profile", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		if r.Method == http.MethodPost {
			var body struct {
				ID string `json:"id"`
			}
			_ = json.NewDecoder(r.Body).Decode(&body)
			p, ok := setActiveSimProfile(body.ID)
			if !ok {
				w.WriteHeader(http.StatusBadRequest)
				_ = json.NewEncoder(w).Encode(map[string]any{"error": "unknown camera profile", "profiles": simCameraProfiles})
				return
			}
			_ = json.NewEncoder(w).Encode(map[string]any{"active": p, "profiles": simCameraProfiles})
			return
		}
		_ = json.NewEncoder(w).Encode(map[string]any{"active": getActiveSimProfile(), "profiles": simCameraProfiles})
	})
}

const (
	ptpipInitCommandRequest  uint32 = 1
	ptpipInitCommandAck      uint32 = 2
	ptpipInitEventRequest    uint32 = 3
	ptpipInitEventAck        uint32 = 4
	ptpipCmdRequest          uint32 = 6
	ptpipCmdResponse         uint32 = 7
	ptpipStartData           uint32 = 9
	ptpipData                uint32 = 10
	ptpipEndData             uint32 = 12
	ptpipProbeRequest        uint32 = 13
	ptpipProbeResponse       uint32 = 14

	ptpOpGetDeviceInfo   uint16 = 0x1001
	ptpOpOpenSession     uint16 = 0x1002
	ptpOpCloseSession    uint16 = 0x1003
	ptpOpInitiateCapture uint16 = 0x100E
	ptpRespOK            uint16 = 0x2001
)

func startPTPIPSimServer(addr string, onCapture func()) {
	ln, err := net.Listen("tcp", addr)
	if err != nil {
		log.Printf("[ptpip-sim] skipped listening on %s: %v", addr, err)
		return
	}
	log.Printf("[ptpip-sim] Canon EOS 70D simulator listening on %s", addr)
	go func() {
		defer ln.Close()
		var nextConnID uint32 = 1
		for {
			conn, err := ln.Accept()
			if err != nil {
				return
			}
			connID := nextConnID
			nextConnID++
			go handlePTPIPConn(conn, connID, onCapture)
		}
	}()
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

func buildDeviceInfoPayload() []byte {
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

	p := getActiveSimProfile()
	addU16(100) // StandardVersion 1.00
	addU32(0)   // VendorExtensionID
	addU16(100) // VendorExtensionVersion
	b = append(b, ptpString(p.FriendlyName)...)
	addU16(0) // FunctionalMode
	addU16Arr([]uint16{ptpOpGetDeviceInfo, ptpOpOpenSession, ptpOpCloseSession, 0x1004, ptpOpInitiateCapture})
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

func handlePTPIPConn(conn net.Conn, connID uint32, onCapture func()) {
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
			p := getActiveSimProfile()
			ack := make([]byte, 4+16)
			binary.LittleEndian.PutUint32(ack[0:4], connID)
			// 16-byte GUID
			copy(ack[4:20], []byte(p.ID+"-0000000000000000"))
			name := utf16.Encode([]rune(p.FriendlyName + "\x00"))
			nameBytes := make([]byte, len(name)*2)
			for i, v := range name {
				binary.LittleEndian.PutUint16(nameBytes[i*2:], v)
			}
			ack = append(ack, nameBytes...)
			// ProtocolVersion 1.0 (0x00010000)
			ver := make([]byte, 4)
			binary.LittleEndian.PutUint32(ver, 0x00010000)
			ack = append(ack, ver...)
			_ = writePTPIPPacket(conn, ptpipInitCommandAck, ack)

		case ptpipInitEventRequest:
			_ = writePTPIPPacket(conn, ptpipInitEventAck, nil)

		case ptpipProbeRequest:
			_ = writePTPIPPacket(conn, ptpipProbeResponse, nil)

		case ptpipCmdRequest:
			if len(payload) < 10 {
				continue
			}
			opcode := binary.LittleEndian.Uint16(payload[4:6])
			txID := binary.LittleEndian.Uint32(payload[6:10])
			switch opcode {
			case ptpOpGetDeviceInfo:
				data := buildDeviceInfoPayload()
				start := make([]byte, 12)
				binary.LittleEndian.PutUint32(start[0:4], txID)
				binary.LittleEndian.PutUint64(start[4:12], uint64(len(data)))
				_ = writePTPIPPacket(conn, ptpipStartData, start)
				chunk := make([]byte, 4+len(data))
				binary.LittleEndian.PutUint32(chunk[0:4], txID)
				copy(chunk[4:], data)
				_ = writePTPIPPacket(conn, ptpipEndData, chunk)
			case 0x1004: // GetStorageIDs (return empty array)
				data := make([]byte, 4) // count = 0
				start := make([]byte, 12)
				binary.LittleEndian.PutUint32(start[0:4], txID)
				binary.LittleEndian.PutUint64(start[4:12], uint64(len(data)))
				_ = writePTPIPPacket(conn, ptpipStartData, start)
				chunk := make([]byte, 4+len(data))
				binary.LittleEndian.PutUint32(chunk[0:4], txID)
				copy(chunk[4:], data)
				_ = writePTPIPPacket(conn, ptpipEndData, chunk)
			case ptpOpInitiateCapture:
				log.Printf("[ptpip-sim] InitiateCapture received (tx=%d)", txID)
				if onCapture != nil {
					go onCapture()
				}
			}
			resp := make([]byte, 6)
			binary.LittleEndian.PutUint16(resp[0:2], ptpRespOK)
			binary.LittleEndian.PutUint32(resp[2:6], txID)
			_ = writePTPIPPacket(conn, ptpipCmdResponse, resp)
		}
		_ = conn.SetDeadline(time.Now().Add(5 * time.Minute))
	}
}
