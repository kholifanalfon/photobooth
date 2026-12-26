const crypto = require('crypto');
const { WebSocketServer, WebSocket } = require('ws');

const ALLOWED_STATUSES = new Set(['DISPATCHED', 'PRINTING', 'COMPLETED', 'FAILED']);
const ALLOWED_PAPER_SIZES = new Set(['4R', 'A4', 'AUTO']);
const ALLOWED_ORIENTATIONS = new Set(['portrait', 'landscape']);
const MAX_JOBS_HISTORY = 200;
const AUTH_WINDOW_MS = 60_000;
const MAX_AUTH_FAILURES_PER_WINDOW = 10;

function constantTimeTokenMatch(provided, expected) {
  if (typeof provided !== 'string' || typeof expected !== 'string') return false;
  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

class PrintAgentHub {
  constructor() {
    this.wss = null;
    this.activeAgent = null;
    this.jobs = new Map();
    this.authFailures = new Map();
  }

  _isRateLimited(ip) {
    const now = Date.now();
    const record = this.authFailures.get(ip);
    if (!record || now - record.windowStart > AUTH_WINDOW_MS) {
      return false;
    }
    return record.count >= MAX_AUTH_FAILURES_PER_WINDOW;
  }

  _recordAuthFailure(ip) {
    const now = Date.now();
    const record = this.authFailures.get(ip);
    if (!record || now - record.windowStart > AUTH_WINDOW_MS) {
      this.authFailures.set(ip, { windowStart: now, count: 1 });
    } else {
      record.count += 1;
    }
  }

  setExpectedToken(token) {
    this.customToken = typeof token === 'string' ? token.trim() : '';
  }

  getExpectedToken() {
    return (this.customToken || process.env.PRINT_AGENT_TOKEN || '').trim();
  }

  _verifyToken(req) {
    const expectedToken = this.getExpectedToken();
    if (!expectedToken) {
      // Fail closed in production if PRINT_AGENT_TOKEN is not configured
      return process.env.NODE_ENV !== 'production';
    }

    let provided = '';
    const authHeader = req.headers?.authorization;
    if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
      provided = authHeader.slice(7).trim();
    } else if (req.url) {
      try {
        const parsed = new URL(req.url, 'http://localhost');
        provided = (parsed.searchParams.get('token') || '').trim();
      } catch {
        provided = '';
      }
    }

    return constantTimeTokenMatch(provided, expectedToken);
  }

  attach(httpServer) {
    if (this.wss) return this.wss;

    this.wss = new WebSocketServer({
      noServer: true,
      maxPayload: 20 * 1024 * 1024 // 20 MB cap for high-res 300 DPI print images
    });

    httpServer.on('upgrade', (req, socket, head) => {
      let pathname = '';
      try {
        pathname = new URL(req.url || '', 'http://localhost').pathname;
      } catch {
        socket.destroy();
        return;
      }

      if (pathname !== '/ws/print-agent') {
        return;
      }

      const clientIp = req.socket?.remoteAddress || 'unknown';
      if (this._isRateLimited(clientIp)) {
        socket.write('HTTP/1.1 429 Too Many Requests\r\n\r\n');
        socket.destroy();
        return;
      }

      if (!this._verifyToken(req)) {
        this._recordAuthFailure(clientIp);
        socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
        socket.destroy();
        return;
      }

      this.wss.handleUpgrade(req, socket, head, (ws) => {
        this.wss.emit('connection', ws, req);
      });
    });

    this.wss.on('connection', (ws) => {
      // Replace any stale agent socket cleanly
      if (this.activeAgent && this.activeAgent.ws !== ws && this.activeAgent.ws.readyState === WebSocket.OPEN) {
        try {
          this.activeAgent.ws.close(4000, 'Replaced by new Print Agent connection');
        } catch {
          // ignore close errors
        }
      }

      this.activeAgent = {
        ws,
        agentName: 'Windows Print Agent',
        printers: [],
        connectedAt: new Date().toISOString(),
        lastSeen: new Date().toISOString()
      };

      ws.on('message', (raw) => {
        this._handleAgentMessage(ws, raw);
      });

      ws.on('close', () => {
        if (this.activeAgent && this.activeAgent.ws === ws) {
          this.activeAgent = null;
        }
      });

      ws.on('error', () => {
        if (this.activeAgent && this.activeAgent.ws === ws) {
          this.activeAgent = null;
        }
      });
    });

    return this.wss;
  }

  _handleAgentMessage(ws, raw) {
    let msg;
    try {
      msg = JSON.parse(String(raw));
    } catch {
      return;
    }
    if (!msg || typeof msg !== 'object') return;

    if (this.activeAgent && this.activeAgent.ws === ws) {
      this.activeAgent.lastSeen = new Date().toISOString();
    }

    if (msg.type === 'register' && this.activeAgent && this.activeAgent.ws === ws) {
      const safeName = typeof msg.agentName === 'string'
        ? msg.agentName.slice(0, 80).trim() || 'Windows Print Agent'
        : 'Windows Print Agent';
      const safePrinters = Array.isArray(msg.printers)
        ? msg.printers
            .filter((p) => typeof p === 'string' && p.trim().length > 0)
            .slice(0, 50)
            .map((p) => p.slice(0, 120).trim())
        : [];
      this.activeAgent.agentName = safeName;
      this.activeAgent.printers = safePrinters;
      return;
    }

    if (msg.type === 'job_ack' && typeof msg.jobId === 'string') {
      const job = this.jobs.get(msg.jobId);
      if (!job) return;
      const nextStatus = ALLOWED_STATUSES.has(msg.status) ? msg.status : job.status;
      job.status = nextStatus;
      job.updatedAt = new Date().toISOString();
      if (typeof msg.error === 'string' && msg.error.trim()) {
        job.error = msg.error.slice(0, 500);
      }
    }
  }

  getStatus() {
    const isConnected = Boolean(
      this.activeAgent &&
      this.activeAgent.ws &&
      this.activeAgent.ws.readyState === WebSocket.OPEN
    );
    if (!isConnected) {
      return {
        connected: false,
        agentName: null,
        printers: [],
        lastSeen: null
      };
    }
    return {
      connected: true,
      agentName: this.activeAgent.agentName,
      printers: this.activeAgent.printers,
      connectedAt: this.activeAgent.connectedAt,
      lastSeen: this.activeAgent.lastSeen
    };
  }

  dispatchPrintJob({ jobId, imageDataUrl, printerName = '', paperSize = '4R', copies = 1, orientation = 'portrait' }) {
    const status = this.getStatus();
    if (!status.connected) {
      const err = new Error('Print Agent offline. Pastikan aplikasi Print Agent di laptop Windows sedang berjalan.');
      err.code = 'AGENT_OFFLINE';
      throw err;
    }

    if (typeof imageDataUrl !== 'string' || !imageDataUrl.trim()) {
      const err = new Error('imageDataUrl is required for Print Agent printing');
      err.code = 'INVALID_IMAGE';
      throw err;
    }

    const normalizedCopies = Math.min(Math.max(1, Number(copies) || 1), 10);
    const normalizedPaper = ALLOWED_PAPER_SIZES.has(String(paperSize).toUpperCase())
      ? String(paperSize).toUpperCase()
      : '4R';
    const normalizedOrientation = ALLOWED_ORIENTATIONS.has(orientation) ? orientation : 'portrait';
    const safePrinterName = typeof printerName === 'string' ? printerName.slice(0, 120).trim() : '';
    const finalJobId = jobId || `print_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;

    const jobRecord = {
      jobId: finalJobId,
      printerName: safePrinterName || 'Default Printer',
      paperSize: normalizedPaper,
      copies: normalizedCopies,
      orientation: normalizedOrientation,
      status: 'DISPATCHED',
      error: null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };

    if (this.jobs.size >= MAX_JOBS_HISTORY) {
      const oldestKey = this.jobs.keys().next().value;
      if (oldestKey) this.jobs.delete(oldestKey);
    }
    this.jobs.set(finalJobId, jobRecord);

    this.activeAgent.ws.send(JSON.stringify({
      type: 'print_job',
      jobId: finalJobId,
      imageDataUrl,
      printerName: safePrinterName,
      paperSize: normalizedPaper,
      copies: normalizedCopies,
      orientation: normalizedOrientation
    }));

    return jobRecord;
  }

  getJob(jobId) {
    return this.jobs.get(jobId) || null;
  }

  resetForTests() {
    if (this.wss) {
      try {
        this.wss.close();
      } catch {
        // ignore
      }
      this.wss = null;
    }
    this.activeAgent = null;
    this.jobs.clear();
    this.authFailures.clear();
  }
}

const printAgentHub = new PrintAgentHub();

module.exports = {
  printAgentHub,
  PrintAgentHub
};
