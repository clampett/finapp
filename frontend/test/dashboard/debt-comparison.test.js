const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const path = require('node:path');
const { buildSync } = require('../../landing/node_modules/esbuild/lib/main');
const context = { module: { exports: {} } };
vm.runInNewContext(
  buildSync({
    entryPoints: [path.resolve(__dirname, '../../dashboard/src/simulation/debt-comparison.ts')],
    bundle: true,
    write: false,
    platform: 'node',
    format: 'cjs',
  }).outputFiles[0].text,
  context,
);
const { debtComparison } = context.module.exports;
test('Different payoff lengths retained one common chart horizon', () => {
  const result = {
    debt_labels: { a: 'A' },
    debt: {
      avalanche: [
        { month: 0, a: 100 },
        { month: 1, a: 0 },
      ],
      snowball: [
        { month: 0, a: 100 },
        { month: 1, a: 50 },
        { month: 2, a: 0 },
      ],
    },
  };
  assert.equal(debtComparison(result).months, 2);
  assert.equal(debtComparison(result).identical, false);
});
test('Equal headline totals did not hide different monthly loan allocations', () => {
  const result = {
    debt_labels: { a: 'A', b: 'B' },
    debt: {
      avalanche: [
        { month: 0, a: 100, b: 100 },
        { month: 1, a: 0, b: 100 },
      ],
      snowball: [
        { month: 0, a: 100, b: 100 },
        { month: 1, a: 100, b: 0 },
      ],
    },
  };
  assert.equal(debtComparison(result).identical, false);
  assert.equal(debtComparison(result).explanation, '');
});
test('A single selected loan explained identical strategies', () => {
  const rows = [
    { month: 0, a: 100 },
    { month: 1, a: 0 },
  ];
  const result = debtComparison({
    debt_labels: { a: 'A' },
    debt: { avalanche: rows, snowball: rows },
  });
  assert(result.identical);
  assert.match(result.explanation, /Only one debt/);
});
test('A budget clearing every loan immediately explained the tie', () => {
  const rows = [
    { month: 0, a: 100, b: 100 },
    { month: 1, a: 0, b: 0 },
  ];
  const result = debtComparison({
    debt_labels: { a: 'A', b: 'B' },
    debt: { avalanche: rows, snowball: rows },
    debt_summary: { avalanche: { paid_off: true } },
  });
  assert.match(result.explanation, /first month/);
  assert.equal(result.months, 1);
});
