// Compared the browser's actual budget implementation with all three Python models on seeded scenarios.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { spawnSync } = require('node:child_process');
const { buildSync } = require('../../landing/node_modules/esbuild/lib/main');
const root = path.resolve(__dirname, '../../..');
function moduleAt(file) {
  const source = buildSync({
    entryPoints: [path.join(root, 'frontend/dashboard/src', file)],
    bundle: true,
    write: false,
    platform: 'node',
    format: 'cjs',
    define: { 'import.meta.env.VITE_API_URL': '""' },
  }).outputFiles[0].text;
  const context = { module: { exports: {} } };
  vm.runInNewContext(source, context);
  return context.module.exports;
}
const finance = moduleAt('common/finance.ts');
const { scopeGraph } = moduleAt('workspace/graph-workspace.ts');
let seed = 704219;
const random = (max) => {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return seed % max;
};
const cases = [];
for (let index = 0; index < 160; index++) {
  const kinds = [
    'INCOME',
    'CHECKING',
    'SAVINGS',
    'INVESTMENT',
    'DEBT',
    'EXPENSE',
    'INCOME',
    'DEBT',
    'EXPENSE',
  ];
  const graph = {
    nodes: kinds.map((nodeType, i) => ({
      id: `n${i}`,
      name: `Account ${i}`,
      nodeType,
      amountOrBalance: index === 0 ? 0.03 : random(900000) / 100,
      interestRateApr: random(40),
      frequency: ['daily', 'weekly', 'biweekly', 'monthly', 'quarterly', 'yearly'][random(6)],
      intervalCount: index === 0 ? 2 : 1 + random(4),
      ...(i === 4 && index % 3 === 0 ? { minPayment: random(50000) / 100 } : {}),
      disabled: index % 4 === 0 && i === 1,
      archived: index % 5 === 0 && i === 7,
    })),
    edges: [2, 3, 4, 5, 7, 8].map((target, i) => ({
      id: `e${i}`,
      sourceNodeId: 'n1',
      targetNodeId: `n${target}`,
      monthlyFixedFlow: index % 2 ? random(100000) / 100 : null,
      percentageFlow: index % 2 ? null : random(101),
    })),
    assumptions: {
      incomeBasis: index % 2 ? 'gross' : 'net',
      taxRate: random(61),
      incomeGrowth: 0,
      expenseGrowth: 0,
    },
  };
  const selected = scopeGraph(
    graph,
    'selected',
    graph.nodes.filter((_, i) => index % 3 || i % 2).map((n) => n.id),
  );
  const totals = finance.totals(selected);
  const rate = random(101);
  const allocation = finance.allocations(selected, totals.surplus, rate);
  const settings = selected.assumptions;
  cases.push({
    expected: {
      monthly_income: totals.income,
      monthly_taxes: totals.taxes,
      take_home_income: totals.takeHome,
      monthly_expenses: totals.expenses,
      minimum_debt_payments: totals.payments,
      monthly_surplus: totals.surplus,
      initial_investment: totals.netWorth,
      planned_investment: allocation.plannedInvestment,
      planned_savings: allocation.plannedSavings,
      unassigned_surplus: totals.surplus > 0 ? allocation.unassigned : totals.surplus,
      monthly_cash_saving: allocation.cash,
      monthly_contribution: allocation.investment,
    },
    payload: {
      years: 1,
      investment_rate: rate,
      market_source: 'manual',
      annual_return: 0,
      annual_volatility: 0,
      income_basis: settings.incomeBasis,
      tax_rate: settings.taxRate / 100,
      nodes: selected.nodes.map((n) => ({
        id: n.id,
        name: n.name,
        type: n.nodeType,
        balance: n.amountOrBalance,
        apr: n.interestRateApr,
        frequency: n.frequency,
        interval_count: n.intervalCount,
        ...(n.minPayment != null ? { min_payment: n.minPayment } : {}),
      })),
      edges: selected.edges.map((e) => ({
        source: e.sourceNodeId,
        target: e.targetNodeId,
        monthly_fixed_flow: e.monthlyFixedFlow,
        percentage_flow: e.percentageFlow,
      })),
    },
  });
}
const venvPython = path.join(
  root,
  process.platform === 'win32'
    ? 'python-backend/.venv/Scripts/python.exe'
    : 'python-backend/.venv/bin/python',
);
const python =
  process.env.AUDIT_PYTHON ||
  (fs.existsSync(venvPython) ? venvPython : process.platform === 'win32' ? 'python' : 'python3');
const result = spawnSync(
  python,
  [
    '-c',
    `import sys,json
from app.routers.simulate import SimulationRequest,run_simulation
cases=json.load(sys.stdin)
out=[]
for case in cases:
 for mode in ('monte_carlo','markov','debt'):
  data=run_simulation(SimulationRequest(**case['payload'],sim_type=mode))
  out.append({'mode':mode,'metrics':data['metrics']})
json.dump(out,sys.stdout,allow_nan=False)
`,
  ],
  {
    cwd: path.join(root, 'python-backend'),
    input: JSON.stringify(cases),
    encoding: 'utf8',
    maxBuffer: 20e6,
  },
);
assert.equal(result.status, 0, result.stderr);
const outputs = JSON.parse(result.stdout);
outputs.forEach(({ mode, metrics }, i) => {
  const expected = cases[Math.floor(i / 3)].expected;
  for (const [key, value] of Object.entries(expected)) {
    if (mode === 'debt' && key === 'monthly_contribution') continue; // Repayment redirects surplus instead of investing it.
    assert(
      Math.abs(value - metrics[key]) < 1e-6,
      `case ${Math.floor(i / 3)} ${mode} ${key}: browser=${value} Python=${metrics[key]}`,
    );
  }
});
console.log(
  `Passed ${cases.length} seeded budget/selection cases across ${outputs.length} real model runs.`,
);
