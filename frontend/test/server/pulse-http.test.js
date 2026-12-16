const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const path = require('node:path');

test('Pulse HTTP rejected private fields and oversized input and throttled repeated requests before inference', async () => {
  // Bound an OS-assigned port atomically; avoided collisions between concurrent CI gateways.
  let port;
  const child = spawn(process.execPath, [path.join(__dirname, '../../express.js')], {
    env: {
      ...process.env,
      PORT: '0',
      HOST: '127.0.0.1',
      NODE_ENV: 'test',
      FINAPP_ALLOWED_ORIGINS: '',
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
      const timer = setTimeout(() => reject(Error('Test gateway did not start.')), 5000);
      child.stdout.on('data', (chunk) => {
        startup += chunk;
        const address = startup.match(/Server running at http:\/\/localhost:(\d+)/);
        if (address) {
          port = Number(address[1]);
          clearTimeout(timer);
          resolve();
        }
      });
      child.on('error', reject);
      child.on('exit', (code) => {
        clearTimeout(timer);
        reject(Error(`Test gateway exited: ${code}; ${diagnostics}`));
      });
    });
    const endpoint = `http://127.0.0.1:${port}/api/v1/coach/pulse`;
    const post = (body) =>
      fetch(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body });
    assert.equal(
      (
        await post(
          JSON.stringify({
            cashflow: 'unknown',
            concentration: 'unknown',
            forecast: 'none',
            balances: 10000,
          }),
        )
      ).status,
      400,
    );
    assert.equal((await post('{broken')).status, 400);
    assert.equal((await post(JSON.stringify({ message: 'x'.repeat(3000) }))).status, 413);
    const blocked = await post(
      JSON.stringify({ cashflow: 'unknown', concentration: 'unknown', forecast: 'none' }),
    );
    assert.equal(blocked.status, 429);
    assert.ok(Number(blocked.headers.get('retry-after')) > 0);
    assert.match((await blocked.json()).message, /AI Pulse/);
  } finally {
    // Stopped only the child gateway created by this test.
    child.kill();
    await new Promise((resolve) =>
      child.exitCode !== null ? resolve() : child.once('exit', resolve),
    );
  }
});
