const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { spawn, spawnSync } = require('node:child_process');
const { MAX_REQUEST_BYTES } = require('../../server/proxy/api-proxy');
const listen = (server) =>
  new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server.address().port)));
const close = (server) =>
  new Promise((resolve) => {
    server.closeAllConnections();
    server.close(resolve);
  });
const raw = (port, options, chunks = []) =>
  new Promise((resolve, reject) => {
    const request = http.request(
      { host: '127.0.0.1', port, path: '/api/v1/fixture', agent: false, ...options },
      (response) => {
        let body = '';
        response.on('data', (data) => (body += data));
        response.on('end', () =>
          resolve({ status: response.statusCode, headers: response.headers, body }),
        );
      },
    );
    request.on('error', reject);
    request.setTimeout(5000, () => request.destroy(Error('HTTP fixture timeout')));
    chunks.forEach((chunk) => request.write(chunk));
    request.end();
  });

test('gateway penetration regressions blocked foreign origins, host rebinding, oversized bodies and proxy header spoofing', async () => {
  const received = [];
  const upstream = http.createServer((req, res) => {
    received.push({ headers: req.headers, url: req.url });
    req.on('error', () => {});
    req.resume();
    req.on('end', () => {
      res.writeHead(200, {
        'Content-Type': 'application/json',
        'Cache-Control': 'public, max-age=99999',
        'X-Powered-By': 'fixture',
      });
      res.end('{"ok":true}');
    });
  });
  const upstreamPort = await listen(upstream);
  // Bound the child gateway atomically rather than releasing a reserved port before startup.
  let port;
  // Isolated the gateway's static allowlist from concurrent build tests and clean CI checkouts.
  const tempRoot = fs.realpathSync(os.tmpdir());
  const fixture = fs.mkdtempSync(path.join(tempRoot, 'finapp-gateway-security-'));
  const frontend = path.resolve(__dirname, '../..');
  fs.copyFileSync(path.join(frontend, 'express.js'), path.join(fixture, 'express.js'));
  fs.cpSync(path.join(frontend, 'server'), path.join(fixture, 'server'), { recursive: true });
  fs.mkdirSync(path.join(fixture, 'build/landing'), { recursive: true });
  fs.writeFileSync(path.join(fixture, 'build/landing/features.html'), '<h1>Security fixture</h1>');
  const child = spawn(process.execPath, [path.join(fixture, 'express.js')], {
    env: {
      ...process.env,
      PORT: '0',
      HOST: '127.0.0.1',
      NODE_ENV: 'test',
      NODE_PATH: [path.join(frontend, 'node_modules'), process.env.NODE_PATH]
        .filter(Boolean)
        .join(path.delimiter),
      FINAPP_ALLOWED_ORIGINS: '',
      FINAPP_API_UPSTREAM: `http://127.0.0.1:${upstreamPort}`,
    },
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let diagnostics = '',
    startup = '';
  child.stderr.on('data', (chunk) => {
    diagnostics = (diagnostics + chunk).slice(-4000);
  });
  try {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(Error('Gateway did not start')), 5000);
      child.stdout.on('data', (s) => {
        startup += s;
        const address = startup.match(/Server running at http:\/\/localhost:(\d+)/);
        if (address) {
          port = Number(address[1]);
          clearTimeout(timer);
          resolve();
        }
      });
      child.once('error', reject);
      child.once('exit', (code) => reject(Error('Gateway exited ' + code + '; ' + diagnostics)));
    });
    const base = `http://127.0.0.1:${port}`;
    const health = await fetch(base + '/api/v1/gateway/health');
    assert.equal(health.status, 200);
    const csp = health.headers.get('content-security-policy');
    assert.match(csp, /frame-ancestors 'none'/);
    assert.match(csp, /object-src 'none'/);
    assert(
      !csp
        .split(';')
        .find((s) => s.trim().startsWith('script-src'))
        .includes('unsafe-inline'),
    );
    assert.equal(health.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(health.headers.get('x-frame-options'), 'DENY');
    assert.equal(health.headers.get('referrer-policy'), 'no-referrer');
    assert.equal(health.headers.get('cache-control'), 'no-store');
    assert.equal(health.headers.get('x-powered-by'), null);
    assert.equal(health.headers.get('strict-transport-security'), null);
    for (const headers of [
      { Origin: 'https://attacker.example' },
      { Origin: 'null' },
      { Origin: base, 'Sec-Fetch-Site': 'cross-site' },
      { Origin: base + '/path' },
    ]) {
      assert.equal(
        (await fetch(base + '/api/v1/auth/login', { method: 'POST', headers, body: '{}' })).status,
        403,
      );
    }
    assert.equal(
      (await raw(port, { method: 'GET', headers: { Host: 'attacker.example' } })).status,
      403,
    );
    assert.equal(received.length, 0);
    const redirect = await raw(port, { method: 'GET', path: '/features.html?from=qa' });
    assert.equal(redirect.status, 301);
    assert.equal(redirect.headers.location, '/features?from=qa');
    const escaped = await raw(port, { method: 'GET', path: '/%5C%5Cexample.invalid.html' });
    assert.equal(escaped.status, 400);
    assert.equal(escaped.headers.location, undefined);
    const proxied = await fetch(base + '/api/v1/fixture?value=encoded%26field', {
      method: 'POST',
      headers: {
        Origin: base,
        'Content-Type': 'application/json',
        'X-Forwarded-For': '198.51.100.1',
        Forwarded: 'host=attacker.example',
        'X-Original-URL': '/admin',
      },
      body: '{}',
    });
    assert.equal(proxied.status, 200);
    assert.equal(proxied.headers.get('cache-control'), 'no-store');
    assert.equal(proxied.headers.get('x-powered-by'), null);
    assert.equal(received[0].headers['x-forwarded-for'], undefined);
    assert.equal(received[0].headers.forwarded, undefined);
    assert.equal(received[0].headers['x-original-url'], undefined);
    assert.equal(received[0].headers.origin, undefined);
    assert.equal(received[0].url, '/api/v1/fixture?value=encoded%26field');
    for (const pathname of ['/api/v1/%2e%2e/admin', '/api/v1/%2Fadmin', '/api/v1/%5cadmin'])
      assert.equal((await raw(port, { path: pathname, method: 'GET' })).status, 400);
    assert.equal((await raw(port, { method: 'TRACE' })).status, 405);
    assert.equal(
      (await raw(port, { method: 'POST', headers: { 'Content-Encoding': 'gzip' } })).status,
      415,
    );
    assert.equal(
      (
        await raw(port, { method: 'POST', headers: { 'Content-Length': MAX_REQUEST_BYTES + 1 } }, [
          'x',
        ])
      ).status,
      413,
    );
    const chunked = await raw(port, { method: 'POST' }, [
      Buffer.alloc(MAX_REQUEST_BYTES / 2),
      Buffer.alloc(MAX_REQUEST_BYTES / 2),
      Buffer.from('x'),
    ]);
    assert.equal(chunked.status, 413, JSON.stringify(chunked));
    const malformed = await fetch(base + '/api/v1/coach/explain', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{bad',
    });
    assert.equal(malformed.status, 400);
    assert(!/stack|SyntaxError|node_modules/.test(await malformed.text()));
  } finally {
    child.kill();
    await new Promise((resolve) =>
      child.exitCode !== null ? resolve() : child.once('exit', resolve),
    );
    await close(upstream);
    // Removed only the uniquely named temporary fixture created by this test.
    assert.equal(path.dirname(fixture), tempRoot);
    assert(path.basename(fixture).startsWith('finapp-gateway-security-'));
    fs.rmSync(fixture, { recursive: true, force: true });
  }
});

test('production gateway failed closed without canonical TLS origin configuration', () => {
  const modulePath = path.join(__dirname, '../../server/security/gateway-security.js');
  for (const origins of [
    '',
    'http://public.example',
    'https://public.example/path',
    'https://user:secret@public.example',
  ]) {
    const result = spawnSync(process.execPath, ['-e', 'require(process.argv[1])', modulePath], {
      env: { ...process.env, NODE_ENV: 'production', FINAPP_ALLOWED_ORIGINS: origins },
      windowsHide: true,
      encoding: 'utf8',
    });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /FINAPP_ALLOWED_ORIGINS/);
  }
  const valid = spawnSync(process.execPath, ['-e', 'require(process.argv[1])', modulePath], {
    env: {
      ...process.env,
      NODE_ENV: 'production',
      FINAPP_ALLOWED_ORIGINS: 'https://public.example',
    },
    windowsHide: true,
    encoding: 'utf8',
  });
  assert.equal(valid.status, 0, valid.stderr);
});
