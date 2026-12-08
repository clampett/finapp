const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const vm = require('node:vm');
const { createRequire } = require('node:module');
const { buildSync } = require('../../landing/node_modules/esbuild');

const dashboardRoot = path.resolve(__dirname, '../../dashboard/src');
const requireDashboard = createRequire(path.join(dashboardRoot, '../package.json'));
const { renderToStaticMarkup } = requireDashboard('react-dom/server');

function loadModule(entryFile, extraGlobals = {}) {
  const context = {
    module: { exports: {} },
    require: requireDashboard,
    ...extraGlobals,
  };
  const compiled = buildSync({
    entryPoints: [path.join(dashboardRoot, entryFile)],
    jsx: 'automatic',
    bundle: true,
    write: false,
    format: 'cjs',
    platform: 'node',
    external: ['react', 'react/jsx-runtime'],
    define: { 'import.meta.env.VITE_API_URL': '""' },
  }).outputFiles[0].text;
  vm.runInNewContext(compiled, context);
  return context.module.exports;
}

function createStorage() {
  const store = new Map();
  return {
    getItem: (key) => (store.has(key) ? store.get(key) : null),
    setItem: (key, val) => store.set(key, String(val)),
    removeItem: (key) => store.delete(key),
    clear: () => store.clear(),
  };
}

const mockStorage = createStorage();
const strategy = loadModule('budgeting/budget-strategy.ts', { localStorage: mockStorage });
const { BudgetStrategyCard } = loadModule('budgeting/BudgetStrategyCard.tsx', {
  localStorage: mockStorage,
});

const tx = (kind, amount, notes = '') => ({
  id: 1,
  kind,
  description: 'Entry',
  amount,
  transactionDate: '2026-12-01',
  notes,
});

const recurring = (id, kind, amount, frequency = 'monthly', isActive = true) => ({
  id,
  kind,
  description: 'Recurring',
  amount,
  frequency,
  intervalCount: 1,
  startDate: '2026-01-01',
  nextDueDate: '2026-12-01',
  isActive,
});

const assetNode = (id, amountOrBalance, extra = {}) => ({
  id,
  name: id,
  nodeType: 'ASSET',
  amountOrBalance,
  interestRateApr: 0,
  ...extra,
});

test('default budgeting strategy is 60% transactions and 40% stocks/assets', () => {
  mockStorage.clear();
  assert.equal(strategy.DEFAULT_BUDGET_STRATEGY.strategyId, 'balanced_60_40');
  assert.equal(strategy.DEFAULT_BUDGET_STRATEGY.transactionsPct, 60);
  assert.equal(strategy.DEFAULT_BUDGET_STRATEGY.stocksAssetsPct, 40);

  assert.equal(strategy.loadSavedBudgetStrategy(1, true), null);
  const loaded = strategy.loadBudgetStrategy(1, true);
  assert.deepEqual(loaded, strategy.DEFAULT_BUDGET_STRATEGY);
});

test('strategy selection, custom coupling, clamping, and persistence work across scopes', () => {
  mockStorage.clear();
  const preset80 = strategy.strategyFromPreset('pay_yourself_first_80_20');
  assert.equal(preset80.transactionsPct, 80);
  assert.equal(preset80.stocksAssetsPct, 20);

  const custom = strategy.strategyFromTransactionsPct(67);
  assert.equal(custom.strategyId, 'custom');
  assert.equal(custom.transactionsPct, 67);
  assert.equal(custom.stocksAssetsPct, 33);

  const fromStocks = strategy.strategyFromStocksAssetsPct(50);
  assert.equal(fromStocks.strategyId, 'aggressive_investing_50_50');
  assert.equal(fromStocks.transactionsPct, 50);
  assert.equal(fromStocks.stocksAssetsPct, 50);

  const clamped = strategy.strategyFromTransactionsPct(145);
  assert.equal(clamped.transactionsPct, 100);
  assert.equal(clamped.stocksAssetsPct, 0);

  const negativeClamped = strategy.strategyFromStocksAssetsPct(-10);
  assert.equal(negativeClamped.transactionsPct, 100);
  assert.equal(negativeClamped.stocksAssetsPct, 0);

  strategy.saveBudgetStrategy(7, false, custom);
  assert.deepEqual(strategy.loadSavedBudgetStrategy(7, false), custom);
  assert.deepEqual(strategy.loadBudgetStrategy(7, false), custom);
  assert.equal(strategy.loadSavedBudgetStrategy(7, true), null);
  assert.deepEqual(strategy.loadBudgetStrategy(7, true), strategy.DEFAULT_BUDGET_STRATEGY);
});

test('strategy evaluation computes exact 60/40 match without double-counting generated recurring occurrences', () => {
  const result = strategy.evaluateBudgetStrategy({
    transactions: [
      tx('expense', 100),
      // Generated occurrence for active rule #10 should not be double-counted.
      tx('expense', 500, '[recurring-id:10][due:2026-12-01]'),
      // Income is excluded from the expense bucket.
      tx('income', 4000),
    ],
    recurring: [
      recurring(10, 'expense', 500, 'monthly', true),
      // Inactive rule is ignored (any recorded txns from it are not in activeRuleIds).
      recurring(11, 'expense', 999, 'monthly', false),
    ],
    totalPortfolioValue: 250,
    graphNodes: [
      assetNode('car', 150),
      assetNode('archived-bike', 500, { archived: true }),
      assetNode('disabled-boat', 500, { disabled: true }),
      { id: 'cash', name: 'Checking', nodeType: 'CHECKING', amountOrBalance: 1000, interestRateApr: 0 },
    ],
    config: strategy.DEFAULT_BUDGET_STRATEGY,
  });

  assert.equal(result.hasData, true);
  assert.equal(result.recordedTransactionsDollars, 100);
  assert.equal(result.recurringMonthlyDollars, 500);
  assert.equal(result.transactionsTotalDollars, 600);
  assert.equal(result.stocksDollars, 250);
  assert.equal(result.assetsDollars, 150);
  assert.equal(result.stocksAssetsTotalDollars, 400);
  assert.equal(result.combinedTotalDollars, 1000);
  assert.equal(result.actualTransactionsPct, 60);
  assert.equal(result.actualStocksAssetsPct, 40);
  assert.equal(result.deviationPts, 0);
  assert.equal(result.accuracyPct, 100);
  assert.equal(result.status, 'on_target');
});

test('strategy evaluation measures accuracy deviation and status tiers', () => {
  const closeEval = strategy.evaluateBudgetStrategy({
    transactions: [tx('expense', 750)],
    recurring: [],
    totalPortfolioValue: 250,
    graphNodes: [],
    config: strategy.DEFAULT_BUDGET_STRATEGY,
  });
  assert.equal(closeEval.actualTransactionsPct, 75);
  assert.equal(closeEval.actualStocksAssetsPct, 25);
  assert.equal(closeEval.transactionsDeltaPts, 15);
  assert.equal(closeEval.stocksAssetsDeltaPts, -15);
  assert.equal(closeEval.deviationPts, 15);
  assert.equal(closeEval.accuracyPct, 85);
  assert.equal(closeEval.status, 'close');

  const offEval = strategy.evaluateBudgetStrategy({
    transactions: [tx('expense', 100)],
    recurring: [],
    totalPortfolioValue: 900,
    graphNodes: [],
    config: strategy.DEFAULT_BUDGET_STRATEGY,
  });
  assert.equal(offEval.actualTransactionsPct, 10);
  assert.equal(offEval.accuracyPct, 50);
  assert.equal(offEval.status, 'off_target');
});

test('strategy evaluation handles zero total cleanly without fabricating percentages', () => {
  const empty = strategy.evaluateBudgetStrategy({
    transactions: [tx('income', 2000)],
    recurring: [],
    totalPortfolioValue: 0,
    graphNodes: [],
    config: strategy.DEFAULT_BUDGET_STRATEGY,
  });
  assert.equal(empty.hasData, false);
  assert.equal(empty.accuracyPct, null);
  assert.equal(empty.status, 'empty');
});

test('BudgetStrategyCard renders selection screen when unselected and split view with Change strategy when saved', () => {
  const evaluation = strategy.evaluateBudgetStrategy({
    transactions: [tx('expense', 600)],
    recurring: [],
    totalPortfolioValue: 300,
    graphNodes: [assetNode('car', 100)],
    config: strategy.DEFAULT_BUDGET_STRATEGY,
  });

  // 1. No saved strategy yet: shows dropdown, slider, and Save strategy without split/accuracy view.
  const selectHtml = renderToStaticMarkup(
    BudgetStrategyCard({
      savedConfig: null,
      draftConfig: strategy.DEFAULT_BUDGET_STRATEGY,
      evaluation,
      isSelecting: true,
      onChangeDraft: () => {},
      onSaveStrategy: () => {},
      onStartChangeStrategy: () => {},
      onCancelChangeStrategy: () => {},
      onResetDraftDefault: () => {},
    }),
  );
  for (const text of [
    'Select a budgeting strategy',
    'Balanced 60 / 40 (Default)',
    '80 / 20 Pay Yourself First',
    'type="range"',
    'Save strategy',
  ]) {
    assert.ok(selectHtml.includes(text), `Selection screen should include "${text}"`);
  }
  assert.ok(!selectHtml.includes('Change strategy'));
  assert.ok(!selectHtml.includes('Strategy accuracy'));
  assert.ok(!selectHtml.includes('Cancel'));

  // 2. Saved strategy active: shows split & accuracy view + Change strategy button in top right, no dropdown/slider.
  const savedHtml = renderToStaticMarkup(
    BudgetStrategyCard({
      savedConfig: strategy.DEFAULT_BUDGET_STRATEGY,
      draftConfig: strategy.DEFAULT_BUDGET_STRATEGY,
      evaluation,
      isSelecting: false,
      onChangeDraft: () => {},
      onSaveStrategy: () => {},
      onStartChangeStrategy: () => {},
      onCancelChangeStrategy: () => {},
      onResetDraftDefault: () => {},
    }),
  );
  for (const text of [
    'BUDGETING STRATEGY',
    'Balanced 60 / 40 (Default)',
    'Change strategy',
    '100.0% accurate',
    'On target',
    'Strategy accuracy',
    '$600.00',
    '$400.00',
    '60% Transactions &amp; recurring',
    '40% Stocks &amp; assets',
  ]) {
    assert.ok(savedHtml.includes(text), `Saved view should include "${text}"`);
  }
  assert.ok(!savedHtml.includes('type="range"'));
  assert.ok(!savedHtml.includes('<select'));
  assert.ok(!savedHtml.includes('Save strategy'));

  // 3. Re-entering selection mode while a strategy is already saved includes Cancel button.
  const reselectHtml = renderToStaticMarkup(
    BudgetStrategyCard({
      savedConfig: strategy.DEFAULT_BUDGET_STRATEGY,
      draftConfig: strategy.DEFAULT_BUDGET_STRATEGY,
      evaluation,
      isSelecting: true,
      onChangeDraft: () => {},
      onSaveStrategy: () => {},
      onStartChangeStrategy: () => {},
      onCancelChangeStrategy: () => {},
      onResetDraftDefault: () => {},
    }),
  );
  assert.ok(reselectHtml.includes('Cancel'));
  assert.ok(reselectHtml.includes('Save strategy'));
});
