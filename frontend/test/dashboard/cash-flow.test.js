const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const vm = require('node:vm');
const { buildSync } = require('../../landing/node_modules/esbuild');
const context = { module: { exports: {} } };
vm.runInNewContext(
  buildSync({
    entryPoints: [path.resolve(__dirname, '../../dashboard/src/cashflow/cash-flow-model.ts')],
    bundle: true,
    write: false,
    format: 'cjs',
    platform: 'node',
    define: { 'import.meta.env.VITE_API_URL': '""' },
  }).outputFiles[0].text,
  context,
);
const { cashFlowModel, cashFlowCsv } = context.module.exports;
const node = (id, nodeType, amountOrBalance, extra = {}) => ({
  id,
  name: id,
  nodeType,
  amountOrBalance,
  interestRateApr: 0,
  ...extra,
});
const fixture = () => ({
  nodes: [
    node('Pay', 'INCOME', 1000),
    node('Cash', 'CHECKING', 1500),
    node('Rent', 'EXPENSE', 200),
    node('Loan', 'DEBT', 5000, { minPayment: 100 }),
    node('Reserve', 'SAVINGS', 2000),
    node('Fund', 'INVESTMENT', 800),
  ],
  edges: [
    {
      id: 's',
      sourceNodeId: 'Cash',
      targetNodeId: 'Reserve',
      monthlyFixedFlow: 100,
      percentageFlow: null,
    },
    {
      id: 'i',
      sourceNodeId: 'Cash',
      targetNodeId: 'Fund',
      monthlyFixedFlow: 50,
      percentageFlow: null,
    },
  ],
  assumptions: { incomeBasis: 'gross', taxRate: 20, incomeGrowth: 0, expenseGrowth: 0 },
});
const close = (a, b) => assert(Math.abs(a - b) < 1e-7, `${a} != ${b}`);
test('cash-flow graphics reconciled net income, commitments, transfers and unassigned money', () => {
  const graph = fixture(),
    before = JSON.stringify(graph),
    m = cashFlowModel(graph);
  close(m.budget.takeHome, 800);
  close(m.commitments, 300);
  close(m.budget.unassigned, 350);
  close(m.allocationTotal, 800);
  close(m.reserve, 3500);
  close(m.reserveMonths, 3500 / 300);
  close(m.rows.find((r) => r.node.id === 'Reserve').amount, 100);
  close(m.rows.find((r) => r.node.id === 'Fund').amount, 50);
  assert.equal(JSON.stringify(graph), before);
});
test('cash-flow shortfalls stayed distinct from income and unfunded transfers', () => {
  const g = fixture();
  g.nodes[0].disabled = true;
  const m = cashFlowModel(g);
  close(m.shortfall, 300);
  close(m.budget.income, 0);
  close(m.budget.plannedSavings, 0);
  close(m.budget.plannedInvestment, 0);
  close(m.budget.unassigned, 0);
  close(m.allocationTotal, 300);
  close(m.rows.find((r) => r.node.id === 'Reserve').amount, 0);
});
test('cash-flow views excluded archived and what-if nodes while retaining paused controls', () => {
  const g = fixture();
  g.nodes.push(node('Alternative', 'INCOME', 90000, { scenarioKind: 'what-if' }));
  g.nodes[2].archived = true;
  g.nodes[3].disabled = true;
  const m = cashFlowModel(g);
  assert(!m.rows.some((r) => r.node.id === 'Alternative' || r.node.id === 'Rent'));
  assert(m.rows.some((r) => r.node.id === 'Loan'));
  close(m.rows.find((r) => r.node.id === 'Loan').amount, 0);
  close(m.budget.income, 1000);
});
test('weekly amounts, overdrafts and annualized CSV stayed in planning units', () => {
  const g = fixture();
  g.nodes[0].frequency = 'weekly';
  g.nodes[0].amountOrBalance = 100;
  g.nodes[1].amountOrBalance = -500;
  const m = cashFlowModel(g);
  close(m.budget.income, 433.33);
  close(m.reserve, 1500);
  const rows = cashFlowCsv(m);
  const pay = rows.find((r) => r[0] === 'Pay');
  close(pay[3], 433.33);
  close(pay[4], 5199.96);
  assert(rows[1][0].includes('not a forecast'));
});
test('empty cash flow produced no invented income, division by zero or reserve ratio', () => {
  const m = cashFlowModel({ nodes: [], edges: [] });
  close(m.allocationTotal, 0);
  close(m.savingRate, 0);
  assert.equal(m.reserveMonths, null);
  assert.equal(m.rows.length, 0);
});
test('per-account transfer graphics matched shared allocation caps across seeded mixes', () => {
  let seed = 38219;
  const rand = (max) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed % max;
  };
  for (let i = 0; i < 160; i++) {
    const g = fixture();
    g.nodes[0].amountOrBalance = rand(10000);
    g.nodes[2].amountOrBalance = rand(5000);
    g.nodes.push(node('Reserve2', 'SAVINGS', 100), node('Fund2', 'INVESTMENT', 100));
    g.edges = ['Reserve', 'Fund', 'Reserve2', 'Fund2'].map((target, j) => ({
      id: 't' + j,
      sourceNodeId: 'Cash',
      targetNodeId: target,
      monthlyFixedFlow: j % 2 ? null : rand(2000),
      percentageFlow: j % 2 ? rand(101) : null,
    }));
    if (i % 3 === 0) g.nodes[4].disabled = true;
    const m = cashFlowModel(g);
    close(
      m.rows.filter((r) => r.node.nodeType === 'SAVINGS').reduce((s, r) => s + r.amount, 0),
      m.budget.plannedSavings,
    );
    close(
      m.rows.filter((r) => r.node.nodeType === 'INVESTMENT').reduce((s, r) => s + r.amount, 0),
      m.budget.plannedInvestment,
    );
    close(m.allocationTotal, m.budget.takeHome + m.shortfall);
  }
});
