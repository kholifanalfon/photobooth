import express from 'express';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const router = express.Router();

const defaultUploadsDirName = process.env.NODE_ENV === 'test' ? 'uploads_test' : 'uploads';
const uploadsDir = process.env.UPLOADS_DIR
  ? (path.isAbsolute(process.env.UPLOADS_DIR)
      ? process.env.UPLOADS_DIR
      : path.resolve(__dirname, '../..', process.env.UPLOADS_DIR))
  : path.resolve(__dirname, '../..', defaultUploadsDirName);
const tetherBaseDir = path.resolve(uploadsDir, 'tether');

// Active SSE clients: Set<{ res, eventId }>
const sseClients = new Set();

function verifyAgentKey(req, res, next) {
  const configuredKey = process.env.CAMERA_AGENT_KEY;
  if (!configuredKey) return next();
  const providedKey = req.headers['x-agent-key'];
  if (providedKey !== configuredKey) {
    return res.status(401).json({ error: 'Invalid camera agent key' });
  }
  return next();
}

function sanitizeSegment(raw, fallback = 'default') {
  const cleaned = String(raw || '').replace(/[^a-zA-Z0-9._-]/g, '_');
  return cleaned || fallback;
}

function broadcastEvent(eventName, payload) {
  const targetEventId = payload?.eventId || null;
  const serialized = `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;

  for (const client of sseClients) {
    if (targetEventId && client.eventId && client.eventId !== 'default' && client.eventId !== targetEventId) {
      continue;
    }
    try {
      client.res.write(serialized);
    } catch {
      sseClients.delete(client);
    }
  }
}

/**
 * GET /api/camera/stream?eventId=...
 * Real-time SSE stream for Dual-Path Capture (shutter-triggered + photo-ready).
 */
router.get('/stream', (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  const client = {
    res,
    eventId: req.query.eventId ? sanitizeSegment(req.query.eventId) : null
  };
  sseClients.add(client);

  // Initial connected comment
  res.write(`: connected\n\n`);

  // Keep-alive ping every 20s for iOS Safari
  const pingInterval = setInterval(() => {
    try {
      res.write(`: ping\n\n`);
    } catch {
      clearInterval(pingInterval);
      sseClients.delete(client);
    }
  }, 20000);

  req.on('close', () => {
    clearInterval(pingInterval);
    sseClients.delete(client);
  });
});

/**
 * POST /api/camera/trigger
 * Lightweight instant trigger fired by camera-agent the moment a new file appears.
 */
router.post('/trigger', verifyAgentKey, (req, res) => {
  const shotId = sanitizeSegment(req.body?.shotId || crypto.randomUUID());
  const eventId = sanitizeSegment(req.body?.eventId || 'default');
  const payload = {
    shotId,
    eventId,
    timestamp: Date.now()
  };

  broadcastEvent('shutter-triggered', payload);
  return res.json({ ok: true, ...payload });
});

/**
 * POST /api/camera/upload
 * Full-resolution JPEG upload from camera-agent; saves to uploads/tether/<eventId>/
 * and broadcasts photo-ready so browsers upgrade the temporary snapshot to HD.
 */
router.post('/upload', verifyAgentKey, (req, res) => {
  const { shotId: rawShotId, eventId: rawEventId, filename: rawFilename, imageData } = req.body || {};
  if (!imageData || typeof imageData !== 'string') {
    return res.status(400).json({ error: 'imageData (base64 data URL) is required' });
  }

  const eventId = sanitizeSegment(rawEventId || 'default');
  const shotId = sanitizeSegment(rawShotId || crypto.randomUUID());
  const safeBaseName = sanitizeSegment(rawFilename || `${shotId}.jpg`);
  const finalFilename = `${Date.now()}_${safeBaseName}`;

  const match = imageData.match(/^data:image\/(jpeg|jpg|png|webp);base64,(.+)$/i);
  const ext = match ? (match[1].toLowerCase() === 'jpeg' ? 'jpg' : match[1].toLowerCase()) : 'jpg';
  const base64Body = match ? match[2] : imageData;
  const filenameWithExt = finalFilename.match(/\.(jpg|jpeg|png|webp)$/i)
    ? finalFilename
    : `${finalFilename}.${ext}`;

  try {
    const eventDir = path.join(tetherBaseDir, eventId);
    if (!fs.existsSync(eventDir)) {
      fs.mkdirSync(eventDir, { recursive: true });
    }
    const targetPath = path.join(eventDir, filenameWithExt);
    fs.writeFileSync(targetPath, Buffer.from(base64Body, 'base64'));

    const url = `/uploads/tether/${encodeURIComponent(eventId)}/${encodeURIComponent(filenameWithExt)}`;
    const payload = {
      shotId,
      eventId,
      filename: filenameWithExt,
      url,
      timestamp: Date.now()
    };

    broadcastEvent('photo-ready', payload);
    return res.json({ ok: true, ...payload });
  } catch (err) {
    console.error('[cameraTetherRoutes] Failed to save uploaded tether photo:', err);
    return res.status(500).json({ error: 'Failed to save tethered photo' });
  }
});

export default router;
