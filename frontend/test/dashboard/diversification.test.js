const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const vm = require('node:vm');
const { buildSync, transformSync } = require('../../landing/node_modules/esbuild');
const src = path.resolve(__dirname, '../../dashboard/src/investing');
const runtime = { module: { exports: {} } };
vm.runInNewContext(
  buildSync({
    entryPoints: [path.join(src, 'diversification-model.ts')],
    bundle: true,
    write: false,
    format: 'cjs',
    platform: 'node',
  }).outputFiles[0].text,
  runtime,
);
const model = runtime.module.exports;
const result = () => ({
  score: 70,
  rating: 'Moderately diversified',
  total_value: 100,
  by_type: [{ name: 'Stocks', percent: 100 }],
  by_sector: [{ name: 'Technology', percent: 100 }],
  warnings: [],
  unclassified: [],
});

test('diversification combined duplicate lots and preserved positive sub-cent USD valuations', () => {
  assert.equal(
    model.diversificationQuery([
      { symbol: 'aapl', value: 10 },
      { symbol: ' AAPL ', value: 20 },
      { symbol: 'TINY', value: 0.001 },
      { symbol: 'BAD', value: NaN },
      { symbol: 'ZERO', value: 0 },
    ]),
    'AAPL:30,TINY:0.001',
  );
});

test('diversification rejected invalid server data and withheld scores for unknown exposure', () => {
  assert(model.isResult(result()));
  for (const patch of [
    { score: 101 },
    { score: NaN },
    { total_value: -1 },
    { by_type: [{ name: 'Stock', percent: -1 }] },
    { unclassified: [{}] },
    { unclassified: ['UNKNOWN'] },
    { warnings: [{ level: 'bogus', message: 'x', code: 'x' }] },
  ])
    assert.equal(model.isResult({ ...result(), ...patch }), false);
  assert(model.isResult({ ...result(), score: null, unclassified: ['UNKNOWN'] }));
});

// Exercised request cancellation and rendering across portfolio changes without a network dependency.
function harness() {
  const states = [];
  let index = 0,
    effect,
    cleanup,
    dependencies;
  const timers = new Map();
  const requests = [];
  const react = {
    useState(initial) {
      const i = index++;
      if (!(i in states)) states[i] = initial;
      return [
        states[i],
        (value) => {
          states[i] = typeof value === 'function' ? value(states[i]) : value;
        },
      ];
    },
    useEffect(fn, deps) {
      if (!dependencies || deps.some((v, i) => v !== dependencies[i])) {
        cleanup?.();
        effect = fn;
        dependencies = deps;
      }
    },
  };
  const jsx = (type, props) => ({ type, props });
  const context = {
    module: { exports: {} },
    AbortController,
    AbortSignal,
    window: {
      setTimeout(fn) {
        const id = timers.size + 1;
        timers.set(id, fn);
        return id;
      },
      clearTimeout(id) {
        timers.delete(id);
      },
    },
    fetch(url, options) {
      return new Promise((resolve) => requests.push({ url, options, resolve }));
    },
    require(name) {
      if (name === 'react') return react;
      if (name === 'react/jsx-runtime') return { jsx, jsxs: jsx, Fragment: 'fragment' };
      if (name.endsWith('/CurrencyContext'))
        return { useCurrency: () => ({ dollars: (n) => `EUR ${n * 2}` }) };
      if (name.endsWith('/finance')) return { API_BASE: '/api/v1' };
      if (name === './diversification-model') return model;
      throw Error(name);
    },
  };
  vm.runInNewContext(
    transformSync(fs.readFileSync(path.join(src, 'Diversification.tsx'), 'utf8'), {
      loader: 'tsx',
      format: 'cjs',
      jsx: 'automatic',
    }).code,
    context,
  );
  return {
    requests,
    render(positions) {
      index = 0;
      const tree = context.module.exports.Diversification({ positions });
      if (effect) {
        cleanup = effect();
        effect = null;
      }
      return tree;
    },
    async flush() {
      const fns = [...timers.values()];
      timers.clear();
      fns.forEach((fn) => fn());
      await new Promise(setImmediate);
    },
  };
}
const text = (tree) => JSON.stringify(tree);
function findButton(tree, label) {
  if (!tree || typeof tree !== 'object') return undefined;
  if (tree.type === 'button' && tree.props.children === label) return tree;
  return [tree.props?.children]
    .flat(Infinity)
    .map((child) => findButton(child, label))
    .find(Boolean);
}
test('diversification used shared currency and hid old results during changed portfolios, errors and empty selection', async () => {
  const h = harness();
  const a = [{ symbol: 'AAPL', value: 100 }],
    b = [{ symbol: 'MSFT', value: 200 }];
  h.render(a);
  await h.flush();
  h.requests[0].resolve({ ok: true, json: async () => result() });
  await h.flush();
  assert(text(h.render(a)).includes('EUR 200'));
  assert(!text(h.render(b)).includes('EUR 200'));
  assert(h.requests[0].options.signal.aborted);
  await h.flush();
  h.requests[1].resolve({ ok: false, status: 503, json: async () => ({ detail: 'Unavailable' }) });
  await h.flush();
  const error = text(h.render(b));
  assert(error.includes('Unavailable'));
  assert(error.includes('Retry check'));
  assert(!error.includes('EUR 200'));
  findButton(h.render(b), 'Retry check').props.onClick();
  h.render(b);
  await h.flush();
  assert.equal(h.requests.length, 3);
  h.requests[2].resolve({
    ok: true,
    json: async () => ({ ...result(), score: null, unclassified: ['MSFT'] }),
  });
  await h.flush();
  const incomplete = h.render(b);
  assert(text(incomplete).includes('score is withheld'));
  assert(findButton(incomplete, 'Check again'));
  assert(!text(h.render([])).includes('Unavailable'));
});

test('diversification ignored a late response from a removed portfolio', async () => {
  const h = harness();
  h.render([{ symbol: 'AAPL', value: 100 }]);
  await h.flush();
  h.render([]);
  h.requests[0].resolve({ ok: true, json: async () => result() });
  await h.flush();
  assert(!text(h.render([])).includes('EUR 200'));
});
