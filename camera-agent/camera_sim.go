package main

import (
	"fmt"
	"net"
	"net/http"
	"strings"
)

func detectClientIP(r *http.Request) string {
	if xf := strings.TrimSpace(r.Header.Get("X-Forwarded-For")); xf != "" {
		parts := strings.Split(xf, ",")
		if len(parts) > 0 && strings.TrimSpace(parts[0]) != "" {
			return strings.TrimSpace(parts[0])
		}
	}
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err == nil && host != "" {
		return host
	}
	return r.RemoteAddr
}

func handleCameraSimPage(localIP string, bus *EventBus) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		clientIP := detectClientIP(r)
		if bus != nil {
			bus.Emit(AgentEvent{Kind: EventSimClient, ClientIP: clientIP})
			bus.Log("cam", levelInfo, fmt.Sprintf("camera simulator opened from %s", clientIP))
		}
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		_, _ = fmt.Fprintf(w, cameraSimHTML, clientIP, localIP)
	}
}

const cameraSimHTML = `<!doctype html>
<html lang="id">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no">
  <title>Camera Simulator</title>
  <style>
    :root { --bg: #0f0f10; --card: #18181b; --border: #2e2e32; --text: #f4f4f5; --muted: #a1a1aa; --ok: #4ade80; --err: #f87171; }
    * { box-sizing: border-box; font-family: system-ui, -apple-system, sans-serif; }
    body { margin: 0; background: var(--bg); color: var(--text); padding: 16px; min-height: 100vh; }
    .wrap { max-width: 480px; margin: 0 auto; display: flex; flex-direction: column; gap: 12px; }
    .card { background: var(--card); border: 1px solid var(--border); border-radius: 10px; padding: 16px; }
    h1 { margin: 0 0 4px; font-size: 16px; letter-spacing: .04em; text-transform: uppercase; }
    .sub { color: var(--muted); font-size: 13px; margin: 0; }
    .ip-row { display: flex; justify-content: space-between; align-items: center; padding: 10px 12px; border: 1px solid var(--border); border-radius: 8px; margin-top: 10px; font-size: 13px; }
    .ip-val { font-family: ui-monospace, monospace; font-weight: 600; color: var(--text); }
    label { display: block; font-size: 12px; color: var(--muted); margin: 10px 0 4px; }
    input { width: 100%%; padding: 10px 12px; border-radius: 8px; border: 1px solid var(--border); background: #09090b; color: var(--text); font-size: 14px; font-family: ui-monospace, monospace; }
    .row2 { display: grid; grid-template-columns: 2fr 1fr; gap: 8px; }
    button { width: 100%%; padding: 12px; border-radius: 8px; border: 0; background: #ffffff; color: #111111; font-weight: 700; font-size: 14px; cursor: pointer; margin-top: 14px; }
    button.ghost { background: transparent; color: var(--muted); border: 1px solid var(--border); margin-top: 8px; }
    button:disabled { opacity: .5; cursor: not-allowed; }
    .badge-row { display: flex; gap: 8px; flex-wrap: wrap; margin-top: 6px; }
    .badge { padding: 8px 14px; border-radius: 999px; border: 1px solid var(--border); background: #09090b; color: var(--muted); font-size: 13px; font-weight: 600; cursor: pointer; width: auto; margin-top: 0; }
    .badge.active { background: #ffffff; color: #111111; border-color: #ffffff; }
    #camView { display: none; position: fixed; inset: 0; z-index: 50; background: #000; }
    #camView video { position: absolute; inset: 0; width: 100%%; height: 100%%; object-fit: cover; border: 0; border-radius: 0; }
    .cam-top { position: absolute; top: 0; left: 0; right: 0; padding: 14px 16px; display: flex; justify-content: space-between; align-items: center; gap: 10px; background: linear-gradient(to bottom, rgba(0,0,0,.65), transparent); z-index: 2; }
    .cam-pill { font-size: 12px; font-family: ui-monospace, monospace; padding: 6px 12px; border-radius: 999px; background: rgba(0,0,0,.55); border: 1px solid rgba(255,255,255,.2); color: #fff; }
    .cam-close { width: 38px; height: 38px; margin: 0; padding: 0; border-radius: 999px; background: rgba(0,0,0,.55); border: 1px solid rgba(255,255,255,.25); color: #fff; font-size: 18px; line-height: 1; }
    .countdown-overlay { display: none; position: absolute; inset: 0; z-index: 3; align-items: center; justify-content: center; background: rgba(0,0,0,.28); pointer-events: none; }
    .countdown-overlay.show { display: flex; }
    .countdown-num { font-size: 128px; font-weight: 900; color: #fff; text-shadow: 0 6px 28px rgba(0,0,0,.6); animation: popScale 0.9s cubic-bezier(.2,.8,.2,1); }
    @keyframes popScale { 0%% { transform: scale(1.45); opacity: 0; } 20%% { transform: scale(1); opacity: 1; } 85%% { transform: scale(0.95); opacity: 1; } 100%% { transform: scale(0.8); opacity: 0.2; } }
    .flash { display: none; position: absolute; inset: 0; z-index: 4; background: #fff; pointer-events: none; }
    .flash.show { display: block; animation: flashFade 0.28s ease-out forwards; }
    @keyframes flashFade { from { opacity: .9; } to { opacity: 0; } }
    .cam-bottom { position: absolute; bottom: 0; left: 0; right: 0; padding: 18px 20px 28px; display: flex; flex-direction: column; align-items: center; gap: 10px; background: linear-gradient(to top, rgba(0,0,0,.7), transparent); z-index: 2; }
    .shutter-round { width: 74px; height: 74px; border-radius: 999px; border: 4px solid #fff; background: rgba(255,255,255,.92); margin: 0; padding: 0; box-shadow: 0 4px 20px rgba(0,0,0,.45); }
    .shutter-round:active { transform: scale(0.92); }
    .log-mini { font-size: 11px; color: rgba(255,255,255,.8); font-family: ui-monospace, monospace; max-height: 44px; overflow: hidden; text-align: center; }
    .cam-modal-backdrop { display: none; position: fixed; inset: 0; z-index: 60; background: rgba(0,0,0,.72); backdrop-filter: blur(10px); align-items: center; justify-content: center; padding: 20px; }
    .cam-modal-backdrop.open { display: flex; }
    .cam-modal { width: 100%%; max-width: 360px; background: #0c0c0e; border: 1px solid rgba(255,255,255,.16); border-radius: 18px; overflow: hidden; box-shadow: 0 20px 60px rgba(0,0,0,.6); }
    .cam-modal-head { display: flex; justify-content: space-between; align-items: center; padding: 14px 16px; border-bottom: 1px solid rgba(255,255,255,.1); }
    .cam-modal-title { font-size: 14px; font-weight: 700; color: #fff; }
    .cam-modal-close { width: 32px; height: 32px; margin: 0; padding: 0; border-radius: 999px; background: rgba(255,255,255,.1); color: #fff; border: 0; font-size: 16px; }
    .cam-modal-list { padding: 12px; display: flex; flex-direction: column; gap: 8px; max-height: 60vh; overflow-y: auto; }
    .cam-opt { width: 100%%; margin: 0; padding: 12px 14px; border-radius: 12px; border: 1px solid rgba(255,255,255,.12); background: #18181b; color: #e4e4e7; text-align: left; font-size: 13px; font-weight: 600; display: flex; justify-content: space-between; align-items: center; gap: 10px; }
    .cam-opt.active { background: #ffffff; color: #111111; border-color: #ffffff; }
    .cam-check { color: #10b981; font-weight: 900; }
    .ok { color: var(--ok); }
    .err { color: var(--err); }
  </style>
</head>
<body>
  <div class="wrap">
    <div class="card">
      <h1>Camera Simulator</h1>
      <p class="sub">Gunakan HP sebagai simulasi kamera eksternal Wi-Fi FTP</p>
      <div class="ip-row">
        <span class="sub">IP HP ini</span>
        <span class="ip-val">%s</span>
      </div>
    </div>

    <div id="setupCard" class="card">
      <div class="row2">
        <div>
          <label>FTP Host / IP Agent</label>
          <input id="ftpHost" value="%s" placeholder="192.168.100.7">
        </div>
        <div>
          <label>Port</label>
          <input id="ftpPort" value="2121" inputmode="numeric">
        </div>
      </div>
      <div class="row2">
        <div>
          <label>Username</label>
          <input id="ftpUser" value="photobooth">
        </div>
        <div>
          <label>Password</label>
          <input id="ftpPass" value="1234">
        </div>
      </div>
      <div>
        <label>Timer / Countdown</label>
        <div class="badge-row" id="timerBadges">
          <button type="button" class="badge" data-sec="0">0s (Instan)</button>
          <button type="button" class="badge active" data-sec="3">3s</button>
          <button type="button" class="badge" data-sec="5">5s</button>
          <button type="button" class="badge" data-sec="10">10s</button>
        </div>
      </div>
      <button id="startBtn">Mulai Kamera</button>
      <div id="setupErr" class="status err" style="display:none;margin-top:10px;"></div>
    </div>

    <div id="camView">
      <video id="video" playsinline autoplay muted></video>
      <canvas id="canvas" style="display:none;"></canvas>
      <div id="countdownOverlay" class="countdown-overlay"><div id="countdownNum" class="countdown-num">3</div></div>
      <div id="flash" class="flash"></div>
      <div class="cam-top">
        <div id="statusBox" class="cam-pill">Siap · menunggu trigger</div>
        <div style="display:flex;gap:8px;align-items:center;">
          <button id="switchCamBtn" class="cam-close" aria-label="Ganti kamera" title="Ganti kamera" style="display:none;font-size:15px;">&#8645;</button>
          <button id="stopBtn" class="cam-close" aria-label="Tutup">&times;</button>
        </div>
      </div>
      <div class="cam-bottom">
        <button id="shutterBtn" class="shutter-round" aria-label="Foto"></button>
        <div id="logBox" class="log-mini"></div>
      </div>
    </div>
    <div id="camModalBackdrop" class="cam-modal-backdrop">
      <div class="cam-modal">
        <div class="cam-modal-head">
          <div class="cam-modal-title">Pilih Kamera</div>
          <button id="camModalClose" class="cam-modal-close" type="button">&times;</button>
        </div>
        <div id="camModalList" class="cam-modal-list"></div>
      </div>
    </div>
  </div>

  <script>
    const setupCard = document.getElementById('setupCard');
    const camView = document.getElementById('camView');
    const setupErr = document.getElementById('setupErr');
    const statusBox = document.getElementById('statusBox');
    const countdownOverlay = document.getElementById('countdownOverlay');
    const countdownNum = document.getElementById('countdownNum');
    const flashEl = document.getElementById('flash');
    const logBox = document.getElementById('logBox');
    const video = document.getElementById('video');
    const canvas = document.getElementById('canvas');
    const startBtn = document.getElementById('startBtn');
    const switchCamBtn = document.getElementById('switchCamBtn');
    const camModalBackdrop = document.getElementById('camModalBackdrop');
    const camModalClose = document.getElementById('camModalClose');
    const camModalList = document.getElementById('camModalList');
    const shutterBtn = document.getElementById('shutterBtn');
    const stopBtn = document.getElementById('stopBtn');
    let stream = null;
    let sse = null;
    let liveViewTimer = null;
    let liveViewWS = null;
    let videoDevices = [];
    let currentDeviceIdx = 0;

    function addLog(msg, cls = '') {
      const t = new Date().toLocaleTimeString('id-ID', { hour12: false });
      const line = document.createElement('div');
      if (cls) line.className = cls;
      line.textContent = t + '  ' + msg;
      logBox.prepend(line);
    }

    function connectSSE() {
      if (sse) sse.close();
      sse = new EventSource('/events');
      sse.addEventListener('shutter-triggered', (e) => {
        statusBox.className = 'status ok';
        statusBox.textContent = 'Trigger diterima oleh photobooth-agent!';
        addLog('SSE shutter-triggered', 'ok');
      });
      sse.addEventListener('photo-ready', (e) => {
        addLog('SSE photo-ready (HD tersimpan)', 'ok');
      });
      sse.addEventListener('remote-shutter', (e) => {
        if (!stream || shutterBtn.disabled) return;
        addLog('Remote trigger dari Photobooth App!', 'ok');
        const sec = getTimerSeconds();
        if (sec > 0) {
          runCountdownAndCapture(sec);
        } else {
          shutterBtn.click();
        }
      });
      sse.addEventListener('timer-started', (e) => {
        if (!stream || shutterBtn.disabled) return;
        let sec = getTimerSeconds();
        try {
          const data = JSON.parse(e.data || '{}');
          if (typeof data.seconds === 'number' && data.seconds >= 0) sec = data.seconds;
        } catch {}
        addLog('Countdown dari Photobooth App: ' + sec + 's', 'ok');
        if (sec > 0) {
          runCountdownAndCapture(sec);
        } else {
          shutterBtn.click();
        }
      });
    }

    async function openCameraByConstraints(constraints) {
      if (stream) { stream.getTracks().forEach(t => t.stop()); stream = null; }
      stream = await navigator.mediaDevices.getUserMedia({ video: constraints, audio: false });
      video.srcObject = stream;
      try {
        const devices = await navigator.mediaDevices.enumerateDevices();
        videoDevices = devices.filter(d => d.kind === 'videoinput');
        switchCamBtn.style.display = videoDevices.length > 1 ? 'inline-flex' : 'none';
        switchCamBtn.style.alignItems = 'center';
        switchCamBtn.style.justifyContent = 'center';
        const activeId = stream.getVideoTracks()[0]?.getSettings?.()?.deviceId;
        const foundIdx = videoDevices.findIndex(d => d.deviceId === activeId);
        if (foundIdx >= 0) currentDeviceIdx = foundIdx;
      } catch {}
    }

    function renderCameraModal() {
      camModalList.innerHTML = '';
      if (!videoDevices.length) {
        const empty = document.createElement('div');
        empty.style.color = '#a1a1aa';
        empty.style.fontSize = '13px';
        empty.style.padding = '8px';
        empty.textContent = 'Tidak ada kamera terdeteksi.';
        camModalList.appendChild(empty);
        return;
      }
      videoDevices.forEach((dev, idx) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'cam-opt' + (idx === currentDeviceIdx ? ' active' : '');
        const label = dev.label || ('Kamera ' + (idx + 1));
        const nameSpan = document.createElement('span');
        nameSpan.textContent = label;
        btn.appendChild(nameSpan);
        if (idx === currentDeviceIdx) {
          const chk = document.createElement('span');
          chk.className = 'cam-check';
          chk.textContent = '✓';
          btn.appendChild(chk);
        }
        btn.addEventListener('click', async () => {
          currentDeviceIdx = idx;
          camModalBackdrop.classList.remove('open');
          try {
            await openCameraByConstraints({ deviceId: { exact: dev.deviceId } });
            statusBox.className = 'cam-pill';
            statusBox.textContent = label;
            addLog('Kamera: ' + label);
          } catch (err) {
            addLog('Gagal ganti kamera: ' + err.message, 'err');
          }
        });
        camModalList.appendChild(btn);
      });
    }

    switchCamBtn.addEventListener('click', () => {
      renderCameraModal();
      camModalBackdrop.classList.add('open');
    });
    camModalClose.addEventListener('click', () => camModalBackdrop.classList.remove('open'));
    camModalBackdrop.addEventListener('click', (e) => {
      if (e.target === camModalBackdrop) camModalBackdrop.classList.remove('open');
    });

    function startLiveViewPush() {
      if (liveViewTimer) clearInterval(liveViewTimer);
      if (liveViewWS) { try { liveViewWS.close(); } catch {} liveViewWS = null; }
      try {
        const wsProto = location.protocol === 'https:' ? 'wss://' : 'ws://';
        liveViewWS = new WebSocket(wsProto + location.host + '/ws/sim-liveview');
        liveViewWS.binaryType = 'arraybuffer';
      } catch {
        liveViewWS = null;
      }
      const lvCanvas = document.createElement('canvas');
      const lvCtx = lvCanvas.getContext('2d');
      let inFlight = false;
      liveViewTimer = setInterval(() => {
        if (!stream || !video.videoWidth || inFlight) return;
        const w = 480;
        const h = Math.round((video.videoHeight / video.videoWidth) * w) || 360;
        lvCanvas.width = w;
        lvCanvas.height = h;
        lvCtx.drawImage(video, 0, 0, w, h);
        inFlight = true;
        lvCanvas.toBlob((blob) => {
          if (!blob) { inFlight = false; return; }
          if (liveViewWS && liveViewWS.readyState === WebSocket.OPEN) {
            if (liveViewWS.bufferedAmount > 64 * 1024) { inFlight = false; return; }
            blob.arrayBuffer().then((buf) => {
              if (liveViewWS && liveViewWS.readyState === WebSocket.OPEN) liveViewWS.send(buf);
            }).catch(() => {}).finally(() => { inFlight = false; });
            return;
          }
          fetch('/sim/liveview', { method: 'POST', body: blob })
            .catch(() => {})
            .finally(() => { inFlight = false; });
        }, 'image/jpeg', 0.45);
      }, 33);
    }

    startBtn.addEventListener('click', async () => {
      setupErr.style.display = 'none';
      try {
        await openCameraByConstraints({ facingMode: { ideal: 'environment' } });
        setupCard.style.display = 'none';
        camView.style.display = 'block';
        connectSSE();
        startLiveViewPush();
        addLog('Kamera aktif · Live preview ON');
      } catch (err) {
        setupErr.style.display = 'block';
        setupErr.textContent = 'Gagal membuka kamera: ' + err.message;
      }
    });

    stopBtn.addEventListener('click', () => {
      if (liveViewTimer) { clearInterval(liveViewTimer); liveViewTimer = null; }
      if (liveViewWS) { try { liveViewWS.close(); } catch {} liveViewWS = null; }
      if (stream) { stream.getTracks().forEach(t => t.stop()); stream = null; }
      if (sse) { sse.close(); sse = null; }
      camView.style.display = 'none';
      setupCard.style.display = 'block';
    });

    let countdownTimer = null;
    let selectedTimerSec = 3;

    document.querySelectorAll('#timerBadges .badge').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('#timerBadges .badge').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        selectedTimerSec = parseInt(btn.dataset.sec, 10) || 0;
      });
    });

    function getTimerSeconds() {
      return selectedTimerSec;
    }

    function showCountdownNumber(n) {
      countdownOverlay.classList.add('show');
      countdownNum.textContent = String(n);
      countdownNum.style.animation = 'none';
      void countdownNum.offsetWidth;
      countdownNum.style.animation = 'popScale 0.9s cubic-bezier(.2,.8,.2,1)';
    }

    function runCountdownAndCapture(seconds) {
      if (countdownTimer) clearInterval(countdownTimer);
      shutterBtn.disabled = true;
      let rem = seconds;
      statusBox.className = 'cam-pill';
      statusBox.textContent = 'Foto dalam ' + rem + 's...';
      showCountdownNumber(rem);
      countdownTimer = setInterval(() => {
        rem -= 1;
        if (rem <= 0) {
          clearInterval(countdownTimer);
          countdownTimer = null;
          countdownOverlay.classList.remove('show');
          shutterBtn.disabled = false;
          shutterBtn.click();
        } else {
          statusBox.textContent = 'Foto dalam ' + rem + 's...';
          showCountdownNumber(rem);
        }
      }, 1000);
    }

    shutterBtn.addEventListener('click', async () => {
      if (!stream) return;
      shutterBtn.disabled = true;
      flashEl.classList.remove('show');
      void flashEl.offsetWidth;
      flashEl.classList.add('show');
      statusBox.className = 'cam-pill';
      statusBox.textContent = 'Mengirim foto...';

      const w = video.videoWidth || 1280;
      const h = video.videoHeight || 720;
      canvas.width = w;
      canvas.height = h;
      canvas.getContext('2d').drawImage(video, 0, 0, w, h);
      const dataUrl = canvas.toDataURL('image/jpeg', 0.9);
      const shotId = 'sim-' + Date.now();

      try {
        await fetch('/sim/trigger', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ shotId })
        });
        const res = await fetch('/sim/upload', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            shotId,
            filename: shotId + '.jpg',
            imageData: dataUrl
          })
        });
        if (!res.ok) throw new Error('HTTP ' + res.status);
        statusBox.className = 'status ok';
        statusBox.textContent = 'Trigger & foto terkirim (' + shotId + ')';
        addLog('Upload OK: ' + shotId + '.jpg', 'ok');
      } catch (err) {
        statusBox.className = 'status err';
        statusBox.textContent = 'Gagal kirim: ' + err.message;
        addLog('Error: ' + err.message, 'err');
      } finally {
        shutterBtn.disabled = false;
      }
    });
  </script>
</body>
</html>`
