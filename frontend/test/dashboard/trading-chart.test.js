const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const vm = require('node:vm');
const { buildSync } = require('../../landing/node_modules/esbuild');
const runtime = { module: { exports: {} } };
vm.runInNewContext(
  buildSync({
    entryPoints: [path.join(__dirname, '../../dashboard/src/investing/trading-chart-model.ts')],
    bundle: true,
    write: false,
    platform: 'node',
    format: 'cjs',
  }).outputFiles[0].text,
  runtime,
);
const {
  parseTradingHistory,
  movingAverage,
  historyStats,
  createTradingPriceFormatter,
  revealObservationTranslation,
} = runtime.module.exports;
const fixture = {
  currency: 'USD',
  fetched_at: '2026-11-04T17:00:00Z',
  adjusted: true,
  symbol: 'AAPL',
  period: '1mo',
  interval: '1d',
  stale: false,
  points: [
    { date: '2026-11-02', close: 100 },
    { date: '2026-11-03', close: 110 },
    { date: '2026-11-04', close: 90 },
  ],
};

test('trading history retained dates and raw USD prices without inventing observations', () => {
  const result = parseTradingHistory(fixture, 'AAPL', '1mo');
  assert.equal(result.currency, 'USD');
  assert.equal(result.fetchedAt, fixture.fetched_at);
  assert.equal(result.adjusted, true);
  assert.equal(result.points.length, 3);
  assert.equal(result.points[1].close, 110);
  assert.equal(result.points[0].time, Date.parse('2026-11-02T12:00:00Z'));
  const stats = historyStats(result.points);
  assert.equal(stats.high, 110);
  assert.equal(stats.low, 90);
  assert.equal(stats.change, -10);
  assert(Math.abs(stats.changePercent + 10) < 1e-9);
});
test('trading chart rejected symbol/range races, duplicate dates and corrupt prices', () => {
  for (const value of [
    { ...fixture, currency: 'EUR' },
    { ...fixture, currency: undefined },
    { ...fixture, symbol: 'MSFT' },
    { ...fixture, period: '1y' },
    { ...fixture, points: [] },
    { ...fixture, points: [{ date: 'bad', close: 1 }] },
    { ...fixture, points: [{ date: '2026-01-01', close: Infinity }] },
    { ...fixture, points: [fixture.points[1], fixture.points[0]] },
    { ...fixture, points: [fixture.points[0], fixture.points[0]] },
    { ...fixture, points: Array(2001).fill(fixture.points[0]) },
  ])
    assert.throws(() => parseTradingHistory(value, 'AAPL', '1mo'));
});
test('moving averages required a complete trailing window and never looked ahead', () => {
  const points = Array.from({ length: 25 }, (_, i) => ({ date: String(i), time: i, close: i + 1 }));
  const average = movingAverage(points);
  assert(average.slice(0, 19).every((value) => value === null));
  assert.equal(average[19], 10.5);
  assert.equal(average[20], 11.5);
  assert.equal(average[24], 15.5);
  assert.throws(() => movingAverage(points, 0));
  assert.equal(historyStats([]), null);
});

test('tiny crypto prices and signed changes stayed nonzero in selected display currencies', () => {
  const usd = createTradingPriceFormatter('USD', 1);
  assert.equal(usd(0.00001234), '$0.00001234');
  assert.equal(usd(-0.00000025), '-$0.00000025');
  assert.equal(usd(0), '$0.00');
  assert.equal(usd(100.25), '$100.25');
  assert.equal(createTradingPriceFormatter('EUR', 0.9)(0.00001234), '€0.000011106');
  assert.equal(createTradingPriceFormatter('JPY', 150)(100), '¥15,000');
});

test('keyboard observation reveal respected both zoom boundaries without moving an already visible point', () => {
  assert.equal(revealObservationTranslation(200, 10, 500, 2, -100), -100);
  assert.equal(revealObservationTranslation(-100, 10, 500, 2, -100), -10);
  assert.equal(revealObservationTranslation(700, 10, 500, 2, -100), -300);
  assert.equal(revealObservationTranslation(-1000, 10, 500, 2, -100), -10);
  assert.equal(revealObservationTranslation(5000, 10, 500, 2, -100), -500);
  assert.equal(revealObservationTranslation(1000, 10, 500, 1, 0), 0);
});

test('extreme malformed histories could not create infinite normalized returns', () => {
  assert.throws(() =>
    parseTradingHistory(
      {
        ...fixture,
        points: [
          { date: '2026-01-01', close: 1e-310 },
          { date: '2026-01-02', close: 1e12 },
        ],
      },
      'AAPL',
      '1mo',
    ),
  );
});
