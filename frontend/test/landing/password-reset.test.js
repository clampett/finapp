const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { transformSync } = require('../../landing/node_modules/esbuild');
function page() {
  const nodes = new Map(
    [
      'reset-request-form',
      'reset-complete-form',
      'reset-status',
      'reset-error',
      'reset-email',
      'reset-code',
      'reset-password',
      'reset-confirm',
      'request-reset-button',
      'complete-reset-button',
      'username',
    ].map((id) => [
      id,
      {
        value: '',
        textContent: '',
        hidden: true,
        disabled: false,
        events: {},
        focus() {},
        reportValidity: () => true,
        addEventListener(type, fn) {
          this.events[type] = fn;
        },
      },
    ]),
  );
  const requests = [];
  const lifecycle = {};
  const sandbox = {
    module: { exports: {} },
    exports: {},
    AbortController,
    AbortSignal,
    TextEncoder,
    document: { getElementById: (id) => nodes.get(id) },
    window: { addEventListener: (name, handler) => (lifecycle[name] = handler) },
    fetch: async (url, options) => {
      requests.push({ url, options });
      return { ok: true, json: async () => ({ message: 'ok' }) };
    },
  };
  const code = transformSync(
    fs.readFileSync(path.join(__dirname, '../../landing/src/ts/password-reset.ts'), 'utf8'),
    { loader: 'ts', format: 'cjs' },
  ).code;
  vm.runInNewContext(code, sandbox);
  return {
    nodes,
    requests,
    lifecycle,
    submit: async (id) => nodes.get(id).events.submit({ preventDefault() {} }),
  };
}
test('password recovery sent codes privately, validated new passwords and cleared secrets after completion', async () => {
  const p = page(),
    n = (id) => p.nodes.get(id);
  n('reset-email').value = ' user@example.com ';
  await p.submit('reset-request-form');
  assert.equal(p.requests[0].url, '/api/v1/auth/forgot-password');
  assert.deepEqual(JSON.parse(p.requests[0].options.body), { email: 'user@example.com' });
  assert(n('reset-status').textContent.includes('If an account matches'));
  assert.equal(n('reset-complete-form').hidden, false);
  n('reset-code').value = '123456';
  n('reset-password').value = 'new-password';
  n('reset-confirm').value = 'different';
  await p.submit('reset-complete-form');
  assert.equal(p.requests.length, 1);
  assert(n('reset-error').textContent.includes('do not match'));
  n('reset-password').value = n('reset-confirm').value = '🔒'.repeat(6);
  await p.submit('reset-complete-form');
  assert.equal(p.requests.length, 1);
  assert(n('reset-error').textContent.includes('12 characters'));
  n('reset-password').value = n('reset-confirm').value = '🔒'.repeat(20);
  await p.submit('reset-complete-form');
  assert.equal(p.requests.length, 1);
  assert(n('reset-error').textContent.includes('UTF-8'));
  n('reset-password').value = n('reset-confirm').value = 'new-password';
  await p.submit('reset-complete-form');
  assert.equal(p.requests[1].url, '/api/v1/auth/reset-password');
  assert.deepEqual(JSON.parse(p.requests[1].options.body), {
    email: 'user@example.com',
    token: '123456',
    password: 'new-password',
  });
  assert.equal(n('reset-password').value, '');
  assert.equal(n('reset-confirm').value, '');
  assert.equal(n('reset-code').value, '');
  assert.equal(n('reset-complete-form').hidden, true);
  assert(n('reset-status').textContent.includes('Sign in with your new password'));
});
