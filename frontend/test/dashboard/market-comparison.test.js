const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const vm = require('node:vm');
const { buildSync } = require('../../landing/node_modules/esbuild');
const context = { module: { exports: {} } };
vm.runInNewContext(
  buildSync({
    entryPoints: [path.join(__dirname, '../../dashboard/src/investing/market-comparison.ts')],
    bundle: true,
    write: false,
    format: 'cjs',
    platform: 'node',
  }).outputFiles[0].text,
  context,
);
const { alignMarketPerformance } = context.module.exports;
const snapshot = (symbol, rows) => ({
  symbol,
  points: rows.map(([date, close]) => ({ date, close })),
});
test('comparison aligned only actual shared dates and normalized each independent starting balance', () => {
  const result = alignMarketPerformance([
    snapshot('A', [
      ['2026-01-02', 10],
      ['2026-01-05', 12],
      ['2026-01-06', 15],
    ]),
    snapshot('B', [
      ['2026-01-03', 99],
      ['2026-01-05', 100],
      ['2026-01-06', 90],
    ]),
  ]);
  assert.deepEqual(Array.from(result.dates), ['2026-01-05', '2026-01-06']);
  assert.equal(result.series[0].values[0].value, 100);
  assert.equal(result.series[0].values[1].value, 125);
  assert.equal(result.series[1].values[1].value, 90);
});
test('comparison omitted incompatible ranges and non-finite normalized returns', () => {
  assert.equal(
    alignMarketPerformance([snapshot('A', [['2026-01-01', 1]]), snapshot('B', [['2026-02-01', 1]])])
      .series.length,
    0,
  );
  assert.equal(
    alignMarketPerformance([
      snapshot('A', [
        ['2026-01-01', 1e-310],
        ['2026-01-02', 1e12],
      ]),
      snapshot('B', [
        ['2026-01-01', 1],
        ['2026-01-02', 2],
      ]),
    ]).series.length,
    0,
  );
  assert.equal(alignMarketPerformance([]).series.length, 0);
});
