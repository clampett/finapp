const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const vm = require('node:vm');
const { buildSync } = require('../../landing/node_modules/esbuild');
const runtime = { module: { exports: {} } };
vm.runInNewContext(buildSync({ entryPoints: [path.join(__dirname, '../../dashboard/src/investing/trading-chart-model.ts')], bundle: true, write: false, platform: 'node', format: 'cjs' }).outputFiles[0].text, runtime);
const { parseTradingHistory, movingAverage, historyStats } = runtime.module.exports;
const fixture = { symbol: 'AAPL', period: '1mo', interval: '1d', stale: false, points: [{ date: '2026-11-02', close: 100 }, { date: '2026-11-03', close: 110 }, { date: '2026-11-04', close: 90 }] };

test('trading history retained dates and raw USD prices without inventing observations', () => {
  const result = parseTradingHistory(fixture, 'AAPL', '1mo');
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
  for (const value of [{ ...fixture, symbol: 'MSFT' }, { ...fixture, period: '1y' }, { ...fixture, points: [] }, { ...fixture, points: [{ date: 'bad', close: 1 }] }, { ...fixture, points: [{ date: '2026-01-01', close: Infinity }] }, { ...fixture, points: [fixture.points[1], fixture.points[0]] }, { ...fixture, points: [fixture.points[0], fixture.points[0]] }, { ...fixture, points: Array(2001).fill(fixture.points[0]) }]) assert.throws(() => parseTradingHistory(value, 'AAPL', '1mo'));
});
test('moving averages required a complete trailing window and never looked ahead', () => {
  const points = Array.from({ length: 25 }, (_, i) => ({ date: String(i), time: i, close: i + 1 }));
  const average = movingAverage(points);
  assert(average.slice(0, 19).every(value => value === null));
  assert.equal(average[19], 10.5);
  assert.equal(average[20], 11.5);
  assert.equal(average[24], 15.5);
  assert.throws(() => movingAverage(points, 0));
  assert.equal(historyStats([]), null);
});
