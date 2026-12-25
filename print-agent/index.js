const path = require('path');
const fs = require('fs');
const os = require('os');
const { execFile } = require('child_process');
const { WebSocket } = require('ws');

require('dotenv').config({ path: path.resolve(__dirname, '.env') });

const SERVER_WS_URL = (process.env.SERVER_WS_URL || 'ws://localhost:3001/ws/print-agent').trim();
const PRINT_AGENT_TOKEN = (process.env.PRINT_AGENT_TOKEN || '').trim();
const DEFAULT_PRINTER_NAME = (process.env.DEFAULT_PRINTER_NAME || 'EPSON L3251 Series').trim();
const AGENT_NAME = (process.env.AGENT_NAME || os.hostname() || 'Windows-Print-Agent').trim();
const IS_DRY_RUN = process.argv.includes('--dry-run');

const PS_SCRIPT_PATH = path.resolve(__dirname, 'print-windows.ps1');

function listWindowsPrinters() {
  return new Promise((resolve) => {
    if (process.platform !== 'win32') {
      resolve([DEFAULT_PRINTER_NAME]);
      return;
    }
    execFile(
      'powershell.exe',
      ['-NoProfile', '-Command', 'Get-Printer | Select-Object -ExpandProperty Name'],
      { timeout: 5000, windowsHide: true },
      (err, stdout) => {
        if (err || !stdout) {
          resolve([DEFAULT_PRINTER_NAME]);
          return;
        }
        const names = stdout
          .split(/\r?\n/)
          .map((line) => line.trim())
          .filter(Boolean);
        resolve(names.length > 0 ? names : [DEFAULT_PRINTER_NAME]);
      }
    );
  });
}

function decodeImageDataUrl(imageDataUrl) {
  const match = String(imageDataUrl).match(/^data:image\/(png|jpeg|jpg|webp);base64,(.+)$/i);
  const ext = match ? (match[1].toLowerCase() === 'jpeg' ? 'jpg' : match[1].toLowerCase()) : 'png';
  const base64Data = match ? match[2] : String(imageDataUrl);
  const buffer = Buffer.from(base64Data, 'base64');
  if (!buffer || buffer.length === 0) {
    throw new Error('Empty image buffer');
  }
  return { buffer, ext };
}

function printImageOnWindows({ filePath, printerName, paperSize, copies, orientation }) {
  return new Promise((resolve, reject) => {
    if (IS_DRY_RUN || process.platform !== 'win32') {
      console.log(`[PrintAgent][${IS_DRY_RUN ? 'DRY-RUN' : process.platform}] Simulated silent print:`, {
        filePath,
        printerName,
        paperSize,
        copies,
        orientation
      });
      resolve();
      return;
    }

    const args = [
      '-NoProfile',
      '-ExecutionPolicy',
      'Bypass',
      '-File',
      PS_SCRIPT_PATH,
      '-ImagePath',
      filePath,
      '-PrinterName',
      printerName || DEFAULT_PRINTER_NAME,
      '-PaperSize',
      paperSize || '4R',
      '-Copies',
      String(copies || 1),
      '-Orientation',
      orientation || 'portrait'
    ];

    execFile('powershell.exe', args, { timeout: 30000, windowsHide: true }, (err, stdout, stderr) => {
      if (err) {
        reject(new Error((stderr || err.message || 'Windows print error').trim()));
        return;
      }
      resolve(stdout);
    });
  });
}

let reconnectDelayMs = 1000;
let heartbeatTimer = null;

async function connect() {
  const printers = await listWindowsPrinters();
  console.log(`[PrintAgent] Connecting to ${SERVER_WS_URL} as "${AGENT_NAME}"...`);
  console.log(`[PrintAgent] Detected printers:`, printers);

  const headers = PRINT_AGENT_TOKEN
    ? { Authorization: `Bearer ${PRINT_AGENT_TOKEN}` }
    : {};

  const ws = new WebSocket(SERVER_WS_URL, { headers });

  ws.on('open', () => {
    reconnectDelayMs = 1000;
    console.log('[PrintAgent] Connected to Photobooth server!');
    ws.send(JSON.stringify({
      type: 'register',
      agentName: AGENT_NAME,
      printers
    }));

    if (heartbeatTimer) clearInterval(heartbeatTimer);
    heartbeatTimer = setInterval(() => {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'heartbeat' }));
      }
    }, 20000);
  });

  ws.on('message', async (raw) => {
    let msg;
    try {
      msg = JSON.parse(String(raw));
    } catch {
      return;
    }
    if (!msg || msg.type !== 'print_job') return;

    const { jobId, imageDataUrl, printerName, paperSize, copies, orientation } = msg;
    console.log(`[PrintAgent] Received print job ${jobId} -> ${printerName || DEFAULT_PRINTER_NAME} (${paperSize}, ${copies}x)`);

    const sendAck = (status, error = null) => {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'job_ack', jobId, status, error }));
      }
    };

    let tmpFilePath = null;
    try {
      sendAck('PRINTING');
      const { buffer, ext } = decodeImageDataUrl(imageDataUrl);
      tmpFilePath = path.join(os.tmpdir(), `photobooth_${Date.now()}_${Math.random().toString(36).slice(2, 7)}.${ext}`);
      await fs.promises.writeFile(tmpFilePath, buffer);

      await printImageOnWindows({
        filePath: tmpFilePath,
        printerName: printerName || DEFAULT_PRINTER_NAME,
        paperSize: paperSize || '4R',
        copies: copies || 1,
        orientation: orientation || 'portrait'
      });

      sendAck('COMPLETED');
      console.log(`[PrintAgent] Job ${jobId} COMPLETED.`);
    } catch (err) {
      console.error(`[PrintAgent] Job ${jobId} FAILED:`, err.message);
      sendAck('FAILED', err.message);
    } finally {
      if (tmpFilePath) {
        fs.promises.unlink(tmpFilePath).catch(() => {});
      }
    }
  });

  ws.on('close', (code, reason) => {
    if (heartbeatTimer) {
      clearInterval(heartbeatTimer);
      heartbeatTimer = null;
    }
    console.warn(`[PrintAgent] Disconnected (code=${code}, reason=${reason || 'none'}). Reconnecting in ${reconnectDelayMs / 1000}s...`);
    setTimeout(connect, reconnectDelayMs);
    reconnectDelayMs = Math.min(reconnectDelayMs * 2, 15000);
  });

  ws.on('error', (err) => {
    console.error('[PrintAgent] WebSocket error:', err.message);
  });
}

connect();
