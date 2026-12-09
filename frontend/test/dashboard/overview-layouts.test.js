const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { buildSync, transformSync } = require('../../landing/node_modules/esbuild');

const dashboardSrc = path.resolve(__dirname, '../../dashboard/src');

function loadTranspiled(relativePath, modules = {}, globals = {}) {
  const context = {
    module: { exports: {} },
    require: (name) => modules[name] || (name.endsWith('/CurrencyContext') ? { useCurrency: () => ({ dollars: (n) => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(n), money: (n) => '$' + Math.round(n).toLocaleString('en-US'), currency: 'USD' }), CurrencyCode: () => 'USD' } : {}),
    ...globals,
  };
  vm.runInNewContext(
    transformSync(fs.readFileSync(path.join(dashboardSrc, relativePath), 'utf8'), {
      loader: relativePath.endsWith('tsx') ? 'tsx' : 'ts',
      format: 'cjs',
      jsx: 'automatic',
      define: { 'import.meta.env.VITE_API_URL': '""' },
    }).code,
    context,
  );
  return context.module.exports;
}

function loadModule(relativePath, globals = {}) {
  const context = { module: { exports: {} }, ...globals };
  vm.runInNewContext(
    buildSync({
      entryPoints: [path.join(dashboardSrc, relativePath)],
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

function readSource(relativePath) {
  return fs.readFileSync(path.join(dashboardSrc, relativePath), 'utf8');
}

test('overview layout options define default, budgeting, and investing displays with validation', () => {
  const store = new Map();
  const mod = loadModule('common/overview-layout.ts', {
    localStorage: {
      getItem: (k) => store.get(k) ?? null,
      setItem: (k, v) => store.set(k, v),
    },
  });

  assert.deepEqual(
    Array.from(mod.OVERVIEW_LAYOUT_OPTIONS, (o) => o.id),
    ['default', 'budgeting', 'investing'],
  );
  assert.equal(mod.parseOverviewLayout('budgeting'), 'budgeting');
  assert.equal(mod.parseOverviewLayout(' INVESTING '), 'investing');
  assert.equal(mod.parseOverviewLayout('invalid-choice'), 'default');
  assert.equal(mod.parseOverviewLayout(null), 'default');

  assert.equal(mod.readSavedOverviewLayout('user:9'), 'default');
  assert.equal(mod.saveOverviewLayoutLocally('user:9', 'budgeting'), true);
  assert.equal(mod.readSavedOverviewLayout('user:9'), 'budgeting');
  assert.equal(mod.readSavedOverviewLayout('demo:1'), 'default');
});

test('overview layout helpers handle unavailable browser storage gracefully', () => {
  const mod = loadModule('common/overview-layout.ts', {
    localStorage: {
      getItem() {
        throw new Error('denied');
      },
      setItem() {
        throw new Error('denied');
      },
    },
  });

  assert.equal(mod.readSavedOverviewLayout('user:1'), 'default');
  assert.equal(mod.saveOverviewLayoutLocally('user:1', 'investing'), false);
});

test('summarizeHoldings and annualizedDividendTotal reconcile weights, returns, and payouts', () => {
  const { summarizeHoldings, annualizedDividendTotal } = loadModule('common/overview-insights.ts');

  const summary = summarizeHoldings([
    { symbol: 'vti', shares: 10, lastPrice: 200, purchasePrice: 150, companyName: 'Vanguard Total' },
    { symbol: 'VTI', shares: 5, lastPrice: 200, purchasePrice: 180 },
    { symbol: 'AAPL', shares: 10, lastPrice: 100, purchasePrice: 120, companyName: 'Apple Inc.' },
    { symbol: 'BAD', shares: 0, lastPrice: 50 },
  ]);

  assert.equal(summary.totalValue, 4000);
  assert.equal(summary.positions.length, 2);
  assert.equal(summary.positions[0].symbol, 'VTI');
  assert.equal(summary.positions[0].shares, 15);
  assert.equal(summary.positions[0].marketValue, 3000);
  assert.equal(summary.positions[0].weightPct, 75);
  assert.equal(summary.positions[0].gainLoss, 600);
  assert.equal(summary.positions[0].gainLossPct, 25);
  assert.equal(summary.topConcentrationPct, 75);

  assert.equal(summary.positions[1].symbol, 'AAPL');
  assert.equal(summary.positions[1].weightPct, 25);
  assert.equal(summary.positions[1].gainLoss, -200);

  const dividends = annualizedDividendTotal([
    { kind: 'income', amount: 25, frequency: 'monthly', interval_count: 1 },
    { kind: 'income', amount: 100, frequency: 'quarterly', interval_count: 1 },
    { kind: 'income', amount: 200, frequency: 'annual', interval_count: 2 },
  ]);
  assert.equal(dividends, 800);
});

test('all three overview displays include Financial breakdown and Financial goals', () => {
  const dashboard = readSource('views/DashboardTab.tsx');
  const budgeting = readSource('views/OverviewBudgetDisplay.tsx');
  const investing = readSource('views/OverviewInvestingDisplay.tsx');

  assert.match(dashboard, /layout === 'budgeting'/);
  assert.match(dashboard, /layout === 'investing'/);
  assert.match(dashboard, /<OverviewComposition/);
  assert.match(dashboard, /<FinancialGoals/);

  assert.match(budgeting, /<OverviewComposition/);
  assert.match(budgeting, /<FinancialGoals/);
  assert.match(budgeting, /BudgetMovementChart/);
  assert.match(budgeting, /BudgetCompass/);

  assert.match(investing, /<OverviewComposition/);
  assert.match(investing, /<FinancialGoals/);
  assert.match(investing, /MarketPriceChart/);
  assert.match(investing, /BalanceBridge/);
  assert.match(investing, /aria-label="Search stock ticker"/);
  assert.match(investing, /mostRecentBoughtFromTransactions/);
  assert.doesNotMatch(investing, /Defaults to your most recently bought stock/);
  assert.doesNotMatch(investing, /ov-ticker-pill/);
});

test('mostRecentBoughtFromTransactions and local recent buy tracking pick latest purchase and clear on removal', async () => {
  const store = new Map();
  const portfolio = loadModule('investing/portfolio.ts', {
    window: { dispatchEvent: () => {} },
    CustomEvent: class {},
    localStorage: {
      getItem: (k) => store.get(k) ?? null,
      setItem: (k, v) => store.set(k, v),
      removeItem: (k) => store.delete(k),
    },
  });

  assert.equal(
    portfolio.mostRecentBoughtFromTransactions([
      { id: 1, ticker: 'AAPL', type: 'buy', transactionDate: '2026-10-01', createdAt: '2026-10-01T10:00:00Z' },
      { id: 2, ticker: 'TSLA', type: 'sell', transactionDate: '2026-12-05', createdAt: '2026-12-05T10:00:00Z' },
      { id: 3, ticker: 'MSFT', type: 'buy', transactionDate: '2026-11-15', createdAt: '2026-11-15T14:00:00Z' },
      { id: 4, ticker: 'nvda', type: 'buy', transactionDate: '2026-11-15', createdAt: '2026-11-15T14:00:00.123Z' },
    ]),
    'NVDA',
  );
  assert.equal(
    portfolio.mostRecentBoughtFromTransactions(
      [
        { id: 1, ticker: 'AAPL', type: 'buy', transactionDate: '2026-10-01', createdAt: '2026-10-01T10:00:00Z' },
        { id: 2, ticker: 'NVDA', type: 'buy', transactionDate: '2026-11-15', createdAt: '2026-11-15T14:00:00Z' },
      ],
      new Set(['AAPL']),
    ),
    'AAPL',
  );
  assert.equal(portfolio.mostRecentBoughtFromTransactions([{ id: 1, ticker: 'AAPL', type: 'sell' }]), null);

  portfolio.recordLastBoughtTicker('demo:1', 'msft');
  assert.equal(portfolio.getLastBoughtTicker('demo:1'), 'MSFT');
  assert.equal(portfolio.getLastBoughtTicker('demo:2'), null);

  // Removing or zeroing the last-bought stock clears it unless another active lot exists.
  const key = 'finapp-holdings-v1:demo:1';
  await portfolio.addStockUnified({ storageKey: key, userId: 1, demo: true, symbol: 'AAPL', price: 200, shares: 2 });
  await portfolio.addStockUnified({ storageKey: key, userId: 1, demo: true, symbol: 'NVDA', price: 140, shares: 3 });
  assert.equal(portfolio.getLastBoughtTicker(key), 'NVDA');

  await portfolio.updateSharesUnified({
    storageKey: key,
    userId: 1,
    demo: true,
    symbol: 'NVDA',
    currentShares: 3,
    newShares: 0,
    price: 140,
    stockId: 2,
  });
  assert.equal(portfolio.getLastBoughtTicker(key), null);

  await portfolio.updateSharesUnified({
    storageKey: key,
    userId: 1,
    demo: true,
    symbol: 'AAPL',
    currentShares: 2,
    newShares: 5,
    price: 200,
    stockId: 1,
  });
  assert.equal(portfolio.getLastBoughtTicker(key), 'AAPL');

  await portfolio.removeStockUnified({ storageKey: key, userId: 1, demo: true, symbol: 'AAPL', stockId: 1 });
  assert.equal(portfolio.getLastBoughtTicker(key), null);
});

test('SettingsTab Appearance section exposes Overview Display selector once for all layouts', () => {
  const settings = readSource('views/SettingsTab.tsx');
  assert.equal((settings.match(/>Overview Display<\/h3>/g) ?? []).length, 1);
  assert.equal((settings.match(/aria-label="Overview display layout"/g) ?? []).length, 1);
  assert.match(settings, /OVERVIEW_LAYOUT_OPTIONS/);
  assert.match(settings, /handleOverviewLayoutChange/);
  assert.match(settings, /const layoutEditable = demo \|\| profileStatus === 'ready'/);
  assert.ok(
    settings.indexOf('Overview Display') > settings.indexOf("section === 'Appearance'"),
    'Overview Display should be rendered inside the Appearance section only',
  );
});

test('all three overview displays handle search reveal for goals after mount', () => {
  for (const file of [
    'views/DashboardTab.tsx',
    'views/OverviewBudgetDisplay.tsx',
    'views/OverviewInvestingDisplay.tsx',
  ]) {
    const src = readSource(file);
    assert.match(src, /useSearchTarget\('overview'\)/, `${file} should observe overview search target`);
    assert.match(src, /revealSearchElement\(/, `${file} should reveal .ov-goals on mount/target`);
  }
});

test('useOverviewBudgetSnapshot avoids graph-driven refetches, resets on scope change, and splits error flags', async () => {
  const states = [];
  let effectCb = null;
  let effectDeps = null;
  let stateIndex = 0;

  const reactMock = {
    useState(initial) {
      const idx = stateIndex++;
      if (!(idx in states)) {
        states[idx] = typeof initial === 'function' ? initial() : initial;
      }
      return [
        states[idx],
        (next) => {
          states[idx] = typeof next === 'function' ? next(states[idx]) : next;
        },
      ];
    },
    useEffect(cb, deps) {
      const changed =
        !effectDeps ||
        deps.length !== effectDeps.length ||
        deps.some((d, i) => !Object.is(d, effectDeps[i]));
      if (changed) {
        effectCb = cb;
        effectDeps = deps;
      } else {
        effectCb = null;
      }
    },
  };

  const fetched = [];
  let txShouldFail = false;
  const { useOverviewBudgetSnapshot } = loadTranspiled(
    'common/useOverviewBudgetSnapshot.ts',
    {
      react: reactMock,
      './finance': { API_BASE: '' },
      './session': { sessionHeaders: () => ({}) },
      '../budgeting/budget-crypto': {},
      '../budgeting/demo-budget': {},
      '../budgeting/budgeting-bridge': {},
    },
    {
      AbortController,
      AbortSignal,
      fetch: async (url) => {
        fetched.push(url);
        if (url.endsWith('/transactions') && txShouldFail) {
          return { ok: false, json: async () => ({}) };
        }
        if (url.endsWith('/recurring-transactions')) {
          return {
            ok: true,
            json: async () => ({ data: [{ id: 1, description: 'Rent', amount: 1200 }] }),
          };
        }
        return {
          ok: true,
          json: async () => ({ data: [{ id: 10, kind: 'income', amount: 500 }] }),
        };
      },
    },
  );

  function render(userId, demo, graph) {
    stateIndex = 0;
    const result = useOverviewBudgetSnapshot(userId, demo, graph, true);
    const pendingEffect = effectCb;
    effectCb = null;
    return { result, pendingEffect };
  }

  // Initial authenticated load
  const g1 = { nodes: [], edges: [] };
  let r = render(5, false, g1);
  assert.equal(r.result.loaded, false);
  assert.ok(r.pendingEffect);
  const cleanup1 = r.pendingEffect();
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.deepEqual(fetched, ['/transactions', '/recurring-transactions']);

  // New graph object reference in authenticated mode should NOT re-trigger fetches
  const g2 = { nodes: [{ id: 'a' }], edges: [] };
  r = render(5, false, g2);
  assert.equal(r.pendingEffect, null);
  assert.equal(r.result.loaded, true);
  assert.equal(r.result.transactions.length, 1);

  // Switching userId immediately returns unloaded snapshot synchronously
  cleanup1?.();
  txShouldFail = true;
  r = render(9, false, g2);
  assert.equal(r.result.loaded, false);
  assert.equal(r.result.transactions.length, 0);
  assert.ok(r.pendingEffect);
  r.pendingEffect();
  await new Promise((resolve) => setTimeout(resolve, 10));

  r = render(9, false, g2);
  assert.equal(r.result.loaded, true);
  assert.equal(r.result.transactionsError, true);
  assert.equal(r.result.recurringError, false);
  assert.equal(r.result.error, true);
  assert.equal(r.result.recurring.length, 1);
});

test('OverviewBudgetDisplay surfaces ledger failures honestly without hiding recurring schedules', () => {
  const jsx = (type, props, key) => ({ type, props: props || {}, key });
  const jsxRuntime = { jsx, jsxs: jsx, Fragment: 'fragment' };
  const textContent = (node) => {
    if (node === null || node === undefined || typeof node === 'boolean') return '';
    if (typeof node === 'string' || typeof node === 'number') return String(node);
    if (Array.isArray(node)) return node.map(textContent).join('');
    if (typeof node === 'object') return textContent(node.props?.children);
    return '';
  };

  const finance = loadTranspiled('common/finance.ts');
  const { OverviewBudgetDisplay } = loadTranspiled('views/OverviewBudgetDisplay.tsx', {
    react: {
      lazy: (loader) => () => loader,
      Suspense: 'suspense',
      useMemo: (fn) => fn(),
      useEffect: () => {},
    },
    'react/jsx-runtime': jsxRuntime,
    '../common/finance': finance,
    '../common/csv-export': { downloadCsv: () => {} },
    '../common/overview-insights': { overviewCsv: () => [] },
    '../common/OverviewGraphics': { BudgetCompass: 'BudgetCompass' },
    '../common/useOverviewBudgetSnapshot': {
      useOverviewBudgetSnapshot: () => ({
        transactions: [],
        recurring: [
          {
            id: 7,
            description: 'Paycheck',
            kind: 'income',
            amount: 2500,
            frequency: 'biweekly',
            interval_count: 1,
            next_run_date: '2026-12-15',
            active: true,
          },
        ],
        loaded: true,
        error: true,
        transactionsError: true,
        recurringError: false,
      }),
    },
    '../search/SearchNavigation': {
      useSearchTarget: () => null,
      revealSearchElement: () => {},
    },
    '../budgeting/BudgetActivityCharts': { BudgetMovementChart: 'BudgetMovementChart' },
    '../budgeting/budget-activity': {
      budgetActivity: () => ({
        income: 0,
        expense: 0,
        net: 0,
        count: 0,
        spending: [],
        buckets: [],
        undated: 0,
        invalid: 0,
      }),
      nextBudgetItems: (rec) =>
        rec.map((r) => ({
          id: r.id,
          description: r.description,
          kind: r.kind,
          amount: r.amount,
          frequency: r.frequency,
          nextDueDate: r.next_run_date,
          overdue: false,
          dueToday: false,
        })),
    },
    '../budgeting/budget-validation': { localBudgetDate: () => '2026-12-08' },
    '../budgeting/budget-strategy': {
      budgetStrategyLabel: () => 'Balanced 60 / 40',
      evaluateBudgetStrategy: () => ({
        hasData: false,
        statusLabel: 'No data',
        actualTransactionsPct: 0,
        targetTransactionsPct: 60,
      }),
      loadBudgetStrategy: () => ({ strategyId: 'balanced_60_40', transactionsPct: 60, stocksAssetsPct: 40 }),
    },
    '../investing/FinancialGoals': { FinancialGoals: 'FinancialGoals' },
  });

  const tree = OverviewBudgetDisplay({
    model: {
      graph: { nodes: [], edges: [] },
      t: {
        takeHome: 5000,
        expenses: 2000,
        payments: 300,
        plannedSavings: 400,
        plannedInvestment: 500,
        unassigned: 1800,
        surplus: 2700,
        netWorth: 20000,
      },
      commitments: 2300,
      coverage: 0.46,
      reserves: 10000,
      reserveMonths: 4.3,
    },
    userId: 1,
    demo: false,
    portfolioValue: 0,
    goalsStorageKey: 'user:1:goals',
    holdings: [],
    paused: false,
    onTogglePause: () => {},
  });

  const rendered = textContent(tree);
  assert.match(rendered, /Recorded net activityUnavailable/);
  assert.match(rendered, /Could not load ledger records right now/);
  assert.match(rendered, /Could not load recorded budget activity right now/);
  assert.match(rendered, /Paycheck/);
  assert.doesNotMatch(rendered, /Could not load recurring schedules right now/);
});

test('OverviewInvestingDisplay ignores stale or zero-share recent buys and falls back to benchmark SPY when empty', () => {
  const jsx = (type, props, key) => ({ type, props: props || {}, key });
  const jsxRuntime = { jsx, jsxs: jsx, Fragment: 'fragment' };
  const findChartProps = (node) => {
    if (!node || typeof node !== 'object') return null;
    if (Array.isArray(node)) {
      for (const item of node) {
        const hit = findChartProps(item);
        if (hit) return hit;
      }
      return null;
    }
    if (node.type === 'MarketPriceChart') return node.props;
    return findChartProps(node.props?.children);
  };
  const textContent = (node) => {
    if (node === null || node === undefined || typeof node === 'boolean') return '';
    if (typeof node === 'string' || typeof node === 'number') return String(node);
    if (Array.isArray(node)) return node.map(textContent).join('');
    if (typeof node === 'object') return textContent(node.props?.children);
    return '';
  };

  const store = new Map([['finapp-last-bought:finapp-holdings-v1:demo:1', 'TSLA']]);
  const finance = loadTranspiled('common/finance.ts');
  const overviewInsights = loadModule('common/overview-insights.ts');
  const portfolio = loadModule('investing/portfolio.ts', {
    window: { dispatchEvent: () => {} },
    CustomEvent: class {},
    localStorage: {
      getItem: (k) => store.get(k) ?? null,
      setItem: (k, v) => store.set(k, v),
      removeItem: (k) => store.delete(k),
    },
  });

  const { OverviewInvestingDisplay } = loadTranspiled(
    'views/OverviewInvestingDisplay.tsx',
    {
      react: {
        lazy: (loader) => () => loader,
        Suspense: 'suspense',
        useId: () => 'stock-search-list',
        useRef: (initial) => ({ current: initial }),
        useState: (initial) => [typeof initial === 'function' ? initial() : initial, () => {}],
        useMemo: (fn) => fn(),
        useEffect: () => {},
      },
      'react/jsx-runtime': jsxRuntime,
      '../common/finance': finance,
      '../common/csv-export': { downloadCsv: () => {} },
      '../common/session': { sessionHeaders: () => ({}) },
      '../search/SearchNavigation': {
        useSearchTarget: () => null,
        revealSearchElement: () => {},
      },
      '../common/overview-insights': overviewInsights,
      '../common/OverviewGraphics': { BalanceBridge: 'BalanceBridge' },
      '../investing/MarketPriceChart': { MarketPriceChart: 'MarketPriceChart' },
      '../investing/FinancialGoals': { FinancialGoals: 'FinancialGoals' },
      '../investing/portfolio': portfolio,
    },
    {
      localStorage: {
        getItem: (k) => store.get(k) ?? null,
        setItem: (k, v) => store.set(k, v),
      },
    },
  );

  const baseModel = {
    graph: { nodes: [], edges: [] },
    t: {
      assets: 10000,
      debt: 0,
      netWorth: 10000,
      takeHome: 5000,
      plannedInvestment: 500,
    },
    reserves: 2000,
  };

  // Empty holdings with stale local recent buy must render SPY benchmark.
  const emptyTree = OverviewInvestingDisplay({
    model: baseModel,
    userId: 1,
    demo: true,
    portfolioValue: 0,
    goalsStorageKey: 'demo:1:goals',
    holdings: [],
    dividendFlows: [],
    paused: false,
    onTogglePause: () => {},
  });
  assert.deepEqual(findChartProps(emptyTree)?.symbol, 'SPY');
  assert.deepEqual(findChartProps(emptyTree)?.kind, 'benchmark');
  assert.match(textContent(emptyTree), /S&P 500 benchmark \(SPY\)/);

  // Zero-share TSLA holding must not override active AAPL holding.
  const zeroShareTree = OverviewInvestingDisplay({
    model: baseModel,
    userId: 1,
    demo: true,
    portfolioValue: 2000,
    goalsStorageKey: 'demo:1:goals',
    holdings: [
      { symbol: 'AAPL', shares: 10, lastPrice: 200, companyName: 'Apple Inc.' },
      { symbol: 'TSLA', shares: 0, lastPrice: 250, companyName: 'Tesla, Inc.' },
    ],
    dividendFlows: [],
    paused: false,
    onTogglePause: () => {},
  });
  assert.equal(findChartProps(zeroShareTree)?.symbol, 'AAPL');
  assert.equal(findChartProps(zeroShareTree)?.kind, 'stock');
  assert.match(textContent(zeroShareTree), /AAPL · Apple Inc\./);
});

test('combined holding gains remained unavailable when a lot lacked a cost or quote', () => {
  const { summarizeHoldings } = loadModule('common/overview-insights.ts');
  const known = { symbol: 'VTI', shares: 2, lastPrice: 200, purchasePrice: 100 };
  for (const unknown of [
    { symbol: 'VTI', shares: 3, lastPrice: 200 },
    { symbol: 'VTI', shares: 3, purchasePrice: 100 },
  ]) {
    for (const lots of [
      [known, unknown],
      [unknown, known],
    ]) {
      const result = summarizeHoldings(lots).positions[0];
      assert.equal(result.gainLoss, null);
      assert.equal(result.gainLossPct, null);
      assert.equal(result.shares, 5);
    }
  }
});
