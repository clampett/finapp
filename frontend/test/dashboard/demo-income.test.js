const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { buildSync } = require('../../landing/node_modules/esbuild');
const runtime = { module: { exports: {} } };
vm.runInNewContext(
  buildSync({
    entryPoints: [path.join(__dirname, '../../dashboard/src/budgeting/demo-budget.ts')],
    bundle: true,
    write: false,
    platform: 'node',
    format: 'cjs',
    define: { 'import.meta.env.VITE_API_URL': '""' },
  }).outputFiles[0].text,
  runtime,
);
const { initialDemoTransactions, resolveDemoTransactions } = runtime.module.exports;
const sql = fs.readFileSync(
  path.join(
    __dirname,
    '../../../java-backend/src/main/resources/db/migration/V2__Seed_archetypes.sql',
  ),
  'utf8',
);
function archetype(profile) {
  return {
    nodes: [
      ...sql.matchAll(
        /\((\d+),\s*(\d+),\s*'(INCOME|CHECKING|SAVINGS|INVESTMENT|DEBT|EXPENSE)',\s*'([^']+)',\s*([\d.]+),\s*([\d.]+)\)/g,
      ),
    ]
      .filter((m) => Number(m[2]) === profile)
      .map((m) => ({
        id: m[1],
        nodeType: m[3],
        name: m[4],
        amountOrBalance: Number(m[5]),
        interestRateApr: Number(m[6]),
      })),
    edges: [],
  };
}
for (const [profile, expected] of [
  [1, 3666.66],
  [2, 9000],
  [3, 6533.34],
]) {
  test(`demo archetype ${profile} recorded its own monthly sample take-home income`, () => {
    const graph = archetype(profile);
    assert(graph.nodes.length > 0);
    const rows = initialDemoTransactions(graph);
    const receipts = rows.filter((row) => row.kind === 'income');
    assert.equal(receipts.length, 1);
    assert.equal(receipts[0].amount, expected);
    assert.match(receipts[0].notes, /Illustrative.*Not a bank transaction/);
    assert.match(receipts[0].transactionDate, /^\d{4}-\d{2}-\d{2}$/);
    assert.equal(new Set(rows.map((row) => row.id)).size, rows.length);
  });
}
test('legacy sample migration preserved expenses and did not duplicate receipts on reload', () => {
  const graph = archetype(2),
    old = initialDemoTransactions();
  const migrated = resolveDemoTransactions(old, graph);
  assert.equal(migrated.length, old.length + 1);
  assert.deepEqual(migrated.slice(0, old.length), old);
  assert.equal(resolveDemoTransactions(migrated, graph), migrated);
  assert.equal(
    resolveDemoTransactions(old, graph, false),
    old,
    'migration marker honored income deletion',
  );
});
test('edited, added, reordered and deliberately empty ledgers retained user records', () => {
  const graph = archetype(2),
    old = initialDemoTransactions();
  const edited = old.map((row, i) => (i ? row : { ...row, amount: 99 }));
  assert.equal(resolveDemoTransactions(edited, graph), edited);
  const empty = [];
  assert.equal(resolveDemoTransactions(empty, graph), empty);
  const extra = [...old, { id: 8, kind: 'expense', description: 'User entry', amount: 4 }];
  assert.equal(resolveDemoTransactions(extra, graph), extra);
  const reordered = [...old].reverse();
  assert.equal(
    resolveDemoTransactions(reordered, graph).filter((row) => row.kind === 'income').length,
    1,
  );
});
test('net biweekly pay, multiple income streams and inactive alternatives followed plan semantics', () => {
  const node = (id, amount, other = {}) => ({
    id,
    name: id,
    nodeType: 'INCOME',
    amountOrBalance: amount,
    interestRateApr: 0,
    ...other,
  });
  const graph = {
    nodes: [
      node('pay', 1200, { frequency: 'biweekly' }),
      node('pension', 500),
      node('disabled', 10000, { disabled: true }),
      node('archived', 10000, { archived: true }),
      node('alternative', 10000, { scenarioKind: 'what-if' }),
    ],
    edges: [],
    assumptions: { incomeBasis: 'net', taxRate: 20 },
  };
  const receipts = initialDemoTransactions(graph).filter((row) => row.kind === 'income');
  assert.equal(receipts.length, 2);
  assert.equal(
    receipts.reduce((sum, row) => sum + row.amount, 0),
    3100,
  );
  assert.equal(
    initialDemoTransactions({ nodes: [], edges: [] }).some((row) => row.kind === 'income'),
    false,
  );
});
test('sample income used its connected cash account and never changed the scenario graph', () => {
  const graph = archetype(1);
  graph.edges.push({
    id: 'route',
    sourceNodeId: '1',
    targetNodeId: '2',
    monthlyFixedFlow: 4583.33,
    percentageFlow: null,
  });
  const before = JSON.stringify(graph);
  const receipt = resolveDemoTransactions(null, graph).find((row) => row.kind === 'income');
  assert.equal(receipt.accountName, 'Checking Account');
  assert.equal(JSON.stringify(graph), before);
});

test('presentation schedules stayed future-dated, varied and separate from recorded cash', () => {
  const { presentationDemoSchedules, presentationDemoLedger } = runtime.module.exports;
  const old = [
    {
      id: 1,
      kind: 'income',
      description: 'Salary',
      amount: 1000,
      frequency: 'monthly',
      intervalCount: 1,
      startDate: '2026-12-07',
      nextDueDate: '2026-12-07',
      isActive: true,
      notes: '[node-id:1] Scenario Income: Salary',
    },
  ];
  const schedules = presentationDemoSchedules(old, archetype(1), '2026-12-14');
  assert.equal(old[0].nextDueDate, '2026-12-07');
  assert(schedules.every((row) => row.nextDueDate > '2026-12-17'));
  assert(schedules.length >= 5);
  assert(new Set(schedules.map((row) => row.nextDueDate)).size >= 4);
  const edited = { ...old[0], notes: 'My custom schedule' };
  assert.equal(presentationDemoSchedules([edited], archetype(1), '2026-12-14')[0], edited);
  const ledger = presentationDemoLedger(initialDemoTransactions(archetype(1)));
  assert(
    new Set(ledger.filter((row) => row.kind === 'expense').map((row) => row.transactionDate))
      .size >= 5,
  );
});
