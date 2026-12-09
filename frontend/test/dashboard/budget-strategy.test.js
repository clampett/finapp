const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const vm = require('node:vm');
const { createRequire } = require('node:module');
const { buildSync } = require('../../landing/node_modules/esbuild');

const dashboardRoot = path.resolve(__dirname, '../../dashboard/src');
const requireDashboard = createRequire(path.join(dashboardRoot, '../package.json'));
const { renderToStaticMarkup } = requireDashboard('react-dom/server');
const React = requireDashboard('react');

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
const { BudgetStrategyCard, BudgetStrategyPanel } = loadModule('budgeting/BudgetStrategyCard.tsx', {
  localStorage: mockStorage,
});

function plan(spending, investment, savings = 0, extra = []) {
  return {
    nodes: [
      { id: 'pay', name: 'Pay', nodeType: 'INCOME', amountOrBalance: 10000, interestRateApr: 0 },
      {
        id: 'bills',
        name: 'Bills',
        nodeType: 'EXPENSE',
        amountOrBalance: spending,
        interestRateApr: 0,
      },
      {
        id: 'invest',
        name: 'Investments',
        nodeType: 'INVESTMENT',
        amountOrBalance: 100000,
        interestRateApr: 0,
      },
      {
        id: 'save',
        name: 'Savings',
        nodeType: 'SAVINGS',
        amountOrBalance: 20000,
        interestRateApr: 0,
      },
      ...extra,
    ],
    edges: [
      {
        id: 'i',
        sourceNodeId: 'pay',
        targetNodeId: 'invest',
        monthlyFixedFlow: investment,
        percentageFlow: null,
      },
      {
        id: 's',
        sourceNodeId: 'pay',
        targetNodeId: 'save',
        monthlyFixedFlow: savings,
        percentageFlow: null,
      },
    ],
    assumptions: { incomeBasis: 'net', taxRate: 0 },
  };
}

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

  // Preserves custom strategyId across save/load even when percentages match a preset.
  const custom60 = strategy.strategyFromPreset('custom', strategy.DEFAULT_BUDGET_STRATEGY);
  assert.equal(custom60.strategyId, 'custom');
  assert.equal(strategy.saveBudgetStrategy(8, false, custom60), true);
  assert.deepEqual(strategy.loadSavedBudgetStrategy(8, false), custom60);

  // Unauthenticated non-demo scope (userId 0) never aliases to user 1.
  strategy.saveBudgetStrategy(1, false, custom);
  assert.equal(strategy.saveBudgetStrategy(0, false, preset80), false);
  assert.equal(strategy.loadSavedBudgetStrategy(0, false), null);
  assert.deepEqual(strategy.loadSavedBudgetStrategy(1, false), custom);
});

test('strategy compared monthly commitments with funded transfers, excluding balances and what-if alternatives', () => {
  const graph = plan(500, 250, 150, [
    {
      id: 'loan',
      name: 'Loan',
      nodeType: 'DEBT',
      amountOrBalance: 1000,
      minPayment: 100,
      interestRateApr: 5,
    },
    {
      id: 'alt',
      name: 'Alternative',
      nodeType: 'EXPENSE',
      amountOrBalance: 999999,
      scenarioKind: 'what-if',
      interestRateApr: 0,
    },
    {
      id: 'old',
      name: 'Old bill',
      nodeType: 'EXPENSE',
      amountOrBalance: 99999,
      archived: true,
      interestRateApr: 0,
    },
    {
      id: 'off',
      name: 'Disabled',
      nodeType: 'EXPENSE',
      amountOrBalance: 99999,
      disabled: true,
      interestRateApr: 0,
    },
  ]);
  const result = strategy.evaluateBudgetStrategy({
    graph,
    config: strategy.DEFAULT_BUDGET_STRATEGY,
  });
  assert.equal(result.spendingMonthlyDollars, 500);
  assert.equal(result.debtMonthlyDollars, 100);
  assert.equal(result.commitmentsMonthlyDollars, 600);
  assert.equal(result.investmentMonthlyDollars, 250);
  assert.equal(result.savingsMonthlyDollars, 150);
  assert.equal(result.savingMonthlyDollars, 400);
  assert.equal(result.allocatedMonthlyDollars, 1000);
  assert.equal(result.actualTransactionsPct, 60);
  assert.equal(result.actualStocksAssetsPct, 40);
  assert.equal(result.accuracyPct, 100);
  assert.equal(result.status, 'on_target');
  const original = JSON.stringify(graph);
  strategy.evaluateBudgetStrategy({ graph, config: strategy.DEFAULT_BUDGET_STRATEGY });
  assert.equal(JSON.stringify(graph), original);
});

test('monthly strategy measured deviation without presenting it as forecast accuracy', () => {
  const close = strategy.evaluateBudgetStrategy({
    graph: plan(750, 250),
    config: strategy.DEFAULT_BUDGET_STRATEGY,
  });
  assert.equal(close.actualTransactionsPct, 75);
  assert.equal(close.transactionsDeltaPts, 15);
  assert.equal(close.stocksAssetsDeltaPts, -15);
  assert.equal(close.accuracyPct, 85);
  assert.equal(close.status, 'close');
  const off = strategy.evaluateBudgetStrategy({
    graph: plan(100, 900),
    config: strategy.DEFAULT_BUDGET_STRATEGY,
  });
  assert.equal(off.actualTransactionsPct, 10);
  assert.equal(off.accuracyPct, 50);
  assert.equal(off.status, 'off_target');
});

test('strategy funded transfers at canonical affordability limits and normalized recurring expenses', () => {
  const graph = plan(1000, 2000, 2000);
  graph.nodes[0].amountOrBalance = 1500;
  const capped = strategy.evaluateBudgetStrategy({
    graph,
    config: strategy.DEFAULT_BUDGET_STRATEGY,
  });
  assert.equal(capped.investmentMonthlyDollars, 250);
  assert.equal(capped.savingsMonthlyDollars, 250);
  assert.equal(capped.allocatedMonthlyDollars, 1500);
  graph.nodes[1].amountOrBalance = 12000;
  graph.nodes[1].frequency = 'yearly';
  assert.equal(
    strategy.evaluateBudgetStrategy({ graph, config: strategy.DEFAULT_BUDGET_STRATEGY })
      .spendingMonthlyDollars,
    1000,
  );
  graph.nodes[0].amountOrBalance = 0;
  const deficit = strategy.evaluateBudgetStrategy({
    graph,
    config: strategy.DEFAULT_BUDGET_STRATEGY,
  });
  assert.equal(deficit.savingMonthlyDollars, 0);
  assert.equal(deficit.actualTransactionsPct, 100);
});

test('balances alone did not create fictitious monthly allocations', () => {
  const empty = strategy.evaluateBudgetStrategy({
    graph: plan(0, 0),
    config: strategy.DEFAULT_BUDGET_STRATEGY,
  });
  assert.equal(empty.hasData, false);
  assert.equal(empty.accuracyPct, null);
  assert.equal(empty.status, 'empty');
});

test('BudgetStrategyCard renders selection screen when unselected and split view with Change strategy when saved', () => {
  const evaluation = strategy.evaluateBudgetStrategy({
    graph: plan(600, 300, 100),
    config: strategy.DEFAULT_BUDGET_STRATEGY,
  });

  // 1. No saved strategy yet: shows dropdown, slider, and Save strategy without split/accuracy view.
  const selectHtml = renderToStaticMarkup(
    React.createElement(BudgetStrategyCard, {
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
  assert.ok(!selectHtml.includes('Target match'));
  assert.ok(!selectHtml.includes('Cancel'));

  // 2. Saved strategy active: shows split & accuracy view + Change strategy button in top right, no dropdown/slider.
  const savedHtml = renderToStaticMarkup(
    React.createElement(BudgetStrategyCard, {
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
    '100.0% match',
    'On target',
    'Target match',
    '$600.00',
    '$400.00',
    '60% Spending &amp; debt',
    '40% Saving &amp; investing',
  ]) {
    assert.ok(savedHtml.includes(text), `Saved view should include "${text}"`);
  }
  assert.ok(!savedHtml.includes('type="range"'));
  assert.ok(!savedHtml.includes('<select'));
  assert.ok(!savedHtml.includes('Save strategy'));

  // 3. Re-entering selection mode while a strategy is already saved includes Cancel button.
  const reselectHtml = renderToStaticMarkup(
    React.createElement(BudgetStrategyCard, {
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

  // 4. Error banner renders in selector mode when saveError is present.
  const errorHtml = renderToStaticMarkup(
    React.createElement(BudgetStrategyCard, {
      savedConfig: null,
      draftConfig: strategy.DEFAULT_BUDGET_STRATEGY,
      evaluation,
      isSelecting: true,
      saveError: 'Could not save your budgeting strategy to browser storage.',
      onChangeDraft: () => {},
      onSaveStrategy: () => {},
      onStartChangeStrategy: () => {},
      onCancelChangeStrategy: () => {},
      onResetDraftDefault: () => {},
    }),
  );
  assert.ok(errorHtml.includes('role="alert"'));
  assert.ok(errorHtml.includes('Could not save your budgeting strategy to browser storage.'));

  // 5. 100%/0% bars omit zero-width fill spans so there is no trailing gap.
  const allTxConfig = strategy.strategyFromTransactionsPct(100);
  const allTxEval = strategy.evaluateBudgetStrategy({
    graph: plan(500, 0),
    config: allTxConfig,
  });
  const allTxHtml = renderToStaticMarkup(
    React.createElement(BudgetStrategyCard, {
      savedConfig: allTxConfig,
      draftConfig: allTxConfig,
      evaluation: allTxEval,
      isSelecting: false,
      onChangeDraft: () => {},
      onSaveStrategy: () => {},
      onStartChangeStrategy: () => {},
      onCancelChangeStrategy: () => {},
      onResetDraftDefault: () => {},
    }),
  );
  assert.ok(allTxHtml.includes('bd-strategy-fill-tx'));
  assert.ok(!allTxHtml.includes('bd-strategy-fill-assets'));

  // 6. BudgetStrategyPanel renders persisted saved view when scoped storage already contains a strategy.
  mockStorage.clear();
  strategy.saveBudgetStrategy(42, false, strategy.strategyFromPreset('wealth_builder_70_30'));
  const panelHtml = renderToStaticMarkup(
    React.createElement(BudgetStrategyPanel, {
      userId: 42,
      isDemo: false,
      graph: plan(700, 300),
    }),
  );
  assert.ok(panelHtml.includes('70 / 30 Wealth Builder'));
  assert.ok(panelHtml.includes('100.0% match'));
  assert.ok(panelHtml.includes('Change strategy'));
});
