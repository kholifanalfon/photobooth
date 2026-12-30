package server

const simulatorHTML = `<!doctype html>
<html lang="id">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1" />
  <title>Camera Simulator — Photobooth Agent</title>
  <style>
    * { box-sizing: border-box; }
    body { margin: 0; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; background: #09090b; color: #fafafa; display: flex; min-height: 100dvh; align-items: center; justify-content: center; padding: 20px; }
    .card { width: 100%; max-width: 380px; background: #18181b; border: 1px solid #27272a; border-radius: 24px; padding: 24px; text-align: center; box-shadow: 0 20px 50px rgba(0,0,0,0.45); }
    h1 { margin: 0 0 6px; font-size: 20px; font-weight: 800; }
    p { margin: 0 0 20px; font-size: 13px; color: #a1a1aa; line-height: 1.5; }
    .btn { display: flex; align-items: center; justify-content: center; gap: 8px; width: 100%; padding: 14px 18px; border: 0; border-radius: 16px; font-size: 15px; font-weight: 700; cursor: pointer; background: #e11d48; color: #fff; margin-bottom: 10px; }
    .btn:active { transform: scale(0.98); }
    .btn.secondary { background: #27272a; color: #e4e4e7; font-size: 13px; padding: 12px; }
    #status { margin-top: 14px; font-size: 12px; color: #a1a1aa; min-height: 18px; }
    #preview { width: 100%; border-radius: 14px; margin-top: 14px; display: none; border: 1px solid #27272a; }
    input[type=file] { position: absolute; opacity: 0; width: 0; height: 0; pointer-events: none; }
  </style>
</head>
<body>
  <div class="card">
    <h1>Simulasi Kamera Eksternal</h1>
    <p>Ambil foto dari HP ini seolah-olah dari Sony a6400 untuk menguji trigger instan &amp; upgrade HD.</p>
    <input id="camInput" type="file" accept="image/*" capture="environment" />
    <input id="galInput" type="file" accept="image/*" />
    <div style="display:flex;gap:6px;justify-content:center;margin-bottom:14px;" id="timerRow">
      <button type="button" class="tbtn" data-sec="0" style="flex:1;padding:8px 0;border-radius:12px;border:1px solid #3f3f46;background:#27272a;color:#e4e4e7;font-weight:700;font-size:12px;cursor:pointer;">0s</button>
      <button type="button" class="tbtn active" data-sec="3" style="flex:1;padding:8px 0;border-radius:12px;border:1px solid #e11d48;background:#e11d48;color:#fff;font-weight:700;font-size:12px;cursor:pointer;">3s</button>
      <button type="button" class="tbtn" data-sec="5" style="flex:1;padding:8px 0;border-radius:12px;border:1px solid #3f3f46;background:#27272a;color:#e4e4e7;font-weight:700;font-size:12px;cursor:pointer;">5s</button>
      <button type="button" class="tbtn" data-sec="10" style="flex:1;padding:8px 0;border-radius:12px;border:1px solid #3f3f46;background:#27272a;color:#e4e4e7;font-weight:700;font-size:12px;cursor:pointer;">10s</button>
    </div>
    <button class="btn" id="openCamBtn" type="button">Ambil Foto (Kamera HP)</button>
    <button class="btn secondary" id="openGalBtn" type="button">Pilih dari Galeri</button>
    <div id="status">Siap terhubung ke photobooth.</div>
    <img id="preview" alt="Preview" />
  </div>
  <script>
    const statusEl = document.getElementById('status');
    const previewEl = document.getElementById('preview');

    async function sendFile(file) {
      if (!file) return;
      statusEl.textContent = 'Mengirim trigger & mengunggah foto...';
      // Fire instant trigger FIRST before reading/uploading the large photo file!
      fetch('/sim/trigger', { method: 'POST' }).catch(() => {});
      const reader = new FileReader();
      reader.onload = async () => {
        const dataUrl = reader.result;
        previewEl.src = dataUrl;
        previewEl.style.display = 'block';
        try {
          const res = await fetch('/sim/upload', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ filename: file.name || 'sim.jpg', imageData: dataUrl })
          });
          const json = await res.json();
          if (res.ok && json.ok) {
            statusEl.textContent = 'Berhasil terkirim! Shot ID: ' + json.shotId;
          } else {
            statusEl.textContent = 'Gagal: ' + (json.error || res.status);
          }
        } catch (err) {
          statusEl.textContent = 'Error jaringan: ' + err.message;
        }
      };
      reader.readAsDataURL(file);
    }

    let selectedTimer = 3;
    document.querySelectorAll('.tbtn').forEach((btn) => {
      btn.addEventListener('click', () => {
        selectedTimer = Number(btn.dataset.sec) || 0;
        document.querySelectorAll('.tbtn').forEach((b) => {
          const active = Number(b.dataset.sec) === selectedTimer;
          b.style.background = active ? '#e11d48' : '#27272a';
          b.style.borderColor = active ? '#e11d48' : '#3f3f46';
          b.style.color = active ? '#fff' : '#e4e4e7';
        });
      });
    });

    async function runTimerThenSend(file) {
      if (!file) return;
      if (selectedTimer > 0) {
        fetch('/sim/countdown', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ seconds: selectedTimer })
        }).catch(() => {});
        for (let s = selectedTimer; s > 0; s--) {
          statusEl.textContent = 'Hitung mundur: ' + s + 's...';
          await new Promise((r) => setTimeout(r, 1000));
        }
      }
      sendFile(file);
    }

    document.getElementById('openCamBtn').addEventListener('click', () => document.getElementById('camInput').click());
    document.getElementById('openGalBtn').addEventListener('click', () => document.getElementById('galInput').click());
    document.getElementById('camInput').addEventListener('change', (e) => runTimerThenSend(e.target.files[0]));
    document.getElementById('galInput').addEventListener('change', (e) => runTimerThenSend(e.target.files[0]));
  </script>
</body>
</html>`
