const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { WebSocket } = require('ws');
const request = require('supertest');
const { app } = require('../src/app');
const { printAgentHub } = require('../src/services/printAgentHub');

test('PrintAgentHub - WebSocket Auth, Registration, Dispatch & Ack', async (t) => {
  const originalToken = process.env.PRINT_AGENT_TOKEN;
  process.env.PRINT_AGENT_TOKEN = 'test-secret-token';

  const server = http.createServer(app);
  printAgentHub.attach(server);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const wsBase = `ws://127.0.0.1:${port}/ws/print-agent`;

  t.after(async () => {
    printAgentHub.resetForTests();
    await new Promise((resolve) => server.close(resolve));
    if (originalToken === undefined) delete process.env.PRINT_AGENT_TOKEN;
    else process.env.PRINT_AGENT_TOKEN = originalToken;
  });

  await t.test('returns offline status and 503 when no agent is connected', async () => {
    const statusRes = await request(app).get('/api/print/agent-status');
    assert.strictEqual(statusRes.status, 200);
    assert.strictEqual(statusRes.body.connected, false);

    const printRes = await request(app).post('/api/print').send({
      printMethod: 'agent',
      imageDataUrl: 'data:image/png;base64,iVBORw0KGgo='
    });
    assert.strictEqual(printRes.status, 503);
    assert.strictEqual(printRes.body.code, 'AGENT_OFFLINE');
  });

  await t.test('rejects WebSocket connection with invalid token', async () => {
    await assert.rejects(
      () => new Promise((resolve, reject) => {
        const ws = new WebSocket(`${wsBase}?token=wrong-token`);
        ws.on('open', () => {
          ws.close();
          resolve('opened');
        });
        ws.on('error', (err) => reject(err));
      })
    );
  });

  await t.test('registers agent, dispatches print job, and tracks job_ack', async () => {
    const ws = new WebSocket(`${wsBase}?token=test-secret-token`);
    await new Promise((resolve, reject) => {
      ws.on('open', resolve);
      ws.on('error', reject);
    });

    ws.send(JSON.stringify({
      type: 'register',
      agentName: 'Booth-Win11',
      printers: ['EPSON L3251 Series', 'Microsoft Print to PDF']
    }));

    // Allow message delivery
    await new Promise((r) => setTimeout(r, 30));

    const statusRes = await request(app).get('/api/print/agent-status');
    assert.strictEqual(statusRes.status, 200);
    assert.strictEqual(statusRes.body.connected, true);
    assert.strictEqual(statusRes.body.agentName, 'Booth-Win11');
    assert.deepStrictEqual(statusRes.body.printers, ['EPSON L3251 Series', 'Microsoft Print to PDF']);

    const receivedJobPromise = new Promise((resolve) => {
      ws.once('message', (data) => resolve(JSON.parse(String(data))));
    });

    const printRes = await request(app).post('/api/print').send({
      printMethod: 'agent',
      printerName: 'EPSON L3251 Series',
      paperSize: '4R',
      copies: 2,
      orientation: 'portrait',
      imageDataUrl: 'data:image/png;base64,iVBORw0KGgo='
    });

    assert.strictEqual(printRes.status, 200);
    assert.strictEqual(printRes.body.status, 'DISPATCHED');
    assert.strictEqual(printRes.body.copies, 2);

    const dispatchedMsg = await receivedJobPromise;
    assert.strictEqual(dispatchedMsg.type, 'print_job');
    assert.strictEqual(dispatchedMsg.printerName, 'EPSON L3251 Series');
    assert.strictEqual(dispatchedMsg.paperSize, '4R');
    assert.strictEqual(dispatchedMsg.copies, 2);

    ws.send(JSON.stringify({
      type: 'job_ack',
      jobId: dispatchedMsg.jobId,
      status: 'COMPLETED'
    }));
    await new Promise((r) => setTimeout(r, 30));

    const jobRes = await request(app).get(`/api/print/jobs/${dispatchedMsg.jobId}`);
    assert.strictEqual(jobRes.status, 200);
    assert.strictEqual(jobRes.body.status, 'COMPLETED');

    ws.close();
  });
});
