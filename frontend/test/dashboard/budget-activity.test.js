const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const vm = require('node:vm');
const { buildSync } = require('../../landing/node_modules/esbuild');
const context = { module: { exports: {} } };
vm.runInNewContext(
  buildSync({
    entryPoints: [path.resolve(__dirname, '../../dashboard/src/budgeting/budget-activity.ts')],
    bundle: true,
    write: false,
    format: 'cjs',
    platform: 'node',
  }).outputFiles[0].text,
  context,
);
const { budgetActivity, nextBudgetItems, budgetActivityCsv } = context.module.exports;
const tx = (kind, amount, date, categoryName = 'Food') => ({
  kind,
  amount,
  transactionDate: date,
  categoryName,
  description: 'Entry',
  accountName: 'Checking',
});

test('budget activity reconciled same-day entries, pennies, signed movement and categories without mutation', () => {
  const records = [
    tx('expense', 0.1, '2026-12-01'),
    tx('expense', 0.2, '2026-12-01'),
    tx('income', 1000, '2026-12-02'),
    tx('expense', 300, '2026-12-03', 'Rent'),
  ];
  const before = JSON.stringify(records),
    m = budgetActivity(records);
  assert.equal(m.income, 1000);
  assert.equal(m.expense, 300.3);
  assert.equal(m.net, 699.7);
  assert.equal(m.buckets[0].cumulative, -0.3);
  assert.equal(m.buckets.at(-1).cumulative, 699.7);
  assert.equal(
    m.spending.reduce((s, c) => s + Math.round(c.value * 100), 0),
    30030,
  );
  assert.equal(m.buckets[0].count, 2);
  assert.equal(JSON.stringify(records), before);
});
test('budget chart bounded long histories while retaining every dated entry and cent', () => {
  const records = Array.from({ length: 2000 }, (_, i) =>
    tx(
      i % 4 ? 'expense' : 'income',
      (i + 1) / 100,
      new Date(Date.UTC(2020, 0, i + 1)).toISOString().slice(0, 10),
      `Category ${i % 12}`,
    ),
  );
  const m = budgetActivity(records);
  assert(m.buckets.length <= 24);
  assert.equal(
    m.buckets.reduce((s, b) => s + b.count, 0),
    2000,
  );
  assert.equal(m.spending.length, 6);
  assert.equal(m.spending.at(-1).name, 'Other categories');
  assert.equal(
    Math.round(m.spending.reduce((s, b) => s + b.value, 0) * 100),
    Math.round(m.expense * 100),
  );
  assert.equal(m.buckets.at(-1).cumulative, m.net);
  assert.equal(
    Math.round(m.buckets.reduce((s, b) => s + b.income, 0) * 100),
    Math.round(m.income * 100),
  );
});
test('empty and undated activity stayed honest rather than inventing chart points', () => {
  const empty = budgetActivity([]);
  assert.equal(empty.buckets.length, 0);
  assert.equal(empty.net, 0);
  assert.equal(empty.spending.length, 0);
  const m = budgetActivity([tx('expense', 25, '2026-02-31', ''), tx('income', 100, '')]);
  assert.equal(m.undated, 2);
  assert.equal(m.buckets.length, 0);
  assert.equal(m.net, 75);
  assert.equal(m.spending[0].name, 'Uncategorized');
  const invalid = budgetActivity([
    tx('expense', NaN, '2026-12-01'),
    tx('income', Infinity, '2026-12-01'),
    tx('expense', -5, '2026-12-01'),
  ]);
  assert.equal(invalid.net, 0);
  assert.equal(invalid.buckets.length, 0);
});
test('next saved recurring dates excluded inactive and expired templates without expanding or mutating them', () => {
  const rule = (id, date, extra = {}) => ({
    id,
    kind: 'expense',
    description: 'Bill',
    amount: 10,
    startDate: '2026-01-01',
    nextDueDate: date,
    isActive: true,
    frequency: 'monthly',
    intervalCount: 1,
    ...extra,
  });
  const rules = [
    rule(1, '2026-12-10'),
    rule(2, '2026-12-01'),
    rule(3, '2026-12-07'),
    rule(4, '2026-12-05', { isActive: false }),
    rule(5, '2026-12-02', { endDate: '2026-12-01' }),
    rule(6, 'invalid'),
  ];
  const before = JSON.stringify(rules),
    next = nextBudgetItems(rules, '2026-12-07');
  assert.equal(next.map((r) => r.id).join(','), '2,3,1');
  assert(next[0].overdue);
  assert(next[1].dueToday);
  assert(!next[2].overdue);
  assert.equal(JSON.stringify(rules), before);
});
test('activity export preserved selected records, exact totals, date range and separate movement units', () => {
  const rows = budgetActivityCsv(
    [tx('income', 200, '2026-12-01'), tx('expense', 30, '2026-12-02')],
    '2026-12-01',
    '2026-12-31',
    'Checking',
  );
  assert.equal(rows.find((r) => r[0] === 'Net recorded movement (USD)')[1], 170);
  assert.equal(rows[1].join('|'), 'From|2026-12-01|To|2026-12-31');
  assert.equal(rows[2][1], 'Checking');
  assert.equal(rows.at(-1)[6], -30);
  assert(rows[6][0].includes('not an account balance'));
});
test('named categories retained unique identities when another slice grouped the remaining categories', () => {
  const records = Array.from({ length: 8 }, (_, i) =>
    tx('expense', 100 - i, '2026-12-01', i === 0 ? 'Other categories' : `Category ${i}`),
  );
  const m = budgetActivity(records);
  assert.equal(new Set(m.spending.map((c) => c.id)).size, 6);
  assert.equal(m.spending[0].id, 'category:Other categories');
  assert.equal(m.spending.at(-1).id, 'grouped:other');
});
