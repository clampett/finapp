const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const vm = require('node:vm');
const { buildSync } = require('../../landing/node_modules/esbuild');

function load(file, storage = new Map()) {
  const context = {
    module: { exports: {} },
    Error,
    AbortController,
    AbortSignal,
    DOMException,
    setTimeout,
    clearTimeout,
    localStorage: {
      getItem: (key) => storage.get(key) ?? null,
      setItem: (key, value) => storage.set(key, value),
    },
  };
  vm.runInNewContext(
    buildSync({
      entryPoints: [path.join(__dirname, '../../dashboard/src/investing', file)],
      bundle: true,
      write: false,
      platform: 'node',
      format: 'cjs',
    }).outputFiles[0].text,
    context,
  );
  return context.module.exports;
}
const data = load('market-desk-data.ts'),
  model = load('market-desk-model.ts');
const stock = (symbol) => ({ symbol, name: symbol, kind: 'stock' });
const now = Date.parse('2026-12-09T17:00:00Z');
const history = (symbol, extra = {}) => ({
  symbol,
  currency: 'USD',
  period: '1mo',
  interval: '1d',
  fetched_at: new Date(now).toISOString(),
  stale: false,
  points: [
    { date: '2026-12-01', close: 100 },
    { date: '2026-12-02', close: 125 },
  ],
  ...extra,
});
const response = (body) => ({ ok: true, status: 200, json: async () => body });
const tick = () => new Promise((resolve) => setImmediate(resolve));

test('discovery covered broad stock/crypto names while accepting valid symbols outside its catalog', () => {
  assert(data.MARKET_CATALOG.filter((i) => i.kind === 'stock').length >= 100);
  assert(data.MARKET_CATALOG.filter((i) => i.kind === 'crypto').length >= 40);
  assert.equal(data.filterCatalog('nvidia')[0].symbol, 'NVDA');
  assert.equal(data.filterCatalog('bitcoin', 'crypto')[0].symbol, 'BTC');
  assert(data.filterCatalog('broad market', 'stock').every((i) => i.kind === 'stock'));
  assert.equal(data.filterCatalog('[', 'all').length, 0);
  assert.equal(data.normalizeInstrument(stock('UNKNOWN')).symbol, 'UNKNOWN');
  assert.equal(data.normalizeInstrument({ symbol: '../X', kind: 'stock' }), null);
  assert.equal(data.normalizeInstrument({ symbol: 'BTC-USD', kind: 'crypto' }), null);
  assert.equal(data.DEFAULT_WATCHLIST.length, 9);
});

test('watchlists retained empty choices, isolated profiles, normalized duplicates and capped persisted records', () => {
  const storage = new Map(),
    mod = load('market-desk-data.ts', storage);
  assert.equal(mod.readWatchlist('demo:1').length, 9);
  mod.saveWatchlist('demo:1', []);
  assert.equal(mod.readWatchlist('demo:1').length, 0);
  assert.equal(mod.readWatchlist('user:1').length, 9);
  const parsed = mod.parseWatchlist([
    stock('aapl'),
    stock('AAPL'),
    { symbol: 'AAPL', kind: 'crypto', name: 'Different instrument kind' },
    { symbol: 'BAD/', kind: 'stock' },
  ]);
  assert.deepEqual(Array.from(parsed, mod.instrumentKey), ['stock:AAPL', 'crypto:AAPL']);
  mod.saveWatchlist(
    'user:1',
    Array.from({ length: 30 }, (_, i) => stock('S' + i)),
  );
  assert.equal(mod.readWatchlist('user:1').length, 24);
  storage.set('finapp-market-watchlist-v1:demo:2', '{bad');
  assert.equal(mod.readWatchlist('demo:2').length, 9);
});

test('market snapshots required matching USD identity, ordered finite observations and finite changes', () => {
  const valid = model.parseMarketSnapshot(stock('AAPL'), history('AAPL'), now);
  assert.equal(valid.change, 25);
  assert.equal(valid.last, 125);
  assert.equal(valid.fetchedAt, now);
  for (const extra of [
    { currency: undefined },
    { currency: 'EUR' },
    { symbol: 'MSFT' },
    { period: '1y' },
    { points: [] },
    {
      points: [
        { date: 'bad', close: 10 },
        { date: '2026-12-02', close: 12 },
      ],
    },
    {
      points: [
        { date: '2026-12-02', close: 10 },
        { date: '2026-12-01', close: 12 },
      ],
    },
    {
      points: [
        { date: '2026-12-01', close: 10 },
        { date: '2026-12-01', close: 12 },
      ],
    },
    {
      points: [
        { date: '2026-12-01', close: 0 },
        { date: '2026-12-02', close: 12 },
      ],
    },
    {
      points: [
        { date: '2026-12-01', close: 1e-320 },
        { date: '2026-12-02', close: 1e12 },
      ],
    },
    { fetched_at: 'invalid' },
    { fetched_at: new Date(now + 600000).toISOString() },
  ])
    assert.throws(() => model.parseMarketSnapshot(stock('AAPL'), history('AAPL', extra), now));
});

test('shared requests stayed alive for remaining consumers and cancelled their final owner', async () => {
  const requests = [];
  const loader = model.createMarketLoader(
    (url, options) =>
      new Promise((resolve, reject) => {
        requests.push({ url, options, resolve });
        options.signal.addEventListener(
          'abort',
          () => reject(new DOMException('Aborted', 'AbortError')),
          { once: true },
        );
      }),
    '/api/v1',
    () => now,
  );
  const first = new AbortController(),
    second = new AbortController();
  const one = loader.load(stock('AAPL'), first.signal),
    two = loader.load(stock('AAPL'), second.signal);
  assert.equal(requests.length, 1);
  first.abort();
  await assert.rejects(one, { name: 'AbortError' });
  assert.equal(requests[0].options.signal.aborted, false);
  requests[0].resolve(response(history('AAPL')));
  assert.equal((await two).last, 125);
  await tick();
  const last = new AbortController();
  const cancelled = loader.load(stock('MSFT'), last.signal);
  last.abort();
  await assert.rejects(cancelled, { name: 'AbortError' });
  assert.equal(requests[1].options.signal.aborted, true);
  await tick();
  assert.equal(loader.inspect().pending, 0);
});

test('loader capped concurrency at three and removed cancelled queued work before dispatch', async () => {
  const requests = [];
  const loader = model.createMarketLoader(
    (url, options) =>
      new Promise((resolve, reject) => {
        requests.push({ url, options, resolve });
        options.signal.addEventListener(
          'abort',
          () => reject(new DOMException('Aborted', 'AbortError')),
          { once: true },
        );
      }),
    '/api/v1',
    () => now,
  );
  const controls = Array.from({ length: 6 }, () => new AbortController());
  const promises = controls.map((controller, i) => loader.load(stock('S' + i), controller.signal));
  assert.equal(requests.length, 3);
  assert.equal(loader.inspect().queued, 3);
  controls[5].abort();
  await assert.rejects(promises[5], { name: 'AbortError' });
  for (let i = 0; i < 5; i++) {
    const request = requests[i];
    const symbol = request.url.match(/stocks\/([^/]+)\/chart/)[1];
    request.resolve(response(history(symbol)));
    await promises[i];
    await tick();
    assert(loader.inspect().active <= 3);
  }
  assert.equal(requests.length, 5);
  assert.equal(loader.inspect().queued, 0);
});

test('cache reused fresh histories, marked bounded outage fallback and retained original fetch metadata', async () => {
  let time = now,
    calls = 0,
    failed = false;
  const loader = model.createMarketLoader(
    async () => {
      calls++;
      if (failed) throw Error('Provider unavailable');
      return response(history('AAPL'));
    },
    '/api/v1',
    () => time,
  );
  const signal = new AbortController().signal;
  assert.equal((await loader.load(stock('AAPL'), signal)).last, 125);
  await loader.load(stock('AAPL'), signal);
  assert.equal(calls, 1);
  time += model.MARKET_CACHE_TTL + 1;
  failed = true;
  const stale = await loader.load(stock('AAPL'), signal);
  assert.equal(stale.stale, true);
  assert.equal(stale.fetchedAt, now);
  assert.equal(stale.error, 'Provider unavailable');
  time = now + model.MARKET_CACHE_STALE_LIMIT + 1;
  await assert.rejects(loader.load(stock('AAPL'), signal), /Provider unavailable/);
});

test('LRU cache stayed bounded and forced refresh did not cache a cancelled late response', async () => {
  let calls = 0;
  const loader = model.createMarketLoader(
    async (url) => {
      calls++;
      return response(history(url.match(/stocks\/([^/]+)\/chart/)[1]));
    },
    '/api/v1',
    () => now,
  );
  const signal = new AbortController().signal;
  for (let i = 0; i < 82; i++) await loader.load(stock('S' + i), signal);
  assert.equal(loader.inspect().cached, model.MARKET_CACHE_LIMIT);
  await loader.load(stock('S81'), signal);
  assert.equal(calls, 82);
  await loader.load(stock('S0'), signal);
  assert.equal(calls, 83);
  await loader.load(stock('S0'), signal, true);
  assert.equal(calls, 84);
  let resolve;
  const lateLoader = model.createMarketLoader(
    () =>
      new Promise((done) => {
        resolve = done;
      }),
    '/api/v1',
    () => now,
  );
  const controller = new AbortController(),
    late = lateLoader.load(stock('AAPL'), controller.signal);
  controller.abort();
  await assert.rejects(late, { name: 'AbortError' });
  resolve(response(history('AAPL')));
  await tick();
  assert.equal(lateLoader.inspect().cached, 0);
});
