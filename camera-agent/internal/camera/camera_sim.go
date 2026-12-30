package camera

import (
	"fmt"
	"net"
	"net/http"
	"strings"

	"photobooth-camera-agent/internal/events"
)

// DetectClientIP extracts the client IP from X-Forwarded-For or RemoteAddr.
func DetectClientIP(r *http.Request) string {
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

// HandleCameraSimPage serves the mobile camera simulator HTML page.
func HandleCameraSimPage(localIP string, bus *events.Bus, sim *PTPIPSim) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		clientIP := DetectClientIP(r)
		model := SimProfiles[0].Model
		if sim != nil {
			model = sim.ActiveProfile().Model
		}
		if bus != nil {
			bus.Emit(events.Event{Kind: events.KindSimClient, ClientIP: clientIP})
			bus.Log("cam", events.LevelInfo, fmt.Sprintf("%s connected from %s", model, clientIP))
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
    .flash { display: none; position: absolute; inset: 0; z-index: 4; background: #fff; pointer-events: none; }
    .flash.show { display: block; animation: flashFade 0.28s ease-out forwards; }
    @keyframes flashFade { from { opacity: .9; } to { opacity: 0; } }
    .cam-bottom { position: absolute; bottom: 0; left: 0; right: 0; padding: 18px 20px 28px; display: flex; flex-direction: column; align-items: center; gap: 10px; background: linear-gradient(to top, rgba(0,0,0,.7), transparent); z-index: 2; }
    .shutter-round { width: 74px; height: 74px; border-radius: 999px; border: 4px solid #fff; background: rgba(255,255,255,.92); margin: 0; padding: 0; box-shadow: 0 4px 20px rgba(0,0,0,.45); }
    .shutter-round:active { transform: scale(0.92); }
    .log-mini { font-size: 11px; color: rgba(255,255,255,.8); font-family: ui-monospace, monospace; max-height: 120px; overflow-y: auto; text-align: left; width: 100%%; padding: 4px 8px; }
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
      <div style="margin-bottom:12px;">
        <label>Profil Kamera PTP/IP (Port 15740)</label>
        <select id="camProfile" style="width:100%%;padding:10px 12px;border-radius:10px;border:1px solid #27272a;background:#09090b;color:#f4f4f5;font-size:14px;">
          <option value="canon-70d">Canon EOS 70D</option>
          <option value="sony-a7iii">Sony A7 III (ILCE-7M3)</option>
          <option value="nikon-z6">Nikon Z6</option>
          <option value="fuji-xt4">Fujifilm X-T4</option>
        </select>
      </div>
      <button id="startBtn">Mulai Kamera</button>
      <div id="setupErr" class="status err" style="display:none;margin-top:10px;"></div>
    </div>

    <div id="camView">
      <video id="video" playsinline autoplay muted></video>
      <canvas id="canvas" style="display:none;"></canvas>
      <div id="flash" class="flash"></div>
      <div class="cam-top">
        <div id="statusBox" class="cam-pill">Siap · menunggu trigger</div>
        <div style="display:flex;gap:8px;align-items:center;">
          <button id="flashToggleBtn" class="cam-close" aria-label="Flash" title="Toggle Flash" style="font-size:15px;">&#9889;</button>
          <button id="switchCamBtn" class="cam-close" aria-label="Ganti kamera" title="Ganti kamera" style="display:none;font-size:15px;">&#8645;</button>
          <button id="stopBtn" class="cam-close" aria-label="Tutup">&times;</button>
        </div>
      </div>
      <div class="cam-bottom">
        <div style="display:flex;align-items:center;gap:18px;">
          <button id="galleryBtn" type="button" style="width:auto;margin:0;padding:10px 14px;border-radius:999px;background:rgba(24,24,27,.85);color:#fff;border:1px solid rgba(255,255,255,.25);font-size:12px;font-weight:600;">Galeri</button>
          <button id="shutterBtn" class="shutter-round" aria-label="Foto"></button>
        </div>
        <input id="galleryInput" type="file" accept="image/*" style="display:none" />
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
    const flashEl = document.getElementById('flash');
    const logBox = document.getElementById('logBox');
    const video = document.getElementById('video');
    const canvas = document.getElementById('canvas');
    const startBtn = document.getElementById('startBtn');
    const flashToggleBtn = document.getElementById('flashToggleBtn');
    const switchCamBtn = document.getElementById('switchCamBtn');
    const camModalBackdrop = document.getElementById('camModalBackdrop');
    const camModalClose = document.getElementById('camModalClose');
    const camModalList = document.getElementById('camModalList');
    const shutterBtn = document.getElementById('shutterBtn');
    const galleryBtn = document.getElementById('galleryBtn');
    const galleryInput = document.getElementById('galleryInput');

    if (galleryBtn && galleryInput) {
      galleryBtn.addEventListener('click', () => galleryInput.click());
      galleryInput.addEventListener('change', async () => {
        const file = galleryInput.files && galleryInput.files[0];
        galleryInput.value = '';
        if (!file) return;
        statusBox.className = 'cam-pill';
        statusBox.textContent = 'Mengirim dari galeri (' + Math.round(file.size / 1024) + ' KB)...';
        try {
          const dataUrl = await new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result);
            reader.onerror = reject;
            reader.readAsDataURL(file);
          });
          const shotId = 'sim-' + Date.now();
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
              imageData: dataUrl,
              source: 'gallery'
            })
          });
          if (!res.ok) throw new Error('HTTP ' + res.status);
          statusBox.className = 'status ok';
          statusBox.textContent = 'Terkirim via gallery (' + Math.round(file.size / 1024) + ' KB)';
          addLog('Upload OK [gallery]: ' + shotId + '.jpg (' + Math.round(file.size / 1024) + ' KB)', 'ok');
        } catch (err) {
          statusBox.className = 'status err';
          statusBox.textContent = 'Gagal kirim galeri: ' + err.message;
          addLog('Gallery error: ' + err.message, 'err');
        }
      });
    }
    const stopBtn = document.getElementById('stopBtn');
    let stream = null;
    let sse = null;
    let liveViewTimer = null;
    let liveViewWS = null;
    let flashEnabled = false;
    let videoDevices = [];
    let currentDeviceIdx = 0;

    async function applyTorchState(on) {
      try {
        const track = stream && stream.getVideoTracks()[0];
        if (!track || !track.getCapabilities) return;
        const caps = track.getCapabilities();
        if (caps && caps.torch) {
          await track.applyConstraints({ advanced: [{ torch: on }] });
        }
      } catch {}
    }

    flashToggleBtn.addEventListener('click', () => {
      flashEnabled = !flashEnabled;
      flashToggleBtn.style.background = flashEnabled ? '#ffffff' : 'rgba(0,0,0,.55)';
      flashToggleBtn.style.color = flashEnabled ? '#111111' : '#ffffff';
      statusBox.className = 'cam-pill';
      statusBox.textContent = flashEnabled ? 'Flash: ON (saat foto)' : 'Flash: OFF';
      addLog('Flash ' + (flashEnabled ? 'ON (saat foto)' : 'OFF'));
    });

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
      sse.addEventListener('remote-shutter', () => {
        if (!stream || shutterBtn.disabled) return;
        addLog('Remote trigger dari Photobooth App!', 'ok');
        shutterBtn.click();
      });
      sse.addEventListener('timer-started', () => {
        if (!stream || shutterBtn.disabled) return;
        addLog('Trigger dari Photobooth App!', 'ok');
        shutterBtn.click();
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

    shutterBtn.addEventListener('click', async () => {
      if (!stream) return;
      shutterBtn.disabled = true;
      if (flashEnabled) {
        await applyTorchState(true);
        flashEl.classList.remove('show');
        void flashEl.offsetWidth;
        flashEl.classList.add('show');
        await new Promise((r) => setTimeout(r, 250));
      }
      statusBox.className = 'cam-pill';
      statusBox.textContent = 'Mengirim foto...';

      let dataUrl = '';
      let captureSource = 'canvas';
      try {
        const track = stream && stream.getVideoTracks ? stream.getVideoTracks()[0] : null;
        if (track && typeof ImageCapture !== 'undefined') {
          const ic = new ImageCapture(track);
          const blob = await ic.takePhoto();
          dataUrl = await new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result);
            reader.onerror = reject;
            reader.readAsDataURL(blob);
          });
          captureSource = 'ImageCapture';
        }
      } catch (e) {
        addLog('ImageCapture fallback: ' + (e && e.message ? e.message : e), 'err');
        dataUrl = '';
        captureSource = 'canvas';
      }
      if (!dataUrl) {
        const w = video.videoWidth || 1280;
        const h = video.videoHeight || 720;
        canvas.width = w;
        canvas.height = h;
        canvas.getContext('2d').drawImage(video, 0, 0, w, h);
        dataUrl = canvas.toDataURL('image/jpeg', 0.95);
        captureSource = 'canvas';
      }
      statusBox.textContent = 'Mengirim foto (' + captureSource + ')...';
      if (flashEnabled) {
        await applyTorchState(false);
      }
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
            imageData: dataUrl,
            source: captureSource
          })
        });
        if (!res.ok) throw new Error('HTTP ' + res.status);
        statusBox.className = 'status ok';
        statusBox.textContent = 'Terkirim via ' + captureSource + ' (' + shotId + ')';
        addLog('Upload OK [' + captureSource + ']: ' + shotId + '.jpg', 'ok');
      } catch (err) {
        statusBox.className = 'status err';
        statusBox.textContent = 'Gagal kirim: ' + err.message;
        addLog('Error: ' + err.message, 'err');
      } finally {
        shutterBtn.disabled = false;
      }
    });
  </script>
  <script>
    (function() {
      const sel = document.getElementById('camProfile');
      if (!sel) return;
      fetch('/api/sim/profile').then(r => r.json()).then(d => {
        if (d && Array.isArray(d.profiles)) {
          sel.innerHTML = d.profiles.map(p => '<option value="' + p.id + '">' + p.model + ' (' + p.manufacturer + ')</option>').join('');
        }
        if (d && d.active && d.active.id) sel.value = d.active.id;
      }).catch(() => {});
      sel.addEventListener('change', () => {
        fetch('/api/sim/profile', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id: sel.value })
        }).catch(() => {});
      });
    })();
  </script>
</body>
</html>`
