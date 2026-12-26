const express = require('express');
const { prisma } = require('../db');
const { printAgentHub } = require('../services/printAgentHub');

const router = express.Router();

// GET /api/print/agent-status
router.get('/agent-status', (req, res) => {
  return res.json(printAgentHub.getStatus());
});

// POST /api/print/agent-token
router.post('/agent-token', async (req, res) => {
  const token = typeof req.body?.token === 'string' ? req.body.token.trim() : '';
  if (!token) {
    return res.status(400).json({ error: 'Token tidak boleh kosong' });
  }
  printAgentHub.setExpectedToken(token);
  if (process.env.DATABASE_URL) {
    try {
      await prisma.appConfig.upsert({
        where: { key: 'print_agent_token' },
        create: { key: 'print_agent_token', value: { token } },
        update: { value: { token } }
      });
    } catch (dbErr) {
      if (process.env.NODE_ENV !== 'test') {
        console.warn('Prisma DB error saving print_agent_token:', dbErr.message);
      }
    }
  }
  return res.json({ success: true, message: 'Print Agent Token diperbarui' });
});

// GET /api/print/jobs/:jobId
router.get('/jobs/:jobId', (req, res) => {
  const job = printAgentHub.getJob(req.params.jobId);
  if (!job) {
    return res.status(404).json({ error: 'Print job not found' });
  }
  return res.json(job);
});

// POST /api/print
router.post('/', async (req, res) => {
  try {
    const {
      sessionId,
      copies = 1,
      printerName = 'Default Printer',
      printMethod = 'kiosk',
      paperSize = '4R',
      orientation = 'portrait',
      imageDataUrl = null
    } = req.body || {};

    let printJob;
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(sessionId);
    if (isUuid && process.env.DATABASE_URL) {
      try {
        printJob = await prisma.printJob.create({
          data: {
            sessionId,
            copies: Number(copies) || 1,
            printerName: String(printerName),
            status: 'QUEUED'
          }
        });
      } catch (dbErr) {
        if (process.env.NODE_ENV !== 'test') {
          console.warn('Prisma DB error in create print job:', dbErr.message);
        }
      }
    }

    const jobId = printJob ? printJob.id : `print_${Date.now()}`;

    if (printMethod === 'agent') {
      try {
        const dispatched = printAgentHub.dispatchPrintJob({
          jobId,
          imageDataUrl,
          printerName,
          paperSize,
          copies,
          orientation
        });
        return res.json({
          success: true,
          jobId: dispatched.jobId,
          printJobId: dispatched.jobId,
          sessionId: sessionId || null,
          copies: dispatched.copies,
          printerName: dispatched.printerName,
          paperSize: dispatched.paperSize,
          status: dispatched.status,
          message: 'Print job dispatched to Windows Print Agent'
        });
      } catch (agentErr) {
        const statusCode = agentErr.code === 'AGENT_OFFLINE' ? 503 : 400;
        return res.status(statusCode).json({
          success: false,
          error: agentErr.message,
          code: agentErr.code || 'AGENT_ERROR'
        });
      }
    }

    return res.json({
      success: true,
      jobId,
      printJobId: jobId,
      sessionId: sessionId || null,
      copies: Number(copies) || 1,
      status: 'QUEUED',
      message: 'Print job queued for local kiosk printer'
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

module.exports = router;
