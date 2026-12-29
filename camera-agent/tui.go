package main

import (
	"fmt"
	"os"
	"runtime"
	"strings"
	"time"

	"github.com/charmbracelet/bubbles/spinner"
	"github.com/charmbracelet/bubbles/textinput"
	"github.com/charmbracelet/bubbles/viewport"
	tea "github.com/charmbracelet/bubbletea"
	"github.com/charmbracelet/lipgloss"
)

type tuiView int

const (
	viewWizard tuiView = iota
	viewDashboard
	viewGphoto
)

type wizardStep int

const (
	stepHTTPS wizardStep = iota
	stepCertRegen
	stepCameraMode
	stepCameraIP
	stepPrinter
)

type gphotoTab int

const (
	tabDetect gphotoTab = iota
	tabList
	tabAbilities
	tabSummary
	tabPTPIP
)

var (
	colorAmber = lipgloss.AdaptiveColor{Light: "#111111", Dark: "#FFFFFF"}
	colorGreen = lipgloss.AdaptiveColor{Light: "#2E7D32", Dark: "#5FAF5F"}
	colorRed   = lipgloss.AdaptiveColor{Light: "#C62828", Dark: "#D75F5F"}
	colorMuted = lipgloss.AdaptiveColor{Light: "#6E6E6E", Dark: "#767676"}
	colorText  = lipgloss.AdaptiveColor{Light: "#1F1F1F", Dark: "#E5E5E5"}
	colorDim   = lipgloss.AdaptiveColor{Light: "#8A8A8A", Dark: "#585858"}

	styleTitle = lipgloss.NewStyle().Bold(true).Foreground(colorAmber)
	styleBold  = lipgloss.NewStyle().Bold(true).Foreground(colorText)
	styleMuted = lipgloss.NewStyle().Foreground(colorMuted)
	styleDim   = lipgloss.NewStyle().Foreground(colorDim)
	styleGreen = lipgloss.NewStyle().Foreground(colorGreen).Bold(true)
	styleRed   = lipgloss.NewStyle().Foreground(colorRed).Bold(true)
	styleAmber = lipgloss.NewStyle().Foreground(colorAmber).Bold(true)

	stylePanel = lipgloss.NewStyle().
			Border(lipgloss.NormalBorder()).
			BorderForeground(colorDim).
			Padding(0, 1)

	stylePanelFocus = lipgloss.NewStyle().
			Border(lipgloss.NormalBorder()).
			BorderForeground(colorAmber).
			Padding(0, 1)

	styleTabActive = lipgloss.NewStyle().
			Bold(true).
			Foreground(lipgloss.AdaptiveColor{Light: "#FFFFFF", Dark: "#111111"}).
			Background(colorAmber).
			Padding(0, 1)

	styleTabInactive = lipgloss.NewStyle().
				Foreground(colorMuted).
				Padding(0, 1)
)

type gphotoDoneMsg struct {
	res gphotoResult
}

type agentEventMsg struct {
	ev AgentEvent
}

type tuiModel struct {
	cfg        *Config
	localIP    string
	gphotoPath string
	gphotoSrc  string
	bus        *EventBus
	onStart    func(*Config)
	onSimTest  func()

	view       tuiView
	prevView   tuiView
	width      int
	height     int
	started    bool
	quitting   bool
	pauseLog   bool
	focusRight bool

	// Wizard state
	step          wizardStep
	httpsYes      bool
	regenCertYes  bool
	hasOldCert    bool
	camModeIdx    int
	printYes      bool
	camIPInput    textinput.Model
	wizardTestMsg string
	wizardTesting bool

	// Dashboard state
	logViewport viewport.Model
	logs        []LogEntry
	stats       AgentStats
	httpPortErr bool
	ftpPortErr  bool
	simClientIP string

	// gphoto2 diagnostics state
	gTab            gphotoTab
	gSpinner        spinner.Model
	gLoading        bool
	gViewport       viewport.Model
	gSearchInput    textinput.Model
	gPTPIPInput     textinput.Model
	gCamerasAll     []string
	gCamerasLoaded  bool
	gListIdx        int
	gSelectedCamera string
	ptpipTested     bool
	ptpipOK         bool
	ptpipLastErr    string
	gOutputs        map[gphotoTab]string
	gErrors         map[gphotoTab]error
	gDurations      map[gphotoTab]time.Duration
	gSearchFocused  bool
	gPTPIPFocused   bool
}

var cameraModeOptions = []selectItem{
	{Label: "ftp", Desc: "Wi-Fi FTP (foto dikirim otomatis ke tether-inbox)", Value: "ftp"},
	{Label: "ptpip", Desc: "Wi-Fi PTP/IP (trigger & download via gphoto2)", Value: "ptpip"},
	{Label: "hybrid", Desc: "Trigger via PTP/IP + foto HD via Wi-Fi FTP", Value: "hybrid"},
}

func newTUIModel(cfg *Config, localIP string, bus *EventBus, showWizard bool, onStart func(*Config), onSimTest ...func()) tuiModel {
	gPath, gSrc := resolveGphoto2Path()

	_, cErr := os.Stat(cfg.TLSCert)
	_, kErr := os.Stat(cfg.TLSKey)
	hasOldCert := cErr == nil && kErr == nil

	camIP := textinput.New()
	camIP.Placeholder = "192.168.122.1"
	camIP.SetValue(cfg.CameraIP)
	camIP.CharLimit = 64
	camIP.Width = 32

	search := textinput.New()
	search.Placeholder = "cari kamera (contoh: Sony A7, Canon EOS, Nikon)..."
	search.CharLimit = 80
	search.Width = 44

	ptpipIP := textinput.New()
	ptpipIP.Placeholder = "192.168.122.1"
	ptpipIP.SetValue(cfg.CameraIP)
	ptpipIP.CharLimit = 64
	ptpipIP.Width = 28

	sp := spinner.New()
	sp.Spinner = spinner.Dot
	sp.Style = styleAmber

	lvp := viewport.New(60, 12)
	gvp := viewport.New(76, 14)

	logs, stats := bus.Snapshot()

	modeIdx := 0
	for i, m := range cameraModeOptions {
		if m.Value == cfg.CameraMode {
			modeIdx = i
			break
		}
	}

		cfg.UseHTTPS = true
		initialView := viewDashboard
	if showWizard {
		initialView = viewWizard
	}

	m := tuiModel{
		cfg:          cfg,
		localIP:      localIP,
		gphotoPath:   gPath,
		gphotoSrc:    gSrc,
		bus:          bus,
		onStart:      onStart,
		onSimTest: func() {
			if len(onSimTest) > 0 && onSimTest[0] != nil {
				onSimTest[0]()
			}
		},
		view:         initialView,
		prevView:     initialView,
		width:        100,
		height:       30,
		step:         stepCameraMode,
		httpsYes:     true,
		hasOldCert:   hasOldCert,
		camModeIdx:   modeIdx,
		printYes:     cfg.EnablePrint,
		camIPInput:   camIP,
		logViewport:  lvp,
		logs:         logs,
		stats:        stats,
		gTab:         tabDetect,
		gSpinner:     sp,
		gViewport:    gvp,
		gSearchInput: search,
		gPTPIPInput:  ptpipIP,
		gOutputs:     make(map[gphotoTab]string),
		gErrors:      make(map[gphotoTab]error),
		gDurations:   make(map[gphotoTab]time.Duration),
	}
	m.refreshLogViewport()
	return m
}

func (m tuiModel) Init() tea.Cmd {
	if m.view == viewDashboard && m.onStart != nil {
		m.onStart(m.cfg)
	}
	return m.gSpinner.Tick
}

type updateDoneMsg struct {
	err error
}

func runUpdateCmd() tea.Cmd {
	return func() tea.Msg {
		return updateDoneMsg{err: runSelfUpdate()}
	}
}

func (m tuiModel) runGphotoAsync(tab gphotoTab) tea.Cmd {
	path := m.gphotoPath
	ip := strings.TrimSpace(m.gPTPIPInput.Value())
	if ip == "" {
		ip = strings.TrimSpace(m.cfg.CameraIP)
	}
	return func() tea.Msg {
		var res gphotoResult
		switch tab {
		case tabDetect:
			res = runGphotoCommand(path, "auto-detect", "--auto-detect")
		case tabList:
			res = runGphotoCommand(path, "list-cameras", "--list-cameras")
		case tabAbilities:
			if m.gSelectedCamera != "" {
				res = runGphotoCommand(path, "abilities", "--camera", m.gSelectedCamera, "--port=usb:", "--abilities")
			} else {
				res = runGphotoCommand(path, "abilities", "--abilities")
			}
		case tabSummary:
			if ip != "" && (m.cfg.CameraMode == "ptpip" || m.cfg.CameraMode == "hybrid") {
				res = runGphotoCommand(path, "summary", "--port=ptpip:"+ip, "--summary")
			} else {
				res = runGphotoCommand(path, "summary", "--summary")
			}
		case tabPTPIP:
			if ip == "" {
				res = gphotoResult{
					Action: "ptpip-test",
					Err:    fmt.Errorf("IP kamera belum diisi"),
				}
			} else {
				if err := ensureGphotoDaemon(ip); err != nil {
					res = gphotoResult{
						Action: "ptpip-test",
						Err:    err,
					}
				} else {
					res = gphotoResult{
						Action: "ptpip-test",
						Output: fmt.Sprintf("gphoto-daemon dijalankan di jendela terpisah untuk ptpip:%s\nKoneksi akan tetap hidup meskipun photobooth-agent di-update/restart.", ip),
					}
				}
			}
		}
		return gphotoDoneMsg{res: res}
	}
}

func (m tuiModel) runWizardPTPIPTest(ip string) tea.Cmd {
	path := m.gphotoPath
	return func() tea.Msg {
		res := runGphotoCommand(path, "wizard-ptpip", "--port=ptpip:"+ip, "--summary")
		return gphotoDoneMsg{res: res}
	}
}

func (m tuiModel) Update(msg tea.Msg) (tea.Model, tea.Cmd) {
	var cmds []tea.Cmd

	switch msg := msg.(type) {
	case tea.WindowSizeMsg:
		m.width = msg.Width
		m.height = msg.Height
		m.resizeViewports()
		m.refreshLogViewport()
		if m.view == viewGphoto {
			m.refreshGphotoViewport()
		}
		return m, nil

	case spinner.TickMsg:
		var cmd tea.Cmd
		m.gSpinner, cmd = m.gSpinner.Update(msg)
		return m, cmd

	case updateDoneMsg:
		if msg.err != nil {
			m.logs = append(m.logs, LogEntry{Time: time.Now(), Tag: "update", Level: levelError, Message: fmt.Sprintf("gagal: %v", msg.err)})
			m.refreshLogViewport()
			return m, nil
		}
		m.logs = append(m.logs, LogEntry{Time: time.Now(), Tag: "update", Level: levelInfo, Message: "selesai! Merestart photobooth-agent..."})
		m.refreshLogViewport()
		_ = reexecSelf()
		return m, tea.Quit

	case agentEventMsg:
		switch msg.ev.Kind {
		case EventShot:
			m.stats.Shots++
		case EventUploadOK:
			m.stats.Uploaded++
		case EventUploadFail:
			m.stats.Failed++
		case EventPrintOK:
			m.stats.Printed++
		case EventSimClient:
			m.simClientIP = msg.ev.ClientIP
		case EventLog:
			lowerMsg := strings.ToLower(msg.ev.Log.Message)
			if strings.Contains(lowerMsg, "address already in use") || strings.Contains(lowerMsg, "bind:") {
				if msg.ev.Log.Tag == "ftp" || strings.Contains(lowerMsg, ":2121") {
					m.ftpPortErr = true
				}
				if msg.ev.Log.Tag == "http" || strings.Contains(lowerMsg, ":"+m.cfg.SimPort) {
					m.httpPortErr = true
				}
			}
			if len(m.logs) >= maxLogEntries {
				m.logs = append(m.logs[1:], msg.ev.Log)
			} else {
				m.logs = append(m.logs, msg.ev.Log)
			}
			m.refreshLogViewport()
		}
		return m, nil

	case gphotoDoneMsg:
		if msg.res.Action == "wizard-ptpip" {
			m.wizardTesting = false
			m.ptpipTested = true
			if msg.res.Err != nil {
				m.ptpipOK = false
				m.ptpipLastErr = msg.res.Err.Error()
				m.wizardTestMsg = styleRed.Render("× gagal: ") + msg.res.Err.Error()
			} else {
				m.ptpipOK = true
				m.ptpipLastErr = ""
				m.wizardTestMsg = styleGreen.Render("✓ terhubung") + styleMuted.Render(fmt.Sprintf(" (%s)", msg.res.Duration.Round(time.Millisecond)))
			}
			return m, nil
		}

		m.gLoading = false
		tab := tabFromAction(msg.res.Action)
		m.gErrors[tab] = msg.res.Err
		m.gDurations[tab] = msg.res.Duration
		if msg.res.Action == "ptpip-test" {
			m.ptpipTested = true
			if msg.res.Err != nil {
				m.ptpipOK = false
				m.ptpipLastErr = msg.res.Err.Error()
			} else {
				m.ptpipOK = true
				m.ptpipLastErr = ""
			}
		}
		if msg.res.Action == "list-cameras" && msg.res.Err == nil {
			m.gCamerasAll = msg.res.Cameras
			m.gCamerasLoaded = true
		} else {
			m.gOutputs[tab] = msg.res.Output
		}
		m.refreshGphotoViewport()
		return m, nil

	case tea.KeyMsg:
		if msg.String() == "ctrl+c" {
			m.quitting = true
			return m, tea.Quit
		}

		switch m.view {
		case viewWizard:
			return m.updateWizard(msg)
		case viewDashboard:
			return m.updateDashboard(msg)
		case viewGphoto:
			return m.updateGphoto(msg)
		}
	}

	return m, tea.Batch(cmds...)
}

func tabFromAction(action string) gphotoTab {
	switch action {
	case "auto-detect":
		return tabDetect
	case "list-cameras":
		return tabList
	case "abilities":
		return tabAbilities
	case "summary":
		return tabSummary
	case "ptpip-test":
		return tabPTPIP
	default:
		return tabDetect
	}
}

func (m tuiModel) updateWizard(msg tea.KeyMsg) (tea.Model, tea.Cmd) {
	if msg.String() == "g" && !m.camIPInput.Focused() {
		m.prevView = viewWizard
		m.view = viewGphoto
		m.resizeViewports()
		if !m.gLoading && m.gOutputs[m.gTab] == "" && m.gErrors[m.gTab] == nil && !(m.gTab == tabList && m.gCamerasLoaded) {
			m.gLoading = true
			return m, m.runGphotoAsync(m.gTab)
		}
		return m, nil
	}

	switch m.step {
	case stepHTTPS:
		switch msg.String() {
		case "left", "h", "y":
			m.httpsYes = true
		case "right", "l", "n":
			m.httpsYes = false
		case "enter":
			m.cfg.UseHTTPS = m.httpsYes
			if m.httpsYes && m.hasOldCert {
				m.step = stepCertRegen
			} else {
				m.step = stepCameraMode
			}
		case "q":
			m.quitting = true
			return m, tea.Quit
		}

	case stepCertRegen:
		switch msg.String() {
		case "left", "h", "y":
			m.regenCertYes = true
		case "right", "l", "n":
			m.regenCertYes = false
		case "esc", "backspace":
			m.step = stepHTTPS
		case "enter":
			if m.regenCertYes {
				_ = os.Remove(m.cfg.TLSCert)
				_ = os.Remove(m.cfg.TLSKey)
			}
			m.step = stepCameraMode
		}

	case stepCameraMode:
		switch msg.String() {
		case "up", "k":
			if m.camModeIdx > 0 {
				m.camModeIdx--
			}
		case "down", "j":
			if m.camModeIdx < len(cameraModeOptions)-1 {
				m.camModeIdx++
			}
		case "esc", "backspace":
			m.quitting = true
			return m, tea.Quit
		case "enter":
			m.cfg.CameraMode = cameraModeOptions[m.camModeIdx].Value
			if m.cfg.CameraMode == "ptpip" || m.cfg.CameraMode == "hybrid" {
				m.step = stepCameraIP
				m.camIPInput.Focus()
				return m, textinput.Blink
			}
			m.step = stepPrinter
		}

	case stepCameraIP:
		switch msg.String() {
		case "esc":
			m.camIPInput.Blur()
			m.step = stepCameraMode
			return m, nil
		case "enter":
			m.cfg.CameraIP = strings.TrimSpace(m.camIPInput.Value())
			m.gPTPIPInput.SetValue(m.cfg.CameraIP)
			m.camIPInput.Blur()
			m.step = stepPrinter
			return m, nil
		case "tab":
			ip := strings.TrimSpace(m.camIPInput.Value())
			if m.simClientIP != "" && (ip == "" || ip == m.simClientIP) {
				if m.onSimTest != nil {
					m.onSimTest()
				}
				m.wizardTestMsg = styleGreen.Render("✓ trigger dikirim ke HP Camera Simulator (" + m.simClientIP + ")")
				return m, nil
			}
			if ip != "" && !m.wizardTesting {
				m.wizardTesting = true
				m.wizardTestMsg = ""
				return m, m.runWizardPTPIPTest(ip)
			}
		default:
			var cmd tea.Cmd
			m.camIPInput, cmd = m.camIPInput.Update(msg)
			return m, cmd
		}

	case stepPrinter:
		switch msg.String() {
		case "left", "h", "y":
			m.printYes = true
		case "right", "l", "n":
			m.printYes = false
		case "esc", "backspace":
			if m.cfg.CameraMode == "ptpip" || m.cfg.CameraMode == "hybrid" {
				m.step = stepCameraIP
				m.camIPInput.Focus()
				return m, textinput.Blink
			}
			m.step = stepCameraMode
		case "enter":
			m.cfg.EnablePrint = m.printYes
			m.view = viewDashboard
			m.prevView = viewDashboard
			m.resizeViewports()
			if !m.started && m.onStart != nil {
				m.started = true
				m.onStart(m.cfg)
			}
			m.refreshLogViewport()
			return m, nil
		}
	}
	return m, nil
}

func (m tuiModel) updateDashboard(msg tea.KeyMsg) (tea.Model, tea.Cmd) {
	switch msg.String() {
	case "q":
		m.quitting = true
		return m, tea.Quit
	case "tab":
		m.focusRight = !m.focusRight
	case "c":
		m.bus.ClearLogs()
		m.logs = nil
		m.refreshLogViewport()
	case "p":
		m.pauseLog = !m.pauseLog
		if !m.pauseLog {
			m.logViewport.GotoBottom()
		}
	case "m":
		modes := []string{"ftp", "hybrid", "ptpip"}
		cur := strings.ToLower(strings.TrimSpace(m.cfg.CameraMode))
		next := modes[0]
		for i, md := range modes {
			if md == cur {
				next = modes[(i+1)%len(modes)]
				break
			}
		}
		m.cfg.CameraMode = next
		setRuntimeCameraMode(next)
		m.logs = append(m.logs, LogEntry{Time: time.Now(), Tag: "cam", Level: levelInfo, Message: fmt.Sprintf("mode kamera diubah ke %s", next)})
		m.refreshLogViewport()
		return m, nil
	case "u":
		m.logs = append(m.logs, LogEntry{Time: time.Now(), Tag: "update", Level: levelWarn, Message: "mengunduh versi terbaru dari GitHub Release..."})
		m.refreshLogViewport()
		return m, runUpdateCmd()
	case "g":
		m.prevView = viewDashboard
		m.view = viewGphoto
		m.resizeViewports()
		if !m.gLoading && m.gOutputs[m.gTab] == "" && m.gErrors[m.gTab] == nil && !(m.gTab == tabList && m.gCamerasLoaded) {
			m.gLoading = true
			return m, m.runGphotoAsync(m.gTab)
		}
		return m, nil
	case "up", "k", "down", "j", "pgup", "pgdown", "home", "end":
		var cmd tea.Cmd
		m.logViewport, cmd = m.logViewport.Update(msg)
		return m, cmd
	}
	return m, nil
}

func (m tuiModel) updateGphoto(msg tea.KeyMsg) (tea.Model, tea.Cmd) {
	// Focused text inputs capture keys directly
	if m.gSearchFocused {
		switch msg.String() {
		case "esc", "enter":
			m.gSearchFocused = false
			m.gSearchInput.Blur()
			return m, nil
		default:
			var cmd tea.Cmd
			m.gSearchInput, cmd = m.gSearchInput.Update(msg)
			m.gListIdx = 0
			m.refreshGphotoViewport()
			return m, cmd
		}
	}
	if m.gPTPIPFocused {
		switch msg.String() {
		case "esc":
			m.gPTPIPFocused = false
			m.gPTPIPInput.Blur()
			return m, nil
		case "enter":
			m.gPTPIPFocused = false
			m.gPTPIPInput.Blur()
			m.cfg.CameraIP = strings.TrimSpace(m.gPTPIPInput.Value())
			m.gLoading = true
			return m, m.runGphotoAsync(tabPTPIP)
		default:
			var cmd tea.Cmd
			m.gPTPIPInput, cmd = m.gPTPIPInput.Update(msg)
			return m, cmd
		}
	}

	switch msg.String() {
	case "q", "esc":
		m.view = m.prevView
		m.resizeViewports()
		return m, nil
	case "1":
		return m.switchGphotoTab(tabDetect)
	case "2":
		return m.switchGphotoTab(tabList)
	case "3":
		return m.switchGphotoTab(tabAbilities)
	case "4":
		return m.switchGphotoTab(tabSummary)
	case "5":
		return m.switchGphotoTab(tabPTPIP)
	case "left", "h":
		if m.gTab > tabDetect {
			return m.switchGphotoTab(m.gTab - 1)
		}
	case "right", "l", "tab":
		if m.gTab < tabPTPIP {
			return m.switchGphotoTab(m.gTab + 1)
		}
		return m.switchGphotoTab(tabDetect)
	case "r":
		if !m.gLoading {
			m.gLoading = true
			return m, m.runGphotoAsync(m.gTab)
		}
	case "/":
		if m.gTab == tabList {
			m.gSearchFocused = true
			m.gSearchInput.Focus()
			return m, textinput.Blink
		}
		if m.gTab == tabPTPIP {
			m.gPTPIPFocused = true
			m.gPTPIPInput.Focus()
			return m, textinput.Blink
		}
	case "enter":
		if m.gTab == tabList && m.gCamerasLoaded {
			filtered := filterCameras(m.gCamerasAll, m.gSearchInput.Value())
			if len(filtered) > 0 {
				if m.gListIdx >= len(filtered) {
					m.gListIdx = 0
				}
				m.gSelectedCamera = filtered[m.gListIdx]
				m.gTab = tabAbilities
				m.gOutputs[tabAbilities] = ""
				m.gErrors[tabAbilities] = nil
				m.gLoading = true
				m.resizeViewports()
				return m, m.runGphotoAsync(tabAbilities)
			}
		}
	case "up", "k":
		if m.gTab == tabList && m.gCamerasLoaded {
			if m.gListIdx > 0 {
				m.gListIdx--
				m.refreshGphotoViewport()
			}
			return m, nil
		}
		var cmd tea.Cmd
		m.gViewport, cmd = m.gViewport.Update(msg)
		return m, cmd
	case "down", "j":
		if m.gTab == tabList && m.gCamerasLoaded {
			filtered := filterCameras(m.gCamerasAll, m.gSearchInput.Value())
			if m.gListIdx < len(filtered)-1 {
				m.gListIdx++
				m.refreshGphotoViewport()
			}
			return m, nil
		}
		var cmd tea.Cmd
		m.gViewport, cmd = m.gViewport.Update(msg)
		return m, cmd
	case "pgup", "pgdown", "home", "end":
		var cmd tea.Cmd
		m.gViewport, cmd = m.gViewport.Update(msg)
		return m, cmd
	}
	return m, nil
}

func (m tuiModel) switchGphotoTab(tab gphotoTab) (tea.Model, tea.Cmd) {
	m.gTab = tab
	m.gSearchFocused = false
	m.gPTPIPFocused = false
	m.gSearchInput.Blur()
	m.gPTPIPInput.Blur()
	m.resizeViewports()
	m.refreshGphotoViewport()

	alreadyLoaded := (tab == tabList && m.gCamerasLoaded) || (tab != tabList && (m.gOutputs[tab] != "" || m.gErrors[tab] != nil))
	if !alreadyLoaded && !m.gLoading && tab != tabPTPIP {
		m.gLoading = true
		return m, m.runGphotoAsync(tab)
	}
	return m, nil
}

func (m *tuiModel) resizeViewports() {
	if m.width < 40 {
		m.width = 40
	}
	if m.height < 16 {
		m.height = 16
	}

	if m.width >= 90 {
		leftW := 34
		rightW := m.width - leftW - 6
		if rightW < 30 {
			rightW = 30
		}
		h := m.height - 9
		if h < 6 {
			h = 6
		}
		m.logViewport.Width = rightW
		m.logViewport.Height = h
	} else {
		w := m.width - 6
		h := m.height - 15
		if h < 5 {
			h = 5
		}
		m.logViewport.Width = w
		m.logViewport.Height = h
	}

	gW := m.width - 6
	gH := m.height - 10
	if m.gTab == tabList || m.gTab == tabPTPIP {
		gH -= 2
	}
	if gH < 5 {
		gH = 5
	}
	m.gViewport.Width = gW
	m.gViewport.Height = gH
	searchW := gW - 24
	if searchW < 16 {
		searchW = 16
	}
	if searchW > 52 {
		searchW = 52
	}
	m.gSearchInput.Width = searchW
}

func (m *tuiModel) refreshLogViewport() {
	lines := make([]string, 0, len(m.logs))
	for _, entry := range m.logs {
		ts := styleMuted.Render(entry.Time.Format("15:04:05"))
		tagStyle := styleAmber
		switch entry.Tag {
		case "cloud", "print":
			tagStyle = styleGreen
		case "ftp", "cam", "http":
			tagStyle = styleMuted
		case "err":
			tagStyle = styleRed
		}
		msgStyle := styleBold
		if entry.Level == levelError {
			msgStyle = styleRed
		} else if entry.Level == levelWarn {
			msgStyle = styleAmber
		} else {
			msgStyle = lipgloss.NewStyle().Foreground(colorText)
		}
		tag := tagStyle.Render(fmt.Sprintf("[%-5s]", entry.Tag))
		lines = append(lines, fmt.Sprintf("%s %s %s", ts, tag, msgStyle.Render(entry.Message)))
	}
	if len(lines) == 0 {
		lines = append(lines, styleMuted.Render("Menunggu aktivitas kamera, FTP, atau printer..."))
	}
	content := strings.Join(lines, "\n")
	if m.logViewport.Width > 10 {
		content = lipgloss.NewStyle().Width(m.logViewport.Width).Render(content)
	}
	m.logViewport.SetContent(content)
	if !m.pauseLog {
		m.logViewport.GotoBottom()
	}
}

func (m *tuiModel) refreshGphotoViewport() {
	if m.gTab == tabList {
		if m.gErrors[tabList] != nil {
			m.gViewport.SetContent(styleRed.Render("× Gagal memuat daftar kamera:\n") + m.gErrors[tabList].Error())
			return
		}
		if !m.gCamerasLoaded {
			m.gViewport.SetContent(styleMuted.Render("Tekan [r] untuk memuat daftar kamera dari gphoto2 --list-cameras"))
			return
		}
		filtered := filterCameras(m.gCamerasAll, m.gSearchInput.Value())
		if len(filtered) == 0 {
			m.gViewport.SetContent(styleAmber.Render("Tidak ada kamera yang cocok dengan pencarian."))
			return
		}
		if m.gListIdx >= len(filtered) {
			m.gListIdx = len(filtered) - 1
		}
		if m.gListIdx < 0 {
			m.gListIdx = 0
		}
		rows := make([]string, len(filtered))
		for i, name := range filtered {
			if i == m.gListIdx {
				rows[i] = styleAmber.Render("› " + name)
			} else {
				rows[i] = "  " + name
			}
		}
		m.gViewport.SetContent(strings.Join(rows, "\n"))
		// Keep highlighted row visible in viewport
		h := m.gViewport.Height
		if h > 0 {
			if m.gListIdx < m.gViewport.YOffset {
				m.gViewport.SetYOffset(m.gListIdx)
			} else if m.gListIdx >= m.gViewport.YOffset+h {
				m.gViewport.SetYOffset(m.gListIdx - h + 1)
			}
		}
		return
	}

	if err := m.gErrors[m.gTab]; err != nil {
		rawOut := m.gOutputs[m.gTab]
		lower := strings.ToLower(rawOut + " " + err.Error())
		if strings.Contains(lower, "no camera found") || strings.Contains(lower, "could not detect any camera") {
			hint := "Hubungkan kamera via USB atau atur IP di tab 5 PTP/IP, lalu tekan [r] untuk mencoba lagi."
			if m.gTab == tabAbilities {
				hint = "Hubungkan kamera via USB, atau buka tab 2 List+Search lalu tekan [enter] pada kamera untuk cek abilities secara offline."
			}
			m.gViewport.SetContent(
				styleAmber.Render("○ Tidak ada kamera terdeteksi") + "\n\n" +
					styleMuted.Render(hint),
			)
			return
		}
		if strings.Contains(lower, "connection refused") || strings.Contains(lower, "i/o problem") {
			ip := strings.TrimSpace(m.gPTPIPInput.Value())
			if ip == "" {
				ip = m.cfg.CameraIP
			}
			m.gViewport.SetContent(
				styleRed.Render("× Gagal terhubung ke "+ip+" (Connection refused)") + "\n\n" +
					styleMuted.Render("Pastikan kamera fisik mengaktifkan Wi-Fi PTP/IP di IP tersebut.\nJika sedang memakai HP Camera Simulator (/camera-sim), test PTP/IP tidak diperlukan — langsung kirim foto dari halaman /camera-sim."),
			)
			return
		}
		msg := styleRed.Render("× Error: ") + err.Error()
		if rawOut != "" {
			msg += "\n\n" + rawOut
		}
		m.gViewport.SetContent(msg)
		return
	}
	out := m.gOutputs[m.gTab]
	if out == "" {
		if m.gTab == tabPTPIP {
			m.gViewport.SetContent(styleMuted.Render("Tekan [/] untuk mengisi IP kamera lalu Enter untuk menguji ptpip:<IP>"))
		} else {
			m.gViewport.SetContent(styleMuted.Render("Tekan [r] untuk menjalankan perintah."))
		}
		return
	}
	if m.gTab == tabAbilities && m.gSelectedCamera != "" {
		lvStatus := styleAmber.Render("○ Tidak support Live Preview")
		if supportsWirelessLivePreview(out) {
			lvStatus = styleGreen.Render("● Support Wireless Live Preview (PTP/IP / USB)")
		}
		out = styleAmber.Render("Model: "+m.gSelectedCamera) + styleMuted.Render(" (offline check)") + "\n" +
			styleMuted.Render("Live Preview : ") + lvStatus + "\n\n" + out
	}
	m.gViewport.SetContent(out)
}

func (m tuiModel) View() string {
	if m.quitting {
		return ""
	}
	switch m.view {
	case viewWizard:
		return m.renderWizard()
	case viewGphoto:
		return m.renderGphoto()
	default:
		return m.renderDashboard()
	}
}

func (m tuiModel) renderWizard() string {
	boxW := minInt(m.width-4, 72)
	if boxW < 46 {
		boxW = 46
	}

	gStatus := styleAmber.Render("○ not found (ftp only)")
	if m.gphotoPath != "" {
		gStatus = styleGreen.Render("● ready") + styleMuted.Render(" ("+m.gphotoSrc+")")
	}

	certStatus := styleAmber.Render("○ auto-generate")
	if m.hasOldCert {
		certStatus = styleGreen.Render("● cert ready")
	}
	header := fmt.Sprintf("%s  %s\n%s %s   %s %s   %s %s",
		styleTitle.Render("PHOTOBOOTH AGENT"),
		styleMuted.Render(runtime.GOOS+"/"+runtime.GOARCH),
		styleMuted.Render("gphoto2:"), gStatus,
		styleMuted.Render("https:"), certStatus,
		styleMuted.Render("inbox:"), styleDim.Render(m.cfg.WatchDir),
	)

	stepLabel := func(num int, name string, active bool, done bool) string {
		label := fmt.Sprintf("%d %s", num, name)
		if active {
			return styleTabActive.Render(label)
		}
		if done {
			return styleGreen.Render("✓ " + label)
		}
		return styleMuted.Render(label)
	}
	stepper := strings.Join([]string{
		stepLabel(1, "Kamera", m.step == stepCameraMode || m.step == stepCameraIP, m.step > stepCameraIP),
		stepLabel(2, "Printer", m.step == stepPrinter, false),
	}, styleDim.Render("  ·  "))

	var body string
	switch m.step {
	case stepHTTPS:
		body = fmt.Sprintf("%s\n%s\n\n%s",
			styleBold.Render("HTTPS Lokal"),
			styleMuted.Render("Aktifkan jika web photobooth diakses lewat HTTPS (mencegah blokir mixed-content)."),
			renderYesNo(m.httpsYes),
		)
	case stepCertRegen:
		body = fmt.Sprintf("%s\n%s\n\n%s",
			styleBold.Render("Regenerate cert.pem?"),
			styleMuted.Render("Sertifikat lama ditemukan. Pilih Yes hanya jika IP LAN laptop berubah."),
			renderYesNo(m.regenCertYes),
		)
	case stepCameraMode:
		rows := make([]string, 0, len(cameraModeOptions))
		for i, opt := range cameraModeOptions {
			if i == m.camModeIdx {
				rows = append(rows, fmt.Sprintf("%s %s  %s", styleAmber.Render("›"), styleAmber.Render(fmt.Sprintf("%-7s", opt.Label)), styleMuted.Render(opt.Desc)))
			} else {
				rows = append(rows, fmt.Sprintf("  %s  %s", styleMuted.Render(fmt.Sprintf("%-7s", opt.Label)), styleDim.Render(opt.Desc)))
			}
		}
		detail := renderCameraModeDetail(cameraModeOptions[m.camModeIdx].Value, boxW-8)
		body = fmt.Sprintf("%s\n\n%s\n\n%s", styleBold.Render("Pilih Mode Kamera"), strings.Join(rows, "\n"), detail)
	case stepCameraIP:
		simURL := fmt.Sprintf("https://%s:%s/camera-sim", m.localIP, m.cfg.SimPort)
		simState := styleMuted.Render("○ belum terbuka")
		if m.simClientIP != "" {
			simState = styleGreen.Render("● terhubung") + styleMuted.Render(" ("+m.simClientIP+")")
		}
		extState := styleMuted.Render("○ belum dites")
		if m.ptpipTested {
			if m.ptpipOK {
				extState = styleGreen.Render("● terhubung")
			} else {
				extState = styleRed.Render("× gagal connect")
			}
		}
		testLine := styleMuted.Render("[tab] uji koneksi (ptpip / cam sim)")
		if m.wizardTesting {
			testLine = m.gSpinner.View() + " " + styleAmber.Render("menguji koneksi gphoto2...")
		} else if m.wizardTestMsg != "" {
			testLine = m.wizardTestMsg
		}
		body = fmt.Sprintf("%s\n%s\n\n%s\n\n%s\n%s %s\n%s %s\n%s %s",
			styleBold.Render("IP Kamera Wi-Fi (PTP/IP)"),
			styleMuted.Render("Kosongkan & Enter untuk lewati. Tekan Tab untuk tes koneksi langsung."),
			m.camIPInput.View(),
			testLine,
			styleMuted.Render("Cam Sim   :"), styleBold.Render(simURL),
			styleMuted.Render("Simulasi  :"), simState,
			styleMuted.Render("Eksternal :"), extState,
		)
	case stepPrinter:
		body = fmt.Sprintf("%s\n%s\n\n%s",
			styleBold.Render("Printer Agent Auto-Print"),
			styleMuted.Render("Aktifkan untuk mencetak foto otomatis melalui printer lokal (direct LAN)."),
			renderYesNo(m.printYes),
		)
	}

	footer := styleMuted.Render("[↑/↓ ←/→] pilih · [enter] lanjut · [esc] kembali · [g] gphoto2 tools · [ctrl+c] keluar")
	content := strings.Join([]string{header, stepper, body, footer}, "\n\n")
	card := stylePanelFocus.Width(boxW).Padding(1, 2).Render(content)
	return "\n" + lipgloss.PlaceHorizontal(m.width, lipgloss.Center, card) + "\n"
}

func renderYesNo(yes bool) string {
	if yes {
		return styleTabActive.Render(" Yes ") + "    " + styleMuted.Render(" No ")
	}
	return styleMuted.Render(" Yes ") + "    " + styleTabActive.Render(" No ")
}

func (m tuiModel) renderDashboard() string {
	scheme := "http"
	if m.cfg.UseHTTPS {
		scheme = "https"
	}
	agentURL := fmt.Sprintf("%s://%s:%s", scheme, m.localIP, m.cfg.SimPort)
	ftpHost := fmt.Sprintf("%s:2121", m.localIP)

	topLine1 := fmt.Sprintf("%s  %s  %s   %s %s   %s %s",
		styleTitle.Render("PHOTOBOOTH AGENT"),
		styleGreen.Render("● LIVE"),
		styleMuted.Render(runtime.GOOS+"/"+runtime.GOARCH),
		styleMuted.Render("MODE"), styleAmber.Render(m.cfg.CameraMode),
		styleMuted.Render("WATCH"), styleMuted.Render(m.cfg.WatchDir),
	)
	topLine2 := fmt.Sprintf("%s %s   %s %s%s%s%s%s",
		styleMuted.Render("AGENT URL"), styleBold.Render(agentURL),
		styleMuted.Render("FTP"), styleBold.Render(ftpHost),
		styleMuted.Render("  user: "), styleBold.Render("photobooth"),
		styleMuted.Render("  pass: "), styleBold.Render("1234"),
	)
	topLine3 := fmt.Sprintf("%s %s", styleMuted.Render("CAM SIM  "), styleBold.Render(agentURL+"/camera-sim"))
	if m.cfg.EnablePrint {
		topLine3 += fmt.Sprintf("   %s %s", styleMuted.Render("PRINT SIM"), styleBold.Render(agentURL+"/print-sim"))
	}
	header := stylePanel.Width(m.width - 2).Render(strings.Join([]string{topLine1, topLine2, topLine3}, "\n"))

	camStatus := styleGreen.Render("● Ready") + styleMuted.Render(" ("+m.cfg.CameraMode+")")
	if m.gphotoPath == "" && m.cfg.CameraMode != "ftp" {
		camStatus = styleRed.Render("× gphoto2 missing")
	}
	httpsStatus := styleMuted.Render("○ Off")
	if m.httpPortErr {
		httpsStatus = styleRed.Render("× port dipakai")
	} else if m.cfg.UseHTTPS {
		httpsStatus = styleGreen.Render("● Active")
	}
	ftpStatus := styleGreen.Render("● Active")
	if m.ftpPortErr {
		ftpStatus = styleRed.Render("× port dipakai")
	}
	printStatus := styleMuted.Render("○ Off")
	if m.cfg.EnablePrint {
		printStatus = styleGreen.Render("● Active")
		if m.cfg.PrintDryRun {
			printStatus = styleAmber.Render("● Dry-run")
		}
	}

	simStatus := styleMuted.Render("○ belum terbuka")
	if m.simClientIP != "" {
		simStatus = styleGreen.Render("● terhubung") + styleMuted.Render(" ("+m.simClientIP+")")
	}
	statusLines := []string{
		styleTitle.Render("STATUS LAYANAN"),
		"",
		fmt.Sprintf("%-9s %s", styleMuted.Render("Kamera"), camStatus),
		fmt.Sprintf("%-9s %s", styleMuted.Render("Cam Sim"), simStatus),
		fmt.Sprintf("%-9s %s", styleMuted.Render("HTTPS"), httpsStatus),
		fmt.Sprintf("%-9s %s", styleMuted.Render("FTP"), ftpStatus),
		fmt.Sprintf("%-9s %s", styleMuted.Render("Print"), printStatus),
	}
	if m.cfg.CameraMode == "ptpip" || m.cfg.CameraMode == "hybrid" {
		ipLabel := styleAmber.Render("○ belum diatur")
		if strings.TrimSpace(m.cfg.CameraIP) != "" {
			ipLabel = styleBold.Render(m.cfg.CameraIP)
		}
		testLabel := styleMuted.Render("○ belum dites")
		if m.ptpipTested {
			if m.ptpipOK {
				testLabel = styleGreen.Render("● terhubung")
			} else {
				testLabel = styleRed.Render("× gagal connect")
			}
		}
		statusLines = append(statusLines,
			fmt.Sprintf("%-9s %s", styleMuted.Render("PTP/IP"), ipLabel),
			fmt.Sprintf("%-9s %s", styleMuted.Render("Test"), testLabel),
		)
	}
	statusLines = append(statusLines,
		"",
		styleTitle.Render("COUNTER"),
		fmt.Sprintf("Shots    %s", styleBold.Render(fmt.Sprintf("%d", m.stats.Shots))),
		fmt.Sprintf("Upload   %s", styleGreen.Render(fmt.Sprintf("%d", m.stats.Uploaded))),
		fmt.Sprintf("Failed   %s", styleRed.Render(fmt.Sprintf("%d", m.stats.Failed))),
		fmt.Sprintf("Printed  %s", styleAmber.Render(fmt.Sprintf("%d", m.stats.Printed))),
	)

	scrollState := "auto-scroll"
	if m.pauseLog {
		scrollState = "PAUSED"
	}
	logTitle := fmt.Sprintf("%s  %s", styleTitle.Render("LIVE LOG"), styleMuted.Render("("+scrollState+")"))
	logContent := logTitle + "\n" + m.logViewport.View()

	leftStyle := stylePanel
	rightStyle := stylePanel
	if m.focusRight {
		rightStyle = stylePanelFocus
	} else {
		leftStyle = stylePanelFocus
	}

	var mainBody string
	if m.width >= 90 {
		leftW := 32
		rightW := m.width - leftW - 6
		leftBox := leftStyle.Width(leftW).Height(m.logViewport.Height + 2).Render(strings.Join(statusLines, "\n"))
		rightBox := rightStyle.Width(rightW).Height(m.logViewport.Height + 2).Render(logContent)
		mainBody = lipgloss.JoinHorizontal(lipgloss.Top, leftBox, rightBox)
	} else {
		w := m.width - 2
		leftBox := leftStyle.Width(w).Render(strings.Join(statusLines, "\n"))
		rightBox := rightStyle.Width(w).Render(logContent)
		mainBody = lipgloss.JoinVertical(lipgloss.Left, leftBox, rightBox)
	}

	footer := styleMuted.Render(" [tab] fokus · [m] mode · [g] gphoto2 tools · [u] update · [p] pause log · [c] clear log · [q] quit")
	return lipgloss.JoinVertical(lipgloss.Left, header, mainBody, footer)
}

func (m tuiModel) renderGphoto() string {
	tabs := []struct {
		t    gphotoTab
		name string
	}{
		{tabDetect, "1 Detect"},
		{tabList, "2 List+Search"},
		{tabAbilities, "3 Abilities"},
		{tabSummary, "4 Summary"},
		{tabPTPIP, "5 PTP/IP"},
	}
	renderedTabs := make([]string, 0, len(tabs))
	for _, tb := range tabs {
		if m.gTab == tb.t {
			renderedTabs = append(renderedTabs, styleTabActive.Render(tb.name))
		} else {
			renderedTabs = append(renderedTabs, styleTabInactive.Render(tb.name))
		}
	}

	gInfo := styleRed.Render("not found")
	if m.gphotoPath != "" {
		gInfo = styleGreen.Render(m.gphotoSrc) + styleMuted.Render(" · "+m.gphotoPath)
	}
	header := stylePanel.Width(m.width - 2).Render(
		fmt.Sprintf("%s   %s\n%s",
			styleTitle.Render("GPHOTO2 DIAGNOSTICS"),
			gInfo,
			strings.Join(renderedTabs, " "),
		),
	)

	var extraBar string
	if m.gTab == tabList {
		total := len(m.gCamerasAll)
		matched := len(filterCameras(m.gCamerasAll, m.gSearchInput.Value()))
		counter := styleMuted.Render(fmt.Sprintf("%d / %d", matched, total))
		extraBar = fmt.Sprintf(" %s %s   %s\n", styleAmber.Render("Search:"), m.gSearchInput.View(), counter)
	} else if m.gTab == tabPTPIP {
		extraBar = fmt.Sprintf(" %s %s   %s\n", styleAmber.Render("IP Kamera:"), m.gPTPIPInput.View(), styleMuted.Render("[/] edit · [enter] test"))
	}

	var body string
	if m.gLoading {
		body = fmt.Sprintf("\n  %s %s\n", m.gSpinner.View(), styleAmber.Render("Menjalankan perintah gphoto2..."))
	} else {
		body = m.gViewport.View()
	}

	panel := stylePanelFocus.Width(m.width - 2).Render(extraBar + body)
	footer := styleMuted.Render(" [1-5/←/→] tab · [/] search/ip · [enter] abilities · [r] refresh · [esc] kembali")
	return lipgloss.JoinVertical(lipgloss.Left, header, panel, footer)
}

func renderCameraModeDetail(mode string, width int) string {
	var title, flow, trigger, transfer, need, best string
	switch mode {
	case "ptpip":
		title = "ALUR MODE PTP/IP"
		flow = "App ─› gphoto2 (ptpip:IP) ─› Kamera ─› Download ─› Preview/Cloud"
		trigger = "Dari web/iPad via gphoto2"
		transfer = "Download langsung via Wi-Fi PTP/IP"
		need = "gphoto2 + IP kamera Wi-Fi"
		best = "Kontrol shutter penuh dari aplikasi"
	case "hybrid":
		title = "ALUR MODE HYBRID"
		flow = "App ─› gphoto2 (ptpip) ─› Kamera ─› FTP :2121 ─› Inbox ─› Cloud"
		trigger = "Dari web/iPad via PTP/IP (gphoto2)"
		transfer = "JPEG HD lewat Wi-Fi FTP :2121"
		need = "gphoto2 + IP kamera + Wi-Fi FTP"
		best = "Trigger cepat + transfer HD paling stabil"
	default:
		title = "ALUR MODE FTP"
		flow = "Kamera ─› FTP :2121 ─› tether-inbox ─› SSE Trigger ─› Cloud"
		trigger = "Otomatis saat file masuk folder"
		transfer = "JPEG HD lewat Wi-Fi FTP :2121"
		need = "Wi-Fi FTP kamera (tanpa gphoto2)"
		best = "Paling stabil & setup paling mudah"
	}

	lines := []string{
		styleTitle.Render(title),
		styleAmber.Render(flow),
		"",
		fmt.Sprintf("%s %s", styleMuted.Render("Trigger  :"), trigger),
		fmt.Sprintf("%s %s", styleMuted.Render("Transfer :"), transfer),
		fmt.Sprintf("%s %s", styleMuted.Render("Butuh    :"), need),
		fmt.Sprintf("%s %s", styleMuted.Render("Cocok    :"), best),
	}
	if width < 40 {
		width = 40
	}
	return stylePanel.Width(width).Render(strings.Join(lines, "\n"))
}

func minInt(a, b int) int {
	if a < b {
		return a
	}
	return b
}
