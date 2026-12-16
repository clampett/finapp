const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const express = require('express');
const {
  createApiProxy,
  MAX_REQUEST_BYTES,
  MAX_PROFILE_REQUEST_BYTES,
} = require('../../server/proxy/api-proxy');
const listen = (server) =>
  new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server.address().port)));
const close = (server) =>
  new Promise((resolve) => {
    server.closeAllConnections();
    server.close(resolve);
  });

// Exercised route-specific limits against actual streamed HTTP requests, without storing photo data.
test('profile photo requests allowed bounded base64 expansion while other API routes retained the smaller cap', async () => {
  const received = [];
  const upstream = http.createServer((req, res) => {
    let bytes = 0;
    req.on('error', () => {});
    req.on('data', (chunk) => (bytes += chunk.length));
    req.on('end', () => {
      received.push({ path: req.url, bytes });
      res.end('ok');
    });
  });
  const upstreamPort = await listen(upstream);
  const app = express();
  app.use('/api', createApiProxy(`http://127.0.0.1:${upstreamPort}`));
  const gateway = http.createServer(app);
  const port = await listen(gateway);
  const request = (path, bytes, declared = false, method = 'PUT') =>
    new Promise((resolve, reject) => {
      const req = http.request(
        {
          host: '127.0.0.1',
          port,
          path,
          method,
          agent: false,
          headers: {
            'Content-Type': 'application/json',
            ...(declared ? { 'Content-Length': bytes } : {}),
          },
        },
        (res) => {
          res.resume();
          res.on('end', () => resolve(res.statusCode));
        },
      );
      req.on('error', reject);
      req.setTimeout(10000, () => req.destroy(Error('Profile limit test timed out')));
      if (!declared) req.write(Buffer.alloc(bytes, 32));
      req.end();
    });
  try {
    const photo = JSON.stringify({
      profilePicture: 'data:image/png;base64,' + Buffer.alloc(3 * 1024 * 1024).toString('base64'),
    });
    assert(Buffer.byteLength(photo) > MAX_REQUEST_BYTES);
    assert.equal(
      (
        await fetch(`http://127.0.0.1:${port}/api/v1/users/me`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: photo,
        })
      ).status,
      200,
    );
    assert.equal(received[0].bytes, Buffer.byteLength(photo));
    assert.equal(await request('/api/v1/transactions', MAX_REQUEST_BYTES + 1), 413);
    assert.equal(await request('/api/v1/users/me', MAX_REQUEST_BYTES + 1, true, 'POST'), 413);
    assert.equal(await request('/api/v1/users/me', MAX_PROFILE_REQUEST_BYTES + 1), 413);
    assert.equal(await request('/api/v1/users/me', MAX_PROFILE_REQUEST_BYTES + 1, true), 413);
    assert.equal(received.length, 1);
  } finally {
    await close(gateway);
    await close(upstream);
  }
});
