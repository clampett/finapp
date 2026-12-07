const test = require('node:test');
const assert = require('node:assert/strict');
const { browserRuntime } = require('../../scripts/qa/browser-runtime.cjs');

test('DOM polling kept source unchanged and released remote DOM references', async () => {
  const calls = [];
  const values = [
    { objectId: 'dom-element', type: 'object' },
    { value: null },
    { value: false },
    { value: 0 },
    { value: true },
  ];
  const runtime = browserRuntime(async (method, params) => {
    calls.push({ method, params });
    return method === 'Runtime.evaluate' ? { result: values.shift() } : {};
  });
  const source = 'document.querySelector("dialog")';
  assert.equal(await runtime.test(source), true);
  assert.equal(calls[0].params.expression, source);
  assert.equal(calls[0].params.returnByValue, undefined);
  assert.equal(calls[1].method, 'Runtime.releaseObject');
  for (const expected of [false, false, false, true])
    assert.equal(await runtime.test(source), expected);
});

test('browser arguments stayed in protocol data rather than executable source', async () => {
  const calls = [];
  const value = '";globalThis.injected=true;//\n` ${execute} \u2028\u2029';
  const runtime = browserRuntime(async (method, params) => {
    calls.push({ method, params });
    if (method === 'Runtime.evaluate') return { result: { objectId: 'current-window' } };
    return { result: { value } };
  });
  assert.equal(await runtime.invoke((argument) => argument, value), value);
  assert.equal(calls[0].params.expression, 'globalThis');
  assert.equal(calls[1].method, 'Runtime.callFunctionOn');
  assert.deepEqual(calls[1].params.arguments, [{ value }]);
  assert.match(calls[1].params.functionDeclaration, /=> argument$/);
  assert.equal(calls[1].params.functionDeclaration.includes(value), false);
  assert.equal(calls[1].params.awaitPromise, true);
  assert.equal(calls[2].method, 'Runtime.releaseObject');
});

test('browser invocation acquired a fresh realm and released handles after errors', async () => {
  let generation = 0;
  const released = [];
  const runtime = browserRuntime(async (method, params) => {
    if (method === 'Runtime.evaluate') return { result: { objectId: `window-${++generation}` } };
    if (method === 'Runtime.releaseObject') {
      released.push(params.objectId);
      return {};
    }
    if (generation === 1)
      return { exceptionDetails: { exception: { description: 'Browser failure' } } };
    return { result: { value: params.arguments[0].value } };
  });
  await assert.rejects(
    runtime.invoke((value) => value, 'first'),
    /Browser failure/,
  );
  assert.deepEqual(await runtime.invoke((value) => value, { nested: ['second', false, 0] }), {
    nested: ['second', false, 0],
  });
  assert.deepEqual(released, ['window-1', 'window-2']);
  await assert.rejects(runtime.invoke('not a function'), /Expected a browser function/);
});
