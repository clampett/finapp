const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { webcrypto, randomUUID } = require('node:crypto');
const { buildSync } = require('../../landing/node_modules/esbuild/lib/main');
function moduleAt(file) {
  const source = buildSync({
    entryPoints: [path.resolve(__dirname, '../../dashboard/src', file)],
    bundle: true,
    write: false,
    platform: 'node',
    format: 'cjs',
    define: { 'import.meta.env.VITE_API_URL': '""' },
  }).outputFiles[0].text;
  const context = { module: { exports: {} }, crypto: { ...webcrypto, randomUUID } };
  vm.runInNewContext(source, context);
  return context.module.exports;
}
const reader = moduleAt('workspace/import/csv-reader.ts'),
  model = moduleAt('workspace/import/csv-model.ts'),
  groups = moduleAt('workspace/cash-flow-groups.ts'),
  workspace = moduleAt('workspace/graph-workspace.ts'),
  finance = moduleAt('common/finance.ts'),
  gesture = moduleAt('workspace/canvas-gestures.ts'),
  box = moduleAt('workspace/box-selection.ts'),
  forecasts = moduleAt('workspace/selection-forecast.ts'),
  capacity = moduleAt('workspace/import/csv-capacity.ts');
const centers = moduleAt('workspace/import/csv-centers.ts');
const empty = () => ({ nodes: [], edges: [] });
const interpret = (text, transactions = false) => {
  const table = reader.readCsv(text);
  return model.interpretCsv(table, model.mapCsv(table.headers), transactions);
};
test('CSV parsed quoted delimiters, escaped quotes, multiline labels, BOM and CRLF', () => {
  const table = reader.readCsv(
    '\uFEFFName,Type,Amount\r\n"Salary, main",INCOME,4500\r\n"A ""quoted""\nlabel",EXPENSE,200',
  );
  assert.equal(table.rows[0][0], 'Salary, main');
  assert.equal(table.rows[1][0], 'A "quoted"\nlabel');
  assert.equal(reader.readCsv('"Name, label";Amount\nFood;50').headers.length, 2);
  assert.equal(reader.readCsv('Name\tAmount\nFood\t50').rows[0][1], '50');
});
test('CSV rejected malformed, binary, oversized, ragged and duplicate-header files', () => {
  for (const text of [
    'Name,Amount\n"unfinished,4',
    'Name,Name\nA,3',
    'Name,Amount\nA,1,2',
    'Name,Amount\nA,\u0000',
    'Name,Amount\n' + 'x'.repeat(513) + ',2',
    'Name,Amount\n"A"bad,2',
    'x'.repeat(1024 * 1024 + 1),
  ])
    assert.throws(() => reader.readCsv(text));
  assert.throws(() => reader.readCsv('Name,Amount\n' + Array(5001).fill('A,1').join('\n')));
});
test('Money parsing accepted explicit USD formats but never formulas or non-finite values', () => {
  assert.equal(reader.csvNumber('$1,250.50'), 1250.5);
  assert.equal(reader.csvNumber('(20.50)'), -20.5);
  assert.equal(reader.csvNumber('($1,200.00)'), -1200);
  assert.equal(reader.csvNumber('$(1,200.00)'), -1200);
  assert.equal(reader.csvNumber('-$1,200.00'), -1200);
  assert.equal(reader.csvNumber('$-1,200.00'), -1200);
  for (const raw of [
    '=SUM(1,2)',
    'NaN',
    'Infinity',
    '1e10',
    '10 dollars',
    '1,2',
    '(-100)',
    '(-$100)',
    '($-100)',
    '$($100)',
    '()',
    '',
  ])
    assert.equal(reader.csvNumber(raw), null);
});
test('Sample built twelve isolated scenario groups with correct balances, routes and a compact layout', () => {
  const rows = interpret(
    fs.readFileSync(
      path.resolve(__dirname, '../../static/finapp-cash-flow-groups-sample.csv'),
      'utf8',
    ),
  );
  assert.equal(rows.length, 108);
  assert(rows.every((r) => !model.draftError(r)));
  const graph = model.buildCsvGraph(rows, empty()),
    families = groups.cashFlowGroups(graph);
  assert.equal(families.length, 12);
  assert.equal(families.filter((group) => group.kind === 'plan').length, 1);
  assert.equal(families.filter((group) => group.kind === 'what-if').length, 11);
  assert(families.every((g) => g.ids.length === 9));
  const first = workspace.scopeGraph(graph, 'connected', [families[0].id]);
  assert.equal(first.nodes.length, 9);
  assert.equal(first.edges.length, 8);
  assert.equal(finance.totals(first).netWorth, 7000);
  assert.equal(
    finance.totals({
      ...first,
      assumptions: { incomeBasis: 'gross', taxRate: 20, incomeGrowth: 0, expenseGrowth: 0 },
    }).surplus,
    1580,
  );
  assert(Math.max(...graph.nodes.map((n) => n.position.y)) < 4200);
  assert.equal(new Set(graph.nodes.map((n) => n.id)).size, 108);
});
test('Duplicate groups retained internal routes and never shared endpoints with the original', () => {
  const graph = model.buildCsvGraph(
    interpret('Name,Type,Amount\nSalary,INCOME,3000\nFood,EXPENSE,500'),
    empty(),
  );
  const family = groups.cashFlowGroups(graph)[0],
    copy = groups.duplicateCashFlowGroup(graph, family.ids, 'Alternative');
  assert.equal(groups.cashFlowGroups(copy).length, 2);
  const ids = new Set(copy.nodes.slice(graph.nodes.length).map((n) => n.id));
  assert(
    copy.edges
      .slice(graph.edges.length)
      .every((e) => ids.has(e.sourceNodeId) && ids.has(e.targetNodeId)),
  );
});
test('Transaction averages included missing months and excluded marked transfers', () => {
  const rows = interpret(
    'Date,Description,Type,Amount\n2026-01-01,Pay,income,300\n2026-03-01,Pay,income,300\n2026-02-01,Transfer,transfer,900\n2026-02-02,Loan payment,debt,-90',
    true,
  );
  assert.equal(rows.find((r) => r.name === 'Pay').amount, '200.00');
  const payment = rows.find((r) => r.name === 'Loan payment');
  assert.equal(payment.type, 'EXPENSE');
  assert.equal(payment.amount, '30.00');
  assert(!rows.some((r) => r.name === 'Transfer'));
  assert.throws(() => interpret('Date,Name,Amount\n2026-02-30,Pay,50', true));
});
test('Invalid or over-capacity imports left the existing scenario unchanged', () => {
  const original = empty(),
    before = JSON.stringify(original),
    rows = interpret('Name,Type,Amount\n=HYPERLINK(),INCOME,100');
  assert(model.draftError(rows[0]));
  assert.throws(() => model.buildCsvGraph(rows, original));
  assert.equal(JSON.stringify(original), before);
  const many = Array.from({ length: 200 }, (_, key) => ({
    ...interpret('Name,Type,Amount\nCash,CHECKING,0')[0],
    key,
    name: 'Cash ' + key,
    group: 'Family ' + key,
  }));
  assert.throws(() =>
    model.buildCsvGraph(many, {
      nodes: [
        { id: 'old', name: 'Old', nodeType: 'CHECKING', amountOrBalance: 0, interestRateApr: 0 },
      ],
      edges: [],
    }),
  );
});

test('reimporting the sample reported combined capacity before mutation and allowed a deliberate undoable replacement', () => {
  const rows = interpret(
    fs.readFileSync(
      path.resolve(__dirname, '../../static/finapp-cash-flow-groups-sample.csv'),
      'utf8',
    ),
  );
  const graph = model.buildCsvGraph(rows, empty()),
    before = JSON.stringify(graph);
  const stats = capacity.csvImportCapacity(rows, graph);
  assert.equal(stats.nodes, 216);
  assert.equal(stats.edges, 192);
  assert.match(stats.issue, /108 existing \+ 108 imported/);
  assert.throws(() => model.buildCsvGraph(rows, graph), /Choose fewer groups/);
  assert(!stats.issue.includes('JSON'));
  assert.equal(JSON.stringify(graph), before);
  graph.assumptions = { incomeBasis: 'net', taxRate: 10, incomeGrowth: 1, expenseGrowth: 2 };
  const target = capacity.csvDestination(graph, 'replace');
  const replacement = model.buildCsvGraph(rows, target);
  assert.equal(replacement.nodes.length, 108);
  assert.equal(replacement.edges.length, 96);
  assert.equal(replacement.assumptions.incomeBasis, 'net');
  const history = workspace.recordGraph(workspace.newHistory(graph), replacement);
  assert.equal(
    JSON.stringify(workspace.travelGraph(history, 'undo').present),
    JSON.stringify(graph),
  );
  const smaller = rows.map((row) => ({ ...row, include: row.group === 'Baseline scenario' }));
  assert.equal(capacity.csvImportCapacity(smaller, graph).nodes, 117);
  assert.equal(model.buildCsvGraph(smaller, graph).nodes.length, 117);
});

test('connection capacity was checked independently of node capacity', () => {
  const rows = interpret('Name,Type,Amount\nPay,INCOME,3000\nFood,EXPENSE,600');
  const existing = { nodes: [], edges: Array.from({ length: 500 }, (_, i) => ({ id: String(i) })) };
  const stats = capacity.csvImportCapacity(rows, existing);
  assert.equal(stats.nodes, 2);
  assert.equal(stats.edges, 501);
  assert.match(stats.issue, /501 connections/);
  assert.throws(() => model.buildCsvGraph(rows, existing), /workspace limit/);
});
test('Middle panning was independent of editing tools and refused conflicting gestures', () => {
  assert(gesture.middlePan({ type: 'mousedown', button: 1 }, false));
  assert(!gesture.middlePan({ type: 'mousedown', button: 0 }, false));
  assert(!gesture.middlePan({ type: 'mousedown', button: 1 }, true));
  assert(!gesture.middlePan({ type: 'wheel', button: 1 }, false));
});

test('Showcase included contrasting debt priorities, recurrence, overdrafts, direct income and scheduled transfers', () => {
  const rows = interpret(
    fs.readFileSync(
      path.resolve(__dirname, '../../static/finapp-cash-flow-groups-sample.csv'),
      'utf8',
    ),
  );
  const graph = model.buildCsvGraph(rows, empty());
  const byName = (name) => {
    const g = groups.cashFlowGroups(graph).find((g) => g.name === name);
    assert(g, name);
    return workspace.scopeGraph(graph, 'connected', g.ids);
  };
  const loans = byName('Debt strategy showdown').nodes.filter((n) => n.nodeType === 'DEBT');
  assert.notEqual(
    [...loans].sort((a, b) => a.amountOrBalance - b.amountOrBalance)[0].id,
    [...loans].sort((a, b) => b.interestRateApr - a.interestRateApr)[0].id,
  );
  assert(byName('Weekly and annual cash flow').nodes.some((n) => n.frequency === 'weekly'));
  assert(byName('Weekly and annual cash flow').nodes.some((n) => n.frequency === 'yearly'));
  assert(!byName('Direct income without checking').nodes.some((n) => n.nodeType === 'CHECKING'));
  assert(byName('Starting overdraft recovery').nodes.some((n) => n.amountOrBalance < 0));
  assert(!byName('Debt-free starting point').nodes.some((n) => n.nodeType === 'DEBT'));
  const scheduled = byName('Scheduled savings and investing');
  assert(scheduled.edges.some((e) => e.monthlyFixedFlow === 200));
  assert(scheduled.edges.some((e) => e.percentageFlow === 40 && e.monthlyFixedFlow === null));
  assert(finance.totals(scheduled).plannedInvestment > 0);
  const bad = { ...rows.find((r) => r.transfer === '200'), transferPercent: '20' };
  assert(model.draftError(bad));
  assert(model.draftError({ ...bad, transfer: '', transferPercent: '101' }));
});

test('import and Auto arrange centered the cash stage and kept all destinations downstream', () => {
  const graph = model.buildCsvGraph(
    interpret(
      fs.readFileSync(
        path.resolve(__dirname, '../../static/finapp-cash-flow-groups-sample.csv'),
        'utf8',
      ),
    ),
    empty(),
  );
  const arranged = groups.arrangeCashFlowGroups(graph);
  for (const group of groups.cashFlowGroups(arranged)) {
    const members = arranged.nodes.filter((node) => group.ids.includes(node.id));
    const hub = members.find((node) => node.layoutCenter);
    const income = members.filter(
      (node) => node.id !== hub.id && ['INCOME', 'CHECKING'].includes(node.nodeType),
    );
    const destinations = members.filter((node) => !['INCOME', 'CHECKING'].includes(node.nodeType));
    const midpoint = (nodes) =>
      (Math.min(...nodes.map((n) => n.position.y)) + Math.max(...nodes.map((n) => n.position.y))) /
      2;
    if (income.length) assert.equal(hub.position.y, midpoint(income));
    assert.equal(hub.position.y, midpoint(destinations));
    assert(destinations.every((node) => node.position.x > hub.position.x));
  }
  assert.equal(JSON.stringify(graph.edges), JSON.stringify(arranged.edges));
  // Checked visible card clearance rather than the implementation's exact packing coordinates.
  for (let i = 0; i < arranged.nodes.length; i++)
    for (let j = i + 1; j < arranged.nodes.length; j++) {
      const a = arranged.nodes[i].position,
        b = arranged.nodes[j].position;
      assert(
        a.x + 268 <= b.x || b.x + 268 <= a.x || a.y + 132 <= b.y || b.y + 132 <= a.y,
        'Auto arrange overlapped neighboring cards',
      );
    }
});

test('every imported node type could be the center without changing financial totals or inventing checking accounts', () => {
  const rows = interpret(
    'Group,Name,Type,Amount,MinPayment\nTest,Pay,INCOME,3000,\nTest,Food,EXPENSE,600,\nTest,Reserve,SAVINGS,1000,\nTest,Fund,INVESTMENT,2000,\nTest,Loan,DEBT,400,30',
  );
  const baseline = model.buildCsvGraph(rows, empty());
  assert.equal(baseline.nodes.length, 5);
  assert(!baseline.nodes.some((node) => node.nodeType === 'CHECKING'));
  for (const row of rows) {
    const graph = model.buildCsvGraph(rows, empty(), { Test: row.key });
    const restored = groups.arrangeCashFlowGroups(
      finance.parseGraph(JSON.parse(JSON.stringify(graph))),
    );
    const center = restored.nodes.find((node) => node.layoutCenter);
    assert.equal(center.name, row.name);
    assert.equal(center.position.x, 420);
    assert.equal(groups.cashFlowGroups(restored)[0].name, 'Test');
    assert.deepEqual(
      JSON.parse(JSON.stringify(finance.totals(graph))),
      JSON.parse(JSON.stringify(finance.totals(baseline))),
    );
  }
});

test('combined plan summed independent plan groups and excluded alternative versions by default', () => {
  const graph = model.buildCsvGraph(
    interpret(
      'Group,Name,Type,Amount,Purpose\nWork,Salary,INCOME,3000,plan\nSide,Side income,INCOME,500,plan\nAlternative,Salary,INCOME,9000,what-if',
    ),
    empty(),
  );
  const plan = workspace.scopeGraph(graph, 'all', []);
  assert.equal(plan.nodes.length, 2);
  assert.equal(finance.totals(plan).income, 3500);
  const alternative = groups.cashFlowGroups(graph).find((group) => group.kind === 'what-if');
  assert.equal(
    finance.totals(workspace.scopeGraph(graph, 'connected', alternative.ids)).income,
    9000,
  );
  assert.equal(
    finance.totals(
      workspace.scopeGraph(
        graph,
        'connected',
        graph.nodes.map((node) => node.id),
      ),
    ).income,
    12500,
  );
  const copy = groups.duplicateCashFlowGroup(
    graph,
    groups.cashFlowGroups(graph)[0].ids,
    'Pay rise',
  );
  assert.equal(
    groups.cashFlowGroups(copy).find((group) => group.name === 'Pay rise').kind,
    'what-if',
  );
});

test('disabled plan nodes remained available to re-enable without entering a simulation', () => {
  const graph = model.buildCsvGraph(
    interpret('Name,Type,Amount\nPay,INCOME,3000\nFund,INVESTMENT,1000'),
    empty(),
  );
  graph.nodes[1].disabled = true;
  assert.equal(groups.planGraph(graph).nodes.length, 2);
  assert.equal(workspace.scopeGraph(graph, 'all', []).nodes.length, 1);
});

test('selection edge panning ramped in all directions, stopped in the center and bounded delayed frames', () => {
  const center = box.selectionEdgePan({ x: 500, y: 300 }, 1000, 600, 16);
  assert.equal(center.x, 0);
  assert.equal(center.y, 0);
  assert(box.selectionEdgePan({ x: 1, y: 300 }, 1000, 600, 16).x > 0);
  assert(box.selectionEdgePan({ x: 999, y: 300 }, 1000, 600, 16).x < 0);
  assert(box.selectionEdgePan({ x: 500, y: 1 }, 1000, 600, 16).y > 0);
  const bottom = box.selectionEdgePan({ x: 500, y: 599 }, 1000, 600, 16).y;
  assert(bottom < 0);
  assert.equal(box.selectionEdgePan({ x: 500, y: 599 }, 1000, 600, 32).y, bottom * 2);
  assert(Math.abs(box.selectionEdgePan({ x: 500, y: 10000 }, 1000, 600, 1000).y) <= 21);
});

test('selection anchor stayed fixed in graph space while a panning viewport extended the endpoint', () => {
  const transform = (y) => ({
    invert: ([x, sy]) => [x / 2, (sy - y) / 2],
    apply: ([x, gy]) => [x * 2, gy * 2 + y],
  });
  const anchor = { x: 10, y: 20 },
    pointer = { x: 500, y: 400 };
  const before = box.selectionRectangle(anchor, pointer, transform(0));
  const after = box.selectionRectangle(anchor, pointer, transform(-100));
  assert.equal(before.world.top, 20);
  assert.equal(after.world.top, 20);
  assert.equal(after.world.bottom - before.world.bottom, 50);
  assert.equal(after.screen.y, -60);
});

test('every model used exactly the explicitly selected nodes and internal routes, including selected what-ifs', () => {
  const graph = model.buildCsvGraph(
    interpret(
      'Group,Name,Type,Amount,Purpose\nPlan,Salary,INCOME,3000,plan\nPlan,Loan,DEBT,5000,plan\nAlternative,Salary,INCOME,9000,what-if',
    ),
    empty(),
  );
  const ids = graph.nodes
    .filter((node) => node.nodeType === 'DEBT' || node.scenarioKind === 'what-if')
    .map((node) => node.id);
  const selected = workspace.scopeGraph(graph, 'selected', ids);
  assert.equal(selected.nodes.length, 2);
  assert.equal(selected.edges.length, 0);
  for (const type of ['monte_carlo', 'markov', 'debt']) {
    assert(forecasts.canSimulateSelection(selected, type));
    assert(!forecasts.canSimulateSelection(empty(), type));
  }
  const incomeOnly = workspace.scopeGraph(graph, 'selected', [
    ids.find((id) => graph.nodes.find((node) => node.id === id).nodeType === 'INCOME'),
  ]);
  assert(!forecasts.canSimulateSelection(incomeOnly, 'debt'));
  assert.equal(
    workspace.scopeGraph(
      graph,
      'selected',
      graph.nodes.map((node) => node.id),
    ).nodes.length,
    3,
  );
});

test('Shared import centers used each group own matching node and survived import and Auto arrange', () => {
  const rows = interpret(
    fs.readFileSync(
      path.resolve(__dirname, '../../static/finapp-cash-flow-groups-sample.csv'),
      'utf8',
    ),
  );
  const chosen = rows.find((r) => r.group === 'Debt strategy showdown' && r.type === 'DEBT');
  const mapping = centers.changeCsvCenters(rows, {}, chosen.group, chosen.key, 'all');
  const graph = model.buildCsvGraph(rows, empty(), mapping);
  const arranged = groups.arrangeCashFlowGroups(graph);
  for (const group of new Set(rows.map((r) => r.group))) {
    const own = rows.filter((r) => r.group === group);
    const expected =
      own.find((r) => r.type === 'DEBT' && r.name === chosen.name) ??
      own.find((r) => r.type === 'DEBT') ??
      own.find((r) => r.type === 'CHECKING') ??
      own.find((r) => r.type === 'INCOME') ??
      own[0];
    const actual = graph.nodes.find((n) => n.groupLabel === group && n.layoutCenter);
    assert(actual, group);
    assert.equal(actual.nodeType, expected.type, group);
    if (expected.type === 'DEBT') assert.equal(actual.name, expected.name);
    assert.equal(arranged.nodes.find((n) => n.id === actual.id).layoutCenter, true);
  }
  const normal = model.buildCsvGraph(rows, empty());
  assert.equal(finance.totals(graph).netWorth, finance.totals(normal).netWorth);
  assert.equal(finance.totals(graph).surplus, finance.totals(normal).surplus);
  assert.equal(graph.edges.length, normal.edges.length);
});

test('Per-group overrides, matching names, excluded groups and reset remained independent', () => {
  const rows = interpret(
    'Group,Name,Type,Amount\nA,Salary,INCOME,1000\nA,Emergency,SAVINGS,200\nB,Salary,INCOME,2000\nB,Travel,SAVINGS,300\nB,Emergency,SAVINGS,500\nC,Salary,INCOME,3000',
  );
  rows.filter((r) => r.group === 'B').forEach((r) => (r.include = false));
  const selected = rows.find((r) => r.group === 'A' && r.type === 'SAVINGS');
  const shared = centers.changeCsvCenters(rows, {}, 'A', selected.key, 'all');
  assert.equal(shared.B, rows.find((r) => r.group === 'B' && r.name === 'Emergency').key);
  rows.forEach((r) => (r.include = true));
  assert.equal(centers.resolvedCsvCenter(rows, shared, 'B').name, 'Emergency');
  assert.equal(centers.resolvedCsvCenter(rows, shared, 'C').type, 'INCOME');
  const only = centers.changeCsvCenters(rows, shared, 'A', rows[0].key, 'group');
  assert.equal(only.B, shared.B);
  assert.equal(only.A, rows[0].key);
  assert.equal(Object.keys(centers.changeCsvCenters(rows, only, 'A', undefined, 'all')).length, 0);
});

test('Auto arrange retained disabled hubs inside their visible family without enabling them', () => {
  const rows = interpret(
    'Group,Name,Type,Amount\nPlan,Pay,INCOME,3000\nPlan,Hub,CHECKING,100\nPlan,Rent,EXPENSE,1200\nPlan,Fund,SAVINGS,500',
  );
  const graph = model.buildCsvGraph(rows, empty());
  const hub = graph.nodes.find((n) => n.nodeType === 'CHECKING');
  hub.disabled = true;
  hub.position = { x: 50000, y: -50000 };
  const before = JSON.stringify(graph);
  const arranged = groups.arrangeCashFlowGroups(graph);
  const restoredHub = arranged.nodes.find((n) => n.id === hub.id);
  assert.equal(restoredHub.disabled, true);
  assert.equal(restoredHub.position.x, 420);
  assert.equal(JSON.stringify(graph), before);
  assert.equal(JSON.stringify(arranged.edges), JSON.stringify(graph.edges));
  const selected = workspace.scopeGraph(
    arranged,
    'selected',
    arranged.nodes.map((n) => n.id),
  );
  assert(!selected.nodes.some((n) => n.id === hub.id));
  assert.equal(selected.edges.length, 0);
  for (let i = 0; i < arranged.nodes.length; i++)
    for (let j = i + 1; j < arranged.nodes.length; j++) {
      const a = arranged.nodes[i].position,
        b = arranged.nodes[j].position;
      assert(Math.abs(a.x - b.x) >= 290 || Math.abs(a.y - b.y) >= 126, 'Cards overlap');
    }
});
