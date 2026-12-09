const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const path = require('node:path');
const { buildSync } = require('../../landing/node_modules/esbuild');

const compiled = buildSync({
  entryPoints: [path.resolve(__dirname, '../../dashboard/src/budgeting/budget-crypto.ts')],
  bundle: true,
  write: false,
  format: 'cjs',
  platform: 'node',
}).outputFiles[0].text;

function runtime(local = new Map(), session = new Map(), options = {}) {
  const store = (values, blocked) => ({
    getItem(key) {
      if (blocked?.read) throw Error('denied');
      return values.get(key) ?? null;
    },
    setItem(key, value) {
      if (blocked?.write) throw Error('quota');
      values.set(key, String(value));
    },
  });
  const context = {
    module: { exports: {} },
    crypto: globalThis.crypto,
    TextEncoder,
    TextDecoder,
    btoa,
    atob,
    localStorage: store(local, options.local),
    sessionStorage: store(session, options.session),
    navigator: options.navigator,
  };
  vm.runInNewContext(compiled, context);
  return { ...context.module.exports, local, session };
}
const key = 'finapp-budget-v1:demo:2';
const payload = {
  transactions: [{ id: 1, description: 'Saved record', amount: 25 }],
  recurring: [],
};
const plain = (value) => JSON.parse(JSON.stringify(value));

test('demo key survived reload, another tab and a browser-session reset', async () => {
  const first = runtime();
  const raw = await first.encryptForDemoStorage(key, payload);
  first.local.set(key, raw);
  const otherTab = runtime(first.local);
  assert.deepEqual(plain(await otherTab.decryptFromDemoStorage(key, raw)), payload);
  otherTab.session.clear();
  assert.deepEqual(plain(await otherTab.decryptFromDemoStorage(key, raw)), payload);
});

test('a valid legacy session key recovered missing or stale persistent keys', async () => {
  const r = runtime();
  const raw = await r.encryptForDemoStorage(key, payload);
  const valid = r.session.get(key + ':k');
  r.local.delete(key + ':k');
  assert.deepEqual(plain(await r.decryptFromDemoStorage(key, raw)), payload);
  assert.equal(r.local.get(key + ':k'), valid);
  r.local.set(key + ':k', 'stale-key');
  assert.deepEqual(plain(await r.decryptFromDemoStorage(key, raw)), payload);
  assert.equal(r.local.get(key + ':k'), valid);
});

test('a denied persistent store did not prevent trying a surviving session key', async () => {
  const r = runtime();
  const raw = await r.encryptForDemoStorage(key, payload);
  const restricted = runtime(r.local, r.session, { local: { read: true, write: true } });
  assert.deepEqual(plain(await restricted.decryptFromDemoStorage(key, raw)), payload);
});

test('lost keys never generated a replacement or overwrote the saved ciphertext', async () => {
  const r = runtime();
  const raw = await r.encryptForDemoStorage(key, payload);
  r.local.set(key, raw);
  r.local.delete(key + ':k');
  r.session.clear();
  await assert.rejects(r.decryptFromDemoStorage(key, raw), { reason: 'missing-key' });
  await assert.rejects(r.encryptForDemoStorage(key, payload), { reason: 'missing-key' });
  assert.equal(r.local.get(key), raw);
  assert.equal(r.local.has(key + ':k'), false);
});

test('wrong keys, authentication failures and malformed budgets were explicit read errors', async () => {
  const r = runtime();
  const raw = await r.encryptForDemoStorage(key, payload);
  r.local.set(key, raw);
  r.local.set(key + ':k', 'wrong');
  r.session.clear();
  await assert.rejects(r.decryptFromDemoStorage(key, raw), { reason: 'unreadable' });
  for (const bad of [
    'enc:v1:bad:data',
    raw + ':extra',
    'null',
    '[]',
    '{broken',
    '{"transactions":7}',
    '{"recurring":{}}',
  ]) {
    await assert.rejects(r.decryptFromDemoStorage(key, bad), { reason: 'unreadable' });
  }
  assert.equal(r.local.get(key), raw);
  assert.equal(r.local.get(key + ':k'), 'wrong');
});

test('a key had to be persisted before an encrypted budget could be saved', async () => {
  const r = runtime(new Map(), new Map(), { local: { write: true } });
  await assert.rejects(r.encryptForDemoStorage(key, payload), { reason: 'unavailable' });
  assert.equal(r.local.has(key), false);
});

test('plaintext migration and empty budgets remained compatible with and without Web Locks', async () => {
  let locked = 0;
  const r = runtime(new Map(), new Map(), {
    navigator: {
      locks: {
        request: async (_key, fn) => {
          locked++;
          return fn();
        },
      },
    },
  });
  assert.equal(await r.decryptFromDemoStorage(key, null), null);
  assert.deepEqual(plain(await r.decryptFromDemoStorage(key, JSON.stringify(payload))), payload);
  const raw = await r.encryptForDemoStorage(key, { transactions: [], recurring: [] });
  assert.equal(locked, 1);
  assert.deepEqual(plain(await r.decryptFromDemoStorage(key, raw)), {
    transactions: [],
    recurring: [],
  });
});
