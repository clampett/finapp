const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const vm = require('node:vm');
const { webcrypto, randomUUID } = require('node:crypto');
const { buildSync } = require('../../landing/node_modules/esbuild');
function load(file) {
  const context = { module: { exports: {} }, crypto: { ...webcrypto, randomUUID } };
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
const validation = load('budgeting/budget-validation.ts');
const { generateDemoOccurrences } = load('budgeting/budget-occurrences.ts');
const bridge = load('budgeting/budgeting-bridge.ts');
const { reconcileBudgetGraph } = load('budgeting/budget-graph-update.ts');
const rule = (overrides = {}) => ({
  id: 1,
  kind: 'income',
  description: 'Pay',
  amount: 100,
  frequency: 'monthly',
  intervalCount: 1,
  startDate: '2024-01-31',
  nextDueDate: '2024-01-31',
  isActive: true,
  ...overrides,
});
const node = (id, nodeType, amountOrBalance, extra = {}) => ({
  id,
  nodeType,
  name: id,
  amountOrBalance,
  interestRateApr: 0,
  ...extra,
});
test('budget drafts rejected nonfinite money, invalid dates and unsupported recurrence', () => {
  const good = {
    kind: 'expense',
    description: 'Groceries',
    amount: 10,
    transactionDate: '2024-02-29',
  };
  assert.equal(validation.transactionError(good), '');
  for (const amount of [NaN, Infinity, -1, 0, 1e10])
    assert(validation.transactionError({ ...good, amount }));
  for (const date of ['2023-02-29', '2024-02-31', 'garbage', ''])
    assert(!validation.validBudgetDate(date));
  assert.equal(validation.recurringError(rule()), '');
  for (const changes of [
    { intervalCount: 0 },
    { intervalCount: 1.5 },
    { frequency: 'never' },
    { endDate: '2023-01-01' },
    { nextDueDate: '2023-01-01' },
  ])
    assert(validation.recurringError(rule(changes)));
});
test('demo generation retained month-end dates and was repeatable without duplicates', () => {
  const first = generateDemoOccurrences([rule()], [], '2024-03-31');
  assert.equal(
    JSON.stringify(first.added.map((t) => t.transactionDate)),
    JSON.stringify(['2024-01-31', '2024-02-29', '2024-03-31']),
  );
  const second = generateDemoOccurrences(first.recurring, first.transactions, '2024-03-31');
  assert.equal(second.added.length, 0);
  assert.equal(second.recurring[0].nextDueDate, '2024-04-30');
  const retry = generateDemoOccurrences([rule()], first.transactions, '2024-03-31');
  assert.equal(retry.added.length, 0);
});
test('generation honored end dates, inactive rules, daily intervals and bounded catch-up', () => {
  const ended = generateDemoOccurrences([rule({ endDate: '2024-02-29' })], [], '2024-05-31');
  assert.equal(ended.added.length, 2);
  assert.equal(ended.recurring[0].isActive, false);
  assert.equal(
    generateDemoOccurrences([rule({ isActive: false })], [], '2024-05-31').added.length,
    0,
  );
  assert.equal(
    generateDemoOccurrences([rule({ frequency: 'daily', intervalCount: 2 })], [], '2024-02-04')
      .added.length,
    3,
  );
  assert.throws(
    () => generateDemoOccurrences([rule({ frequency: 'daily' })], [], '2026-01-01'),
    /500/,
  );
});
test('weekly salaries stayed stable through repeated recurring synchronization', () => {
  const graph = { nodes: [node('salary', 'INCOME', 1000, { frequency: 'weekly' })], edges: [] };
  assert.equal(bridge.getScenarioSalary(graph).totalMonthly, 4333.33);
  const first = bridge.syncGraphNodesToRecurring(graph, [], '2026-01-01');
  assert.equal(first.updatedRecurring[0].amount, 4333.33);
  assert.equal(first.updatedRecurring[0].frequency, 'monthly');
  const second = bridge.syncGraphNodesToRecurring(graph, first.updatedRecurring, '2026-01-01');
  assert.equal(second.hasChanges, false);
});
test('what-if nodes did not create real schedules or receive real cash ledger changes', () => {
  const graph = {
    nodes: [
      node('alternative', 'CHECKING', 5000, { name: 'Checking', scenarioKind: 'what-if' }),
      node('real', 'CHECKING', 1000, { name: 'Checking' }),
      node('salary', 'INCOME', 2000, { scenarioKind: 'what-if' }),
    ],
    edges: [],
  };
  const synced = bridge.syncGraphNodesToRecurring(graph, [], '2026-01-01');
  assert.equal(synced.newRules.length, 0);
  const paused = bridge.syncGraphNodesToRecurring(
    graph,
    [rule({ notes: '[node-id:salary]' })],
    '2026-01-01',
  );
  assert.equal(paused.updatedRecurring[0].isActive, false);
  const changed = bridge.syncScenarioTransactionToGraph(graph, {
    kind: 'expense',
    amount: 25,
    description: 'Groceries',
    accountName: 'Checking',
  }).updatedGraph;
  assert.equal(changed.nodes.find((n) => n.id === 'alternative').amountOrBalance, 5000);
  assert.equal(changed.nodes.find((n) => n.id === 'real').amountOrBalance, 975);
});
test('pending ledger updates preserved unrelated graph edits and applied cash deltas once', () => {
  const base = {
    nodes: [node('cash', 'CHECKING', 1000), node('other', 'SAVINGS', 500)],
    edges: [],
  };
  const next = {
    ...base,
    nodes: base.nodes.map((n) => (n.id === 'cash' ? { ...n, amountOrBalance: 900 } : n)),
  };
  const current = {
    ...base,
    nodes: base.nodes.map((n) => ({
      ...n,
      name: n.name + ' renamed',
      amountOrBalance: n.amountOrBalance + 50,
    })),
  };
  const result = reconcileBudgetGraph(base, next, current, true);
  assert.equal(result.nodes.find((n) => n.id === 'cash').amountOrBalance, 950);
  assert.equal(result.nodes.find((n) => n.id === 'cash').name, 'cash renamed');
  assert.equal(result.nodes.find((n) => n.id === 'other').amountOrBalance, 550);
  assert.throws(() => reconcileBudgetGraph(base, next, { nodes: [], edges: [] }, true), /removed/);
});
const planning = load('budgeting/asset-planning.ts');
test('AI planning supported every owned-asset category without requiring vehicle details', () => {
  for (const type of planning.assetPlanningTypes) {
    const prompt = planning.assetPlanningPrompt('Example owned item', 'Good condition', type.value);
    assert(prompt.includes(type.value));
    assert(prompt.includes('Good condition'));
    if (type.value !== 'Vehicles') assert(!/mileage/i.test(type.hint));
  }
  assert.equal(planning.assetPlanningTypes.length, 6);
  assert.equal(
    planning.assetPlanningPrompt(' Desk ', ' Solid wood ', 'Other'),
    'Asset category: Other. Desk. Solid wood',
  );
});
