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
  external: ['./demo-key-store'],
}).outputFiles[0].text;
function runtime(local = new Map(), session = new Map(), keys = new Map(), blocked = false) {
  const storage = (map) => ({
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => map.set(k, v),
    removeItem: (k) => map.delete(k),
  });
  const context = {
    module: { exports: {} },
    require: () => ({
      readDemoKey: async (k) => {
        if (blocked) throw Error('blocked');
        return keys.get(k) ?? null;
      },
      persistDemoKey: async (k, v, replace) => {
        if (blocked) throw Error('blocked');
        if (replace || !keys.has(k)) keys.set(k, v);
        return keys.get(k);
      },
    }),
    crypto: globalThis.crypto,
    TextEncoder,
    TextDecoder,
    btoa,
    atob,
    localStorage: storage(local),
    sessionStorage: storage(session),
  };
  vm.runInNewContext(compiled, context);
  return { ...context.module.exports, local, session, keys };
}
const key = 'finapp-budget-v1:demo:2',
  payload = { transactions: [{ id: 1, amount: 25 }], recurring: [] };
const plain = (v) => JSON.parse(JSON.stringify(v));
async function legacy(r) {
  const handle = await r.deriveDemoCryptoKey(key, 'legacy-test-material');
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cipher = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    handle,
    new TextEncoder().encode(JSON.stringify(payload)),
  );
  return 'enc:v1:' + r.toB64(iv) + ':' + r.toB64(new Uint8Array(cipher));
}
test('non-exportable handles survived reload without Web Storage secrets', async () => {
  const r = runtime();
  const raw = await r.encryptForDemoStorage(key, payload);
  r.local.set(key, raw);
  assert.equal(r.keys.get(key).extractable, false);
  await assert.rejects(crypto.subtle.exportKey('raw', r.keys.get(key)));
  assert.equal(r.local.has(key + ':k'), false);
  assert.equal(r.session.has(key + ':k'), false);
  assert.deepEqual(
    plain(await runtime(r.local, new Map(), r.keys).decryptFromDemoStorage(key, raw)),
    payload,
  );
});
test('authenticated legacy migration removed both string copies after key commit', async () => {
  const r = runtime(),
    raw = await legacy(r);
  r.local.set(key, raw);
  r.local.set(key + ':k', 'stale');
  r.session.set(key + ':k', 'legacy-test-material');
  assert.deepEqual(plain(await r.decryptFromDemoStorage(key, raw)), payload);
  assert.equal(r.keys.get(key).extractable, false);
  assert.equal(r.local.has(key + ':k'), false);
  assert.equal(r.session.has(key + ':k'), false);
  assert.equal(r.local.get(key), raw);
});
test('unavailable key storage never replaced ciphertext or removed legacy data', async () => {
  const r = runtime(),
    raw = await legacy(r);
  r.local.set(key, raw);
  r.local.set(key + ':k', 'legacy-test-material');
  await assert.rejects(runtime(r.local, r.session, r.keys, true).decryptFromDemoStorage(key, raw), {
    reason: 'unavailable',
  });
  assert.equal(r.local.get(key), raw);
  assert.equal(r.local.get(key + ':k'), 'legacy-test-material');
  await assert.rejects(
    runtime(new Map(), new Map(), new Map(), true).encryptForDemoStorage(key, payload),
    { reason: 'unavailable' },
  );
});
test('missing and wrong keys remained distinct and did not overwrite saved records', async () => {
  const r = runtime(),
    raw = await r.encryptForDemoStorage(key, payload);
  r.local.set(key, raw);
  r.keys.clear();
  await assert.rejects(r.decryptFromDemoStorage(key, raw), { reason: 'missing-key' });
  await assert.rejects(r.encryptForDemoStorage(key, payload), { reason: 'missing-key' });
  r.local.set(key + ':k', 'wrong');
  await assert.rejects(r.decryptFromDemoStorage(key, raw), { reason: 'unreadable' });
  assert.equal(r.local.get(key), raw);
});
test('keyless restart archived ciphertext and respected surviving keys and profile scope', async () => {
  const r = runtime(),
    raw = await r.encryptForDemoStorage(key, payload);
  r.local.set(key, raw);
  await assert.rejects(r.archiveKeylessDemoBudget(key, raw));
  r.keys.clear();
  await assert.rejects(r.archiveKeylessDemoBudget('finapp-budget-v1:user:2', raw));
  const backup = await r.archiveKeylessDemoBudget(key, raw);
  assert.equal(r.local.get(backup), raw);
  assert.equal(r.local.has(key), false);
  const next = await r.encryptForDemoStorage(key, payload);
  assert.deepEqual(plain(await r.decryptFromDemoStorage(key, next)), payload);
});
test('plaintext and malformed records kept explicit validation behavior', async () => {
  const r = runtime();
  assert.equal(await r.decryptFromDemoStorage(key, null), null);
  assert.deepEqual(plain(await r.decryptFromDemoStorage(key, JSON.stringify(payload))), payload);
  for (const raw of ['null', '[]', '{bad', '{"transactions":7}'])
    await assert.rejects(r.decryptFromDemoStorage(key, raw), { reason: 'unreadable' });
});
