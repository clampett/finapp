const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const { transformSync, buildSync } = require('../../landing/node_modules/esbuild/lib/main');
const code = transformSync(
  fs.readFileSync(path.join(__dirname, '../../dashboard/src/common/finance.ts'), 'utf8'),
  {
    loader: 'ts',
    format: 'cjs',
    define: { 'import.meta.env.VITE_API_URL': '""' },
  },
).code;
const runtime = { module: { exports: {} } };
vm.runInNewContext(code, runtime);
const finance = runtime.module.exports;
const workspaceRuntime = { module: { exports: {} } };
vm.runInNewContext(
  buildSync({
    entryPoints: [path.join(__dirname, '../../dashboard/src/workspace/graph-workspace.ts')],
    bundle: true,
    write: false,
    platform: 'node',
    format: 'cjs',
    define: { 'import.meta.env.VITE_API_URL': '""' },
  }).outputFiles[0].text,
  workspaceRuntime,
);
const workspace = workspaceRuntime.module.exports;
const platformRuntime = { module: { exports: {} } };
vm.runInNewContext(
  buildSync({
    entryPoints: [path.join(__dirname, '../../dashboard/src/common/ui-platform.ts')],
    bundle: true,
    write: false,
    platform: 'node',
    format: 'cjs',
  }).outputFiles[0].text,
  platformRuntime,
);
const platform = platformRuntime.module.exports;
const sql = fs.readFileSync(
  path.join(
    __dirname,
    '../../../java-backend/src/main/resources/db/migration/V2__Seed_archetypes.sql',
  ),
  'utf8',
);
function demo(profile) {
  const nodes = [
    ...sql.matchAll(
      /\((\d+),\s*(\d+),\s*'(INCOME|CHECKING|SAVINGS|INVESTMENT|DEBT|EXPENSE)',\s*'([^']+)',\s*([\d.]+),\s*([\d.]+)\)/g,
    ),
  ]
    .filter((match) => Number(match[2]) === profile)
    .map((match) => ({
      id: match[1],
      nodeType: match[3],
      name: match[4],
      amountOrBalance: Number(match[5]),
      interestRateApr: Number(match[6]),
    }));
  const ids = new Set(nodes.map((node) => node.id));
  const edges = [];
  for (const block of sql.matchAll(/INSERT INTO node_edges \(([^)]+)\) VALUES\s*([\s\S]*?);/g)) {
    for (const row of block[2].matchAll(/\((\d+),\s*(\d+),\s*([\d.]+)\)/g)) {
      if (ids.has(row[1]) && ids.has(row[2]))
        edges.push({
          id: String(edges.length),
          sourceNodeId: row[1],
          targetNodeId: row[2],
          monthlyFixedFlow: block[1].includes('percentage_flow') ? null : Number(row[3]),
          percentageFlow: block[1].includes('percentage_flow') ? Number(row[3]) : null,
        });
    }
  }
  return finance.parseGraph({ nodes, edges });
}
const close = (actual, expected) =>
  assert.ok(Math.abs(actual - expected) < 0.00001, `${actual} did not match ${expected}`);
for (const [profile, takeHome, surplus, investment, savings, free] of [
  [1, 3666.664, 1816.664, 200, 0, 1616.664],
  [2, 9000, 3950, 1100, 300, 2550],
  [3, 6533.336, 4333.336, 3033.3352, 216.6668, 1083.334],
]) {
  test(`demo ${profile}: browser budget matched the Python golden values`, () => {
    const graph = demo(profile),
      budget = finance.totals(graph);
    close(budget.takeHome, takeHome);
    close(budget.surplus, surplus);
    close(budget.plannedInvestment, investment);
    close(budget.plannedSavings, savings);
    close(budget.unassigned, free);
    const zero = finance.allocations(graph, surplus, 0),
      all = finance.allocations(graph, surplus, 100);
    close(zero.investment, investment);
    close(all.investment, investment + free);
    close(all.cash, savings);
    close(zero.investment + zero.cash, surplus);
  });
}
test('net income avoided double taxation and settings survived export/import', () => {
  const graph = demo(1);
  graph.assumptions.incomeBasis = 'net';
  graph.assumptions.incomeGrowth = 4;
  const imported = finance.parseGraph(JSON.parse(JSON.stringify(graph)));
  close(finance.totals(imported).surplus, 2733.33);
  assert.equal(imported.assumptions.incomeBasis, 'net');
  assert.equal(imported.assumptions.incomeGrowth, 4);
});
test('invalid scenario tax and growth settings were rejected', () => {
  const graph = demo(1);
  for (const settings of [
    { taxRate: 61 },
    { incomeGrowth: 26 },
    { expenseGrowth: NaN },
    { incomeBasis: 'unknown' },
  ]) {
    assert.throws(() =>
      finance.parseGraph({ ...graph, assumptions: { ...graph.assumptions, ...settings } }),
    );
  }
});
test('loan payment was capped at the final amount due', () => {
  const debt = {
    id: 'a',
    name: 'Loan',
    nodeType: 'DEBT',
    amountOrBalance: 100,
    interestRateApr: 0,
    minPayment: 200,
  };
  close(finance.debtPayment(debt, { nodes: [debt], edges: [] }), 100);
});
test('overcommitted saving transfers were capped without creating money', () => {
  const graph = demo(2),
    allocation = finance.allocations(graph, 100, 100);
  close(allocation.investment + allocation.cash, 100);
  assert.equal(allocation.overcommitted, true);
});

test('undo and redo restored complete node and route snapshots', () => {
  const initial = demo(1);
  const changed = {
    ...initial,
    edges: initial.edges.map((edge, index) =>
      index === 0 ? { ...edge, monthlyFixedFlow: 2500 } : edge,
    ),
  };
  const history = workspace.recordGraph(workspace.newHistory(initial), changed);
  const undone = workspace.travelGraph(history, 'undo');
  assert.equal(JSON.stringify(undone.present), JSON.stringify(initial));
  assert.equal(
    JSON.stringify(workspace.travelGraph(undone, 'redo').present),
    JSON.stringify(changed),
  );
  const branched = workspace.recordGraph(undone, {
    ...initial,
    nodes: initial.nodes.slice(0, -1),
    edges: [],
  });
  assert.equal(branched.future.length, 0);
});

test('history was bounded and a no-op did not consume an undo step', () => {
  let history = workspace.newHistory(demo(1));
  assert.equal(workspace.recordGraph(history, history.present), history);
  for (let index = 0; index < 120; index++)
    history = workspace.recordGraph(history, {
      ...history.present,
      assumptions: { ...history.present.assumptions, taxRate: index % 50 },
    });
  assert.equal(history.past.length, 100);
});

test('archiving excluded balances and routes while restoring recovered both', () => {
  const initial = demo(1),
    id = initial.nodes.find((node) => node.nodeType === 'INVESTMENT').id;
  const archived = finance.parseGraph({
    ...initial,
    nodes: initial.nodes.map((node) => (node.id === id ? { ...node, archived: true } : node)),
  });
  const reloaded = finance.parseGraph(JSON.parse(JSON.stringify(archived)));
  assert.equal(finance.activeGraph(reloaded).nodes.length, initial.nodes.length - 1);
  assert.ok(
    finance
      .activeGraph(reloaded)
      .edges.every((edge) => edge.sourceNodeId !== id && edge.targetNodeId !== id),
  );
  close(finance.totals(archived).netWorth, finance.totals(initial).netWorth - 1200);
  const restored = {
    ...reloaded,
    nodes: reloaded.nodes.map((node) => ({ ...node, archived: false })),
  };
  assert.equal(finance.activeGraph(restored).edges.length, initial.edges.length);
});

test('single-node and connected scopes excluded dangling routes and unrelated accounts', () => {
  const initial = demo(1),
    investment = initial.nodes.find((node) => node.nodeType === 'INVESTMENT');
  const single = workspace.scopeGraph(initial, 'selected', [investment.id, 'missing']);
  assert.equal(single.nodes.length, 1);
  assert.equal(single.edges.length, 0);
  const extra = { ...investment, id: 'isolated', position: { x: 1000, y: 500 } };
  const connected = workspace.scopeGraph(
    { ...initial, nodes: [...initial.nodes, extra] },
    'connected',
    [investment.id],
  );
  assert.equal(connected.nodes.length, initial.nodes.length);
  assert.ok(!connected.nodes.some((node) => node.id === 'isolated'));
  assert.equal(workspace.scopeGraph(initial, 'selected', []).nodes.length, 0);
});

test('saved positions survived import and first move undo', () => {
  const initial = demo(1),
    node = initial.nodes[0];
  const moved = finance.parseGraph({
    ...initial,
    nodes: initial.nodes.map((item) =>
      item.id === node.id ? { ...item, position: { x: -125, y: 640 } } : item,
    ),
  });
  assert.equal(finance.parseGraph(JSON.parse(JSON.stringify(moved))).nodes[0].position.x, -125);
  const history = workspace.recordGraph(workspace.newHistory(initial), moved);
  assert.equal(
    JSON.stringify(workspace.travelGraph(history, 'undo').present.nodes[0].position),
    JSON.stringify(node.position),
  );
});

test('edited expense routes updated monthly budget without double counting the node', () => {
  const initial = demo(1),
    expense = initial.nodes.find((node) => node.nodeType === 'EXPENSE');
  const route = initial.edges.find((edge) => edge.targetNodeId === expense.id);
  const fixed = {
    ...initial,
    edges: initial.edges.map((edge) =>
      edge.id === route.id ? { ...edge, monthlyFixedFlow: 1800, percentageFlow: null } : edge,
    ),
  };
  close(finance.totals(fixed).expenses, 1800);
  close(finance.totals(fixed).surplus, finance.totals(initial).surplus - 400);
  const percent = {
    ...initial,
    edges: initial.edges.map((edge) =>
      edge.id === route.id ? { ...edge, monthlyFixedFlow: null, percentageFlow: 25 } : edge,
    ),
  };
  close(finance.totals(percent).expenses, finance.totals(initial).takeHome * 0.25);
});

test('percentage debt payments used take-home income and respected an override', () => {
  const initial = demo(1),
    loan = initial.nodes.find((node) => node.nodeType === 'DEBT');
  const changed = {
    ...initial,
    edges: initial.edges.map((edge) =>
      edge.targetNodeId === loan.id
        ? { ...edge, monthlyFixedFlow: null, percentageFlow: 10 }
        : edge,
    ),
  };
  close(finance.debtPayment(loan, changed), finance.totals(initial).takeHome * 0.1);
  close(finance.debtPayment({ ...loan, minPayment: 55 }, changed), 55);
});

test('new nodes used the viewport center when clear and left existing positions unchanged', () => {
  const graph = demo(1),
    original = JSON.stringify(graph.nodes);
  const position = workspace.placeNewNode(graph.nodes, { x: 2500, y: -800 });
  close(position.x + 126, 2500);
  close(position.y + 58, -800);
  assert.equal(JSON.stringify(graph.nodes), original);
});

test('new nodes avoided occupied cards across successive additions', () => {
  const graph = demo(1),
    nodes = [...graph.nodes];
  for (let index = 0; index < 20; index++) {
    const position = workspace.placeNewNode(nodes, { x: 460, y: 52 });
    assert.ok(
      nodes.every(
        (node) =>
          position.x + 280 <= node.position.x ||
          node.position.x + 280 <= position.x ||
          position.y + 144 <= node.position.y ||
          node.position.y + 144 <= position.y,
      ),
    );
    nodes.push({ ...nodes[0], id: `added-${index}`, position });
  }
});

test('mixed node and line deletion was recoverable as one history action', () => {
  const graph = demo(1),
    loan = graph.nodes.find((node) => node.nodeType === 'DEBT');
  const independent = graph.edges.find((edge) => edge.targetNodeId !== loan.id);
  const removed = workspace.removeSelection(graph, [loan.id], [independent.id]);
  assert.ok(removed.nodes.find((node) => node.id === loan.id).archived);
  assert.ok(!removed.edges.some((edge) => edge.id === independent.id));
  assert.ok(removed.edges.some((edge) => edge.targetNodeId === loan.id));
  assert.ok(finance.activeGraph(removed).edges.every((edge) => edge.targetNodeId !== loan.id));
  const history = workspace.recordGraph(workspace.newHistory(graph), removed);
  assert.equal(
    JSON.stringify(workspace.travelGraph(history, 'undo').present),
    JSON.stringify(graph),
  );
});

for (const profile of [1, 2, 3]) {
  test(`demo ${profile}: overview separated assets, debt, and monthly allocations`, () => {
    const graph = demo(profile),
      totals = finance.totals(graph);
    const budget = finance.overviewBreakdown(graph, 'budget');
    close(budget.total, totals.income);
    close(budget.shortfall, 0);
    close(finance.overviewBreakdown(graph, 'assets').total, totals.assets);
    close(finance.overviewBreakdown(graph, 'debt').total, totals.debt);
    assert.ok(budget.items.every((item) => item.value > 0));
  });
}

test('overview showed shortfalls explicitly without negative slices or invented income', () => {
  const graph = demo(1);
  graph.nodes = graph.nodes.map((node) =>
    node.nodeType === 'INCOME' ? { ...node, amountOrBalance: 100 } : node,
  );
  const budget = finance.overviewBreakdown(graph, 'budget');
  close(budget.shortfall, 1770);
  assert.ok(budget.total > budget.income);
  assert.ok(budget.items.every((item) => item.value >= 0));
  const empty = finance.overviewBreakdown({ nodes: [], edges: [] }, 'assets');
  assert.equal(empty.total, 0);
  assert.equal(empty.items.length, 0);
});

test('missing or invalid demo profiles defaulted to family while explicit profiles remained selectable', () => {
  for (const value of [null, '', 'invalid', '0', '4', '-1'])
    assert.equal(finance.demoProfile(value), 2);
  for (const value of ['1', '2', '3']) assert.equal(finance.demoProfile(value), Number(value));
});

test('macOS hints used Command and keyboard history supported both Mac and Windows', () => {
  assert.equal(platform.platformShortcuts('MacIntel').undo, '⌘Z');
  assert.equal(platform.platformShortcuts('MacIntel').redo, '⇧⌘Z');
  assert.equal(platform.platformShortcuts('Win32').undo, 'Ctrl+Z');
  const event = { key: 'z', metaKey: true, ctrlKey: false, shiftKey: false, altKey: false };
  assert.equal(platform.historyShortcut(event), 'undo');
  assert.equal(platform.historyShortcut({ ...event, key: 'Z', shiftKey: true }), 'redo');
  assert.equal(
    platform.historyShortcut({ ...event, metaKey: false, ctrlKey: true, key: 'y' }),
    'redo',
  );
  assert.equal(platform.historyShortcut({ ...event, metaKey: false }), null);
  assert.equal(platform.historyShortcut({ ...event, altKey: true }), null);
});

test('wheel zoom remained available in every idle tool and blocked active drawing', () => {
  assert.equal(platform.canvasWheelAction(false), 'zoom');
  assert.equal(platform.canvasWheelAction(true), 'block');
});

test('selection modifiers supported Shift everywhere, Command on Mac, and Control on Windows', () => {
  const plain = { shiftKey: false, ctrlKey: false, metaKey: false };
  assert.equal(platform.additiveSelection(plain), false);
  for (const key of ['shiftKey', 'ctrlKey', 'metaKey'])
    assert.equal(platform.additiveSelection({ ...plain, [key]: true }), true);
  assert.equal(platform.platformShortcuts('MacIntel').select, 'Shift/⌘-click');
  assert.equal(platform.platformShortcuts('Win32').select, 'Shift/Ctrl-click');
});

test('node labels normalized recurring income instead of labeling weekly or yearly amounts as monthly', () => {
  const graph = { nodes: [], edges: [] };
  const income = {
    id: 'pay',
    name: 'Pay',
    nodeType: 'INCOME',
    amountOrBalance: 1000,
    interestRateApr: 0,
    frequency: 'weekly',
  };
  close(finance.nodeDisplayAmount(income, graph), 4333.33);
  close(
    finance.nodeDisplayAmount({ ...income, frequency: 'yearly', amountOrBalance: 12000 }, graph),
    1000,
  );
  close(finance.nodeDisplayAmount({ ...income, intervalCount: 2 }, graph), 2166.67);
  close(finance.nodeDisplayAmount({ ...income, nodeType: 'CHECKING' }, graph), 1000);
});

test('turning on and off payments affects Net worth, Take-home income, monthly commitments, and available surplus', () => {
  const base = demo(2);
  const initial = finance.totals(base);

  // 1. Unticking/disabling an income node
  const incomeNode = base.nodes.find((n) => n.nodeType === 'INCOME');
  assert.ok(incomeNode);
  const withoutIncome = {
    ...base,
    nodes: base.nodes.map((n) => (n.id === incomeNode.id ? { ...n, disabled: true } : n)),
  };
  const tWithoutIncome = finance.totals(withoutIncome);
  assert.ok(tWithoutIncome.takeHome < initial.takeHome);
  assert.ok(tWithoutIncome.surplus < initial.surplus);

  // 2. Unticking/disabling an expense node
  const expenseNode = base.nodes.find((n) => n.nodeType === 'EXPENSE');
  assert.ok(expenseNode);
  const withoutExpense = {
    ...base,
    nodes: base.nodes.map((n) => (n.id === expenseNode.id ? { ...n, disabled: true } : n)),
  };
  const tWithoutExpense = finance.totals(withoutExpense);
  assert.ok(tWithoutExpense.expenses < initial.expenses);
  assert.ok(
    tWithoutExpense.expenses + tWithoutExpense.payments < initial.expenses + initial.payments,
  );
  assert.ok(tWithoutExpense.surplus > initial.surplus);
  close(tWithoutExpense.takeHome, initial.takeHome);

  // 3. Unticking/disabling a debt node
  const debtNode = base.nodes.find((n) => n.nodeType === 'DEBT');
  assert.ok(debtNode);
  const withoutDebt = {
    ...base,
    nodes: base.nodes.map((n) => (n.id === debtNode.id ? { ...n, disabled: true } : n)),
  };
  const tWithoutDebt = finance.totals(withoutDebt);
  assert.ok(tWithoutDebt.netWorth > initial.netWorth);
  assert.ok(tWithoutDebt.payments < initial.payments);
  assert.ok(tWithoutDebt.expenses + tWithoutDebt.payments < initial.expenses + initial.payments);
  assert.ok(tWithoutDebt.surplus > initial.surplus);

  // 4. Unticking/disabling an asset node
  const assetNode = base.nodes.find((n) => n.nodeType === 'SAVINGS');
  assert.ok(assetNode);
  const withoutAsset = {
    ...base,
    nodes: base.nodes.map((n) => (n.id === assetNode.id ? { ...n, disabled: true } : n)),
  };
  const tWithoutAsset = finance.totals(withoutAsset);
  assert.ok(tWithoutAsset.netWorth < initial.netWorth);
  close(tWithoutAsset.takeHome, initial.takeHome);
  close(tWithoutAsset.surplus, initial.surplus);

  // 5. Re-enabling restores original totals exactly
  const reEnabled = {
    ...withoutDebt,
    nodes: withoutDebt.nodes.map((n) => (n.id === debtNode.id ? { ...n, disabled: false } : n)),
  };
  const tRestored = finance.totals(reEnabled);
  close(tRestored.netWorth, initial.netWorth);
  close(tRestored.takeHome, initial.takeHome);
  close(tRestored.expenses + tRestored.payments, initial.expenses + initial.payments);
  close(tRestored.surplus, initial.surplus);

  // 6. parseGraph retains disabled: true
  const parsed = finance.parseGraph(withoutExpense);
  const parsedExpense = parsed.nodes.find((n) => n.id === expenseNode.id);
  assert.equal(parsedExpense.disabled, true);
});

// Checked that imported overdrafts reached the debt chart without reducing positive assets.
test('overdrawn cash validates and appears as a liability without hiding positive assets', () => {
  const graph = finance.parseGraph({
    nodes: [
      { id: 'checking', name: 'Checking', nodeType: 'CHECKING', amountOrBalance: -50 },
      { id: 'savings', name: 'Savings', nodeType: 'SAVINGS', amountOrBalance: 100 },
    ],
    edges: [],
  });
  assert.equal(finance.totals(graph).netWorth, 50);
  assert.equal(finance.overviewBreakdown(graph, 'assets').total, 100);
  assert.equal(finance.overviewBreakdown(graph, 'debt').total, 50);
  assert.throws(() =>
    finance.parseGraph({ ...graph, nodes: [{ ...graph.nodes[0], nodeType: 'DEBT' }] }),
  );
});

test('non-monthly frequencies on income and expense nodes convert accurately to monthly equivalents', () => {
  const graph = finance.parseGraph({
    nodes: [
      {
        id: 'inc-biweekly',
        name: 'Biweekly Paycheck',
        nodeType: 'INCOME',
        amountOrBalance: 2000,
        interestRateApr: 0,
        frequency: 'biweekly',
        intervalCount: 1,
      },
      {
        id: 'inc-weekly',
        name: 'Weekly Gig',
        nodeType: 'INCOME',
        amountOrBalance: 500,
        interestRateApr: 0,
        frequency: 'weekly',
        intervalCount: 1,
      },
      {
        id: 'exp-yearly',
        name: 'Annual Insurance',
        nodeType: 'EXPENSE',
        amountOrBalance: 1200,
        interestRateApr: 0,
        frequency: 'yearly',
        intervalCount: 1,
      },
      {
        id: 'exp-quarterly',
        name: 'Quarterly Utility',
        nodeType: 'EXPENSE',
        amountOrBalance: 300,
        interestRateApr: 0,
        frequency: 'quarterly',
        intervalCount: 1,
      },
      {
        id: 'chk',
        name: 'Checking',
        nodeType: 'CHECKING',
        amountOrBalance: 1000,
        interestRateApr: 0,
      },
    ],
    edges: [],
    assumptions: { incomeBasis: 'net', taxRate: 0, incomeGrowth: 0, expenseGrowth: 0 },
  });

  // Biweekly $2,000 = (2000 * 26) / 12 = $4,333.33/mo
  // Weekly $500 = (500 * 52) / 12 = $2,166.67/mo
  // Total income = 4333.33 + 2166.67 = $6,500.00/mo
  // Yearly $1,200 = 1200 / 12 = $100.00/mo
  // Quarterly $300 = (300 * 4) / 12 = $100.00/mo
  // Total expenses = $200.00/mo
  const t = finance.totals(graph);
  assert.equal(t.income, 6500);
  assert.equal(t.expenses, 200);
  assert.equal(t.surplus, 6300);

  // Individual expenseAmount
  const annualExp = graph.nodes.find((n) => n.id === 'exp-yearly');
  assert.equal(finance.expenseAmount(annualExp, graph), 100);

  const quarterlyExp = graph.nodes.find((n) => n.id === 'exp-quarterly');
  assert.equal(finance.expenseAmount(quarterlyExp, graph), 100);

  // parseGraph preserves frequency and intervalCount
  assert.equal(annualExp.frequency, 'yearly');
  assert.equal(annualExp.intervalCount, 1);
  assert.equal(graph.nodes.find((n) => n.id === 'inc-biweekly').frequency, 'biweekly');
});

test('User Story 11: overviewBreakdown supports specific asset breakdown with individual stocks and accounts', () => {
  // Case 1: User has ONLY investments (stocks)
  const investmentsOnlyGraph = finance.parseGraph({
    nodes: [],
    edges: [],
  });
  const holdings = [
    { symbol: 'AAPL', shares: 10, lastPrice: 300 }, // $3,000 (30%)
    { symbol: 'MSFT', shares: 10, lastPrice: 700 }, // $7,000 (70%)
  ];
  const portfolioVal = 10000;

  // Default overview: 100% investments
  const overviewResult = finance.overviewBreakdown(
    investmentsOnlyGraph,
    'assets',
    portfolioVal,
    'overview',
    holdings,
  );
  assert.equal(overviewResult.total, 10000);
  assert.equal(overviewResult.items.length, 1);
  assert.equal(overviewResult.items[0].label, 'Investments');
  assert.equal(overviewResult.items[0].value, 10000);

  // Breakdown option: specific stocks displayed as percentage of the pie
  const breakdownResult = finance.overviewBreakdown(
    investmentsOnlyGraph,
    'assets',
    portfolioVal,
    'breakdown',
    holdings,
  );
  assert.equal(breakdownResult.total, 10000);
  assert.equal(breakdownResult.items.length, 2);
  const aapl = breakdownResult.items.find((i) => i.label === 'AAPL');
  const msft = breakdownResult.items.find((i) => i.label === 'MSFT');
  assert.ok(aapl, 'AAPL slice must be present');
  assert.ok(msft, 'MSFT slice must be present');
  assert.equal(aapl.value, 3000);
  assert.equal(msft.value, 7000);
  assert.equal(aapl.value / breakdownResult.total, 0.3);
  assert.equal(msft.value / breakdownResult.total, 0.7);

  // Case 2: User has mixed assets (checking, savings, and stocks)
  const mixedGraph = finance.parseGraph({
    nodes: [
      {
        id: 'c1',
        name: 'Chase Checking',
        nodeType: 'CHECKING',
        amountOrBalance: 2000,
        interestRateApr: 0,
      },
      {
        id: 's1',
        name: 'Emergency Fund',
        nodeType: 'SAVINGS',
        amountOrBalance: 8000,
        interestRateApr: 0,
      },
    ],
    edges: [],
  });
  const mixedOverview = finance.overviewBreakdown(
    mixedGraph,
    'assets',
    portfolioVal,
    'overview',
    holdings,
  );
  assert.equal(mixedOverview.total, 20000);
  assert.equal(mixedOverview.items.length, 3); // Checking, Savings, Investments

  const mixedBreakdown = finance.overviewBreakdown(
    mixedGraph,
    'assets',
    portfolioVal,
    'breakdown',
    holdings,
  );
  assert.equal(mixedBreakdown.total, 20000);
  assert.equal(mixedBreakdown.items.length, 4); // Chase Checking, Emergency Fund, AAPL, MSFT
  assert.ok(mixedBreakdown.items.some((i) => i.label === 'Chase Checking' && i.value === 2000));
  assert.ok(mixedBreakdown.items.some((i) => i.label === 'Emergency Fund' && i.value === 8000));
  assert.ok(mixedBreakdown.items.some((i) => i.label === 'AAPL' && i.value === 3000));
  assert.ok(mixedBreakdown.items.some((i) => i.label === 'MSFT' && i.value === 7000));
});

test('asset details reconcile stale, partial, empty and fractional holdings with the summary', () => {
  const graph = finance.parseGraph({ nodes: [], edges: [] });
  const check = (value, holdings) => {
    const summary = finance.overviewBreakdown(graph, 'assets', value);
    const detail = finance.overviewBreakdown(graph, 'assets', value, 'breakdown', holdings);
    assert.ok(
      Math.abs(detail.total - summary.total) < 1e-8,
      'Both views must use the same asset valuation',
    );
    assert.ok(detail.items.every((item) => Number.isFinite(item.value) && item.value > 0));
    return detail;
  };
  assert.equal(check(0, [{ symbol: 'AAPL', shares: 10, lastPrice: 200 }]).items.length, 0);
  assert.equal(
    check(100, [{ symbol: 'AAPL', shares: 10, lastPrice: 200 }]).items[0].label,
    'Stock holdings',
  );
  assert.equal(check(100, []).items[0].value, 100);
  assert.ok(
    check(100.01, [{ symbol: 'AAPL', shares: 1, lastPrice: 100 }]).items.some(
      (item) => Math.abs(item.value - 0.01) < 1e-8,
    ),
  );
  check(0.012, [
    { symbol: 'A', shares: 1, lastPrice: 0.006 },
    { symbol: 'B', shares: 1, lastPrice: 0.006 },
  ]);
  const lots = check(300, [
    { symbol: 'aapl', shares: 1, lastPrice: 100 },
    { symbol: ' AAPL ', shares: 2, lastPrice: 100 },
  ]);
  assert.equal(lots.items.length, 1);
  assert.equal(lots.items[0].label, 'AAPL');
  assert.equal(lots.items[0].value, 300);
  check(50, [
    { symbol: 'BAD', shares: Infinity, lastPrice: 1 },
    { symbol: 'BAD', shares: -1, lastPrice: -5 },
    { symbol: 'BAD', shares: 2, lastPrice: NaN },
  ]);
  check(Infinity, [{ symbol: 'AAPL', shares: 1, lastPrice: 100 }]);
});

test('asset percentages exclude inactive accounts and overdrafts while net worth includes debt', () => {
  const graph = finance.parseGraph({
    nodes: [
      {
        id: 'cash',
        name: 'Checking',
        nodeType: 'CHECKING',
        amountOrBalance: 100,
        interestRateApr: 0,
      },
      {
        id: 'overdraft',
        name: 'Overdraft',
        nodeType: 'CHECKING',
        amountOrBalance: -50,
        interestRateApr: 0,
      },
      {
        id: 'investment',
        name: 'Retirement',
        nodeType: 'INVESTMENT',
        amountOrBalance: 200,
        interestRateApr: 0,
      },
      {
        id: 'off',
        name: 'Inactive',
        nodeType: 'SAVINGS',
        amountOrBalance: 500,
        interestRateApr: 0,
        disabled: true,
      },
      { id: 'loan', name: 'Loan', nodeType: 'DEBT', amountOrBalance: 1000, interestRateApr: 0 },
    ],
    edges: [],
  });
  const detail = finance.overviewBreakdown(graph, 'assets', 100, 'breakdown', [
    { symbol: 'AAPL', shares: 1, lastPrice: 100 },
  ]);
  assert.equal(detail.total, 400);
  assert.equal(detail.netWorth, -650);
  assert.equal(finance.overviewBreakdown(graph, 'debt', 100).total, 1050);
  assert.ok(!detail.items.some((item) => ['Inactive', 'Overdraft', 'Loan'].includes(item.label)));
  assert.equal(
    detail.items.reduce((sum, item) => sum + (item.value / detail.total) * 100, 0),
    100,
  );
});

test('reconciled personal assets without creating income or scheduled transfers', () => {
  const graph = finance.parseGraph({
    nodes: [
      { id: 'cash', name: 'Cash', nodeType: 'CHECKING', amountOrBalance: 1000 },
      { id: 'car', name: 'Car', nodeType: 'ASSET', amountOrBalance: 15000, assetGrowthRate: -15 },
      { id: 'loan', name: 'Loan', nodeType: 'DEBT', amountOrBalance: 5000 },
    ],
    edges: [],
  });
  const totals = finance.totals(graph);
  assert.equal(totals.assets, 16000);
  assert.equal(totals.netWorth, 11000);
  assert.equal(totals.income, 0);
  assert.equal(totals.personalAssets, 15000);
  assert.equal(finance.overviewBreakdown(graph, 'assets').total, 16000);
  assert.equal(finance.overviewBreakdown(graph, 'assets', 0, 'breakdown').total, 16000);
  const restored = finance.parseGraph(JSON.parse(JSON.stringify(graph)));
  assert.equal(restored.nodes[1].assetGrowthRate, -15);
  assert.ok(Number.isFinite(restored.nodes[1].position.x));
  graph.nodes[1].archived = true;
  assert.equal(finance.totals(graph).assets, 1000);
  graph.nodes[1].archived = false;
  graph.nodes[1].disabled = true;
  assert.equal(finance.totals(graph).assets, 1000);
});

test('rejected unsupported property assumptions and illiquid cash routes', () => {
  const graph = {
    nodes: [
      { id: 'cash', name: 'Cash', nodeType: 'CHECKING', amountOrBalance: 1000 },
      { id: 'car', name: 'Car', nodeType: 'ASSET', amountOrBalance: 15000, assetGrowthRate: -101 },
    ],
    edges: [],
  };
  assert.throws(() => finance.parseGraph(graph));
  graph.nodes[1].assetGrowthRate = 0;
  graph.edges.push({
    sourceNodeId: 'cash',
    targetNodeId: 'car',
    monthlyFixedFlow: 100,
    percentageFlow: null,
  });
  assert.throws(() => finance.parseGraph(graph), /balance-only/);
});

test('restoring removed nodes preserved values, positions, disabled flags and endpoint-dependent routes', () => {
  const same = (actual, expected) => assert.equal(JSON.stringify(actual), JSON.stringify(expected));
  const graph = demo(1);
  const [first, second] = graph.nodes;
  first.position = { x: 125, y: 240 };
  first.disabled = true;
  first.layoutCenter = true;
  first.groupLabel = 'Saved group';
  const removed = workspace.removeSelection(graph, [first.id, second.id], []);
  const restored = workspace.restoreNodes(removed, [first.id, 'missing']);
  same(
    restored.nodes.find((n) => n.id === first.id),
    { ...first, archived: false },
  );
  assert.equal(restored.nodes.find((n) => n.id === second.id).archived, true);
  same(restored.edges, graph.edges);
  assert(
    finance
      .activeGraph(restored)
      .edges.every((e) => e.sourceNodeId !== second.id && e.targetNodeId !== second.id),
  );
  const all = workspace.restoreNodes(
    restored,
    removed.nodes.map((n) => n.id),
  );
  assert.equal(all.nodes.filter((n) => n.archived).length, 0);
  same(finance.activeGraph(all).edges, graph.edges);
  const history = workspace.recordGraph(workspace.newHistory(removed), all);
  same(workspace.travelGraph(history, 'undo').present, removed);
  same(workspace.travelGraph(workspace.travelGraph(history, 'undo'), 'redo').present, all);
  assert.equal(removed.nodes.find((n) => n.id === first.id).archived, true);
});
