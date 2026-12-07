const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const vm = require('node:vm');
const { buildSync } = require('../../landing/node_modules/esbuild/lib/main');
function load(file) {
  const context = { module: { exports: {} } };
  vm.runInNewContext(
    buildSync({
      entryPoints: [path.resolve(__dirname, '../../dashboard/src', file)],
      bundle: true,
      write: false,
      platform: 'node',
      format: 'cjs',
      define: { 'import.meta.env.VITE_API_URL': '""' },
    }).outputFiles[0].text,
    context,
  );
  return context.module.exports;
}
const csv = load('common/csv-export.ts');
const scenario = load('workspace/scenario-csv.ts');
const finance = load('common/finance.ts');
const reader = load('workspace/import/csv-reader.ts');
test('CSV preserved quotes, commas, newlines, Unicode and numeric negatives while blocking formulas', () => {
  const text = csv.csvText([
    ['Name', 'Amount'],
    ['Café, "基金"\nSavings', -12.34],
    [' =HYPERLINK("bad")', 0],
    ['@SUM(1)', 1],
  ]);
  assert(text.startsWith('\uFEFF'));
  const table = reader.readCsv(text);
  assert.equal(table.rows[0][0], 'Café, "基金"\nSavings');
  assert.equal(table.rows[0][1], '-12.34');
  assert.equal(table.rows[1][0][0], "'");
  assert.equal(table.rows[2][0][0], "'");
  assert(table.rows.every((row) => row.length === 2));
});
test('Scenario spreadsheet backups restored amounts, zero routes, purposes, layout and settings exactly', () => {
  const graph = finance.parseGraph({
    nodes: [
      {
        id: 'cash',
        name: '=Danger, "text"',
        nodeType: 'CHECKING',
        amountOrBalance: -250,
        interestRateApr: 4,
        position: { x: -15, y: 123 },
        layoutCenter: true,
        groupLabel: "'=original",
        scenarioKind: 'what-if',
      },
      {
        id: 'loan',
        name: 'Loan',
        nodeType: 'DEBT',
        amountOrBalance: 500,
        interestRateApr: 8,
        minPayment: 0,
        disabled: true,
        archived: true,
      },
    ],
    edges: [
      {
        id: 'edge',
        sourceNodeId: 'cash',
        targetNodeId: 'loan',
        monthlyFixedFlow: 0,
        percentageFlow: null,
      },
    ],
    assumptions: { incomeBasis: 'net', taxRate: 30, incomeGrowth: -2, expenseGrowth: 3 },
  });
  assert.deepEqual(
    JSON.parse(JSON.stringify(scenario.parseScenarioCsv(csv.csvText(scenario.scenarioCsv(graph))))),
    JSON.parse(JSON.stringify(graph)),
  );
  assert.equal(
    scenario.isScenarioCsv(reader.readCsv(csv.csvText(scenario.scenarioCsv(graph))).headers),
    true,
  );
  assert.equal(scenario.isScenarioCsv(['Name', 'Type', 'Amount']), false);
  const parsedHeaders = reader.readCsv(csv.csvText(scenario.scenarioCsv(graph))).headers;
  assert.equal(scenario.isScenarioCsv([`${parsedHeaders[0]}|${parsedHeaders[1]}`, ...parsedHeaders.slice(2)]), false);
  assert.throws(() => scenario.parseScenarioCsv('Name,Amount\nSalary,100'));
  assert.throws(() =>
    scenario.parseScenarioCsv(
      csv.csvText(scenario.scenarioCsv(graph)).replace('FinApp scenario CSV v1', 'Unknown version'),
    ),
  );
});
for (const kind of ['monte_carlo', 'markov', 'debt'])
  test(`${kind} export retained actual results, assumptions, inputs and units`, () => {
    const value = {
      inputs: {
        inflation_rate: 0.025,
        nodes: [{ id: 'loan', name: 'Credit card', balance: 100 }],
        edges: [],
      },
      metrics: { monthly_income: 1500 },
      assumptions: ['Not a prediction'],
      warnings: ['Sample warning'],
      summary: { probability_target: 0.55 },
    };
    if (kind === 'debt')
      Object.assign(value, {
        debt: { avalanche: [{ month: 0, loan: 100 }], snowball: [{ month: 0, loan: 100 }] },
        debt_labels: { loan: 'Credit card' },
        debt_summary: { avalanche: { paid_off: false } },
      });
    else value[kind] = [{ year: 0, p10: -10, p50: 100, p90: 200, reference: 50 }];
    const text = csv.csvText(csv.simulationCsv(value));
    assert(text.includes(kind === 'debt' ? 'Future USD (nominal)' : "Today's USD"));
    assert(text.includes('Not a prediction'));
    assert(text.includes('Credit card'));
    assert(text.includes('0.55'));
    if (kind === 'debt') {
      assert(text.includes('Avalanche'));
      assert(text.includes('Snowball'));
    } else {
      assert(text.includes('Median P50 (USD)'));
      assert(text.includes('"-10"'));
    }
  });
