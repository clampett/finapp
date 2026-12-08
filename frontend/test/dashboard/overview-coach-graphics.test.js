const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const vm = require('node:vm');
const { buildSync } = require('../../landing/node_modules/esbuild');
function load(file) {
  const context = { module: { exports: {} } };
  vm.runInNewContext(
    buildSync({
      entryPoints: [path.resolve(__dirname, '../../dashboard/src', file)],
      bundle: true,
      write: false,
      format: 'cjs',
      platform: 'node',
      define: { 'import.meta.env.VITE_API_URL': '""' },
    }).outputFiles[0].text,
    context,
  );
  return context.module.exports;
}
const { overviewInsights, overviewCsv } = load('common/overview-insights.ts');
const { comparisonPoints, comparisonSummary, comparisonCsv } = load('coach/comparison-graphics.ts');
const node = (id, nodeType, amountOrBalance, other = {}) => ({
  id,
  name: id,
  nodeType,
  amountOrBalance,
  interestRateApr: 0,
  ...other,
});
test('overview graphics reconciled reserves, overdrafts, liabilities, wealth and monthly cash flow', () => {
  const graph = {
    nodes: [
      node('cash', 'CHECKING', -500),
      node('saving', 'SAVINGS', 1000),
      node('invest', 'INVESTMENT', 1000),
      node('property', 'ASSET', 500),
      node('loan', 'DEBT', 1500, { minPayment: 100 }),
      node('pay', 'INCOME', 1000),
      node('bills', 'EXPENSE', 200),
      node('alternative', 'INCOME', 99999, { scenarioKind: 'what-if' }),
      node('paused', 'ASSET', 99999, { disabled: true }),
      node('removed', 'DEBT', 99999, { archived: true }),
    ],
    edges: [],
    assumptions: { incomeBasis: 'gross', taxRate: 20 },
  };
  const before = JSON.stringify(graph),
    m = overviewInsights(graph, 500);
  assert.equal(m.t.assets, 3000);
  assert.equal(m.t.debt, 2000);
  assert.equal(m.t.netWorth, 1000);
  assert.equal(m.reserves, 500);
  assert.equal(m.commitments, 300);
  assert.equal(m.coverage, 0.375);
  assert.equal(m.t.surplus, 500);
  assert.equal(m.activeCount, 7);
  assert.equal(JSON.stringify(graph), before);
  assert.equal(overviewCsv(m).find((r) => r[0] === 'After bills')[1], 500);
});
test('overview zero income and deficits produced no invented percentages or reserve coverage', () => {
  const empty = overviewInsights({ nodes: [], edges: [] }, NaN);
  assert.equal(empty.coverage, null);
  assert.equal(empty.reserveMonths, null);
  assert.equal(empty.assetShare, 0);
  assert.equal(empty.t.netWorth, 0);
  const m = overviewInsights({
    nodes: [node('bill', 'EXPENSE', 100), node('loan', 'DEBT', 200, { minPayment: 10 })],
    edges: [],
  });
  assert.equal(m.coverage, null);
  assert.equal(m.t.surplus, -110);
  assert.equal(m.reserveMonths, 0);
  assert.equal(m.t.netWorth, -200);
});
const point = (year, p10, p50, p90) => ({ year, p10, p50, p90 });
const comparison = () => ({
  years: 10,
  label: 'Lower returns',
  preset: 'returns',
  baseline: {
    median: 500,
    downside: -100,
    targetChance: 0.72,
    path: [point(10, -100, 500, 900), point(1, -5, 100, 150), point(5, -20, 300, 550)],
  },
  stress: {
    median: 350,
    downside: -200,
    targetChance: 0.51,
    path: [point(1, -10, 90, 145), point(5, -50, 250, 500), point(10, -200, 350, 800)],
  },
});
test('coach range charts joined and ordered actual shared years without interpolating missing data', () => {
  const result = comparison(),
    before = JSON.stringify(result),
    points = comparisonPoints(result);
  assert.equal(points.map((p) => p.year).join(','), '1,5,10');
  assert.equal(points[1].baseline.p10, -20);
  assert.equal(points[2].stress.p90, 800);
  assert.equal(JSON.stringify(result), before);
  result.stress.path.splice(1, 1);
  assert.equal(
    comparisonPoints(result)
      .map((p) => p.year)
      .join(','),
    '1,10',
  );
});
test('coach ranges rejected invalid quantiles and unsupported years without inventing a band', () => {
  const r = comparison();
  r.stress.path = [point(1, 150, 90, 145), point(5, -50, NaN, 500), point(11, 0, 1, 2)];
  assert.equal(comparisonPoints(r).length, 0);
  r.baseline.path = undefined;
  r.stress.path = undefined;
  assert.equal(comparisonPoints(r).length, 0);
});
test('coach deltas distinguished probability points from dollars and exported saved assumptions with exact paths', () => {
  const r = comparison(),
    s = comparisonSummary(r);
  assert.equal(s.medianDelta, -150);
  assert(Math.abs(s.probabilityPoints + 21) < 1e-10);
  const rows = comparisonCsv(
    r,
    {
      annualReturn: 0.07,
      inflation: 0.025,
      fee: 0.002,
      target: 1000,
      investmentRate: 70,
      intensity: 1,
      volatility: 0.15,
    },
    'Scenario copy · Monte Carlo',
  );
  assert.equal(rows.find((r) => r[0] === 'Annual return (%)')[1], 7);
  assert.equal(rows.find((r) => r[0] === 'Target probability (%)')[1], 72);
  assert.equal(rows.at(-1).join(','), '10,-100,500,900,-200,350,800');
  assert(rows[4][0].includes('today’s USD'));
});
