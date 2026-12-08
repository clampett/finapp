import type { Transaction, RecurringTransaction } from './types';
import { validBudgetDate } from './budget-validation';
import type { CsvRows } from '../common/csv-export';

export const spendingColors = [
  'var(--ui-paint-fbbf24)',
  'var(--ui-paint-60a5fa)',
  'var(--ui-paint-22d3ee)',
  'var(--ui-paint-fb7185)',
  'var(--color-mint)',
  'var(--ui-paint-a78bfa)',
];

// Aggregated only recorded ledger amounts, in cents, without treating balances or templates as transactions.
export function budgetActivity(transactions: Transaction[]) {
  const days = new Map<string, { income: number; expense: number; count: number }>();
  const categories = new Map<string, number>();
  let income = 0,
    expense = 0,
    undated = 0,
    invalid = 0;
  for (const tx of transactions) {
    if (
      !Number.isFinite(Number(tx.amount)) ||
      Number(tx.amount) < 0 ||
      !['income', 'expense'].includes(tx.kind)
    ) {
      invalid++;
      continue;
    }
    const cents = Math.round(Number(tx.amount) * 100);
    if (tx.kind === 'income') income += cents;
    else {
      expense += cents;
      const category = tx.categoryName?.trim() || 'Uncategorized';
      categories.set(category, (categories.get(category) ?? 0) + cents);
    }
    const date = (tx.transactionDate || tx.date || '').slice(0, 10);
    if (!validBudgetDate(date)) {
      undated++;
      continue;
    }
    const day = days.get(date) ?? { income: 0, expense: 0, count: 0 };
    day[tx.kind] += cents;
    day.count++;
    days.set(date, day);
  }
  const sorted = [...days].sort(([a], [b]) => a.localeCompare(b));
  // Bounded SVG detail to 24 chronological buckets while preserving every cent and dated record.
  const size = Math.max(1, Math.ceil(sorted.length / 24));
  const buckets: {
    start: string;
    end: string;
    income: number;
    expense: number;
    net: number;
    cumulative: number;
    count: number;
  }[] = [];
  let cumulative = 0;
  for (let i = 0; i < sorted.length; i += size) {
    const group = sorted.slice(i, i + size);
    const earned = group.reduce((s, [, d]) => s + d.income, 0);
    const spent = group.reduce((s, [, d]) => s + d.expense, 0);
    cumulative += earned - spent;
    buckets.push({
      start: group[0][0],
      end: group[group.length - 1][0],
      income: earned / 100,
      expense: spent / 100,
      net: (earned - spent) / 100,
      cumulative: cumulative / 100,
      count: group.reduce((s, [, d]) => s + d.count, 0),
    });
  }
  const ranked = [...categories].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  const spending = ranked.slice(0, 5).map(([name, cents], i) => ({
    id: `category:${name}`,
    name,
    value: cents / 100,
    color: spendingColors[i],
  }));
  if (ranked.length > 5)
    spending.push({
      id: 'grouped:other',
      name: 'Other categories',
      value: ranked.slice(5).reduce((s, [, cents]) => s + cents, 0) / 100,
      color: spendingColors[5],
    });
  return {
    income: income / 100,
    expense: expense / 100,
    net: (income - expense) / 100,
    count: transactions.length,
    spending,
    buckets,
    undated,
    invalid,
  };
}

// Listed each template's next saved due date once, without inventing generated occurrences or moving money.
export function nextBudgetItems(rules: RecurringTransaction[], today: string) {
  return rules
    .filter(
      (r) =>
        r.isActive && validBudgetDate(r.nextDueDate) && (!r.endDate || r.nextDueDate <= r.endDate),
    )
    .sort((a, b) => a.nextDueDate.localeCompare(b.nextDueDate) || (a.id ?? 0) - (b.id ?? 0))
    .map((r) => ({ ...r, overdue: r.nextDueDate < today, dueToday: r.nextDueDate === today }));
}

// Exported the exact filtered ledger behind the charts, with explicit period boundaries and no estimated balances.
export function budgetActivityCsv(
  transactions: Transaction[],
  start: string,
  end: string,
  search: string,
): CsvRows {
  const activity = budgetActivity(transactions);
  return [
    ['FinApp recorded budget activity'],
    ['From', start || 'All dates', 'To', end || 'All dates'],
    ['Search', search],
    ['Recorded income (USD)', activity.income],
    ['Recorded expenses (USD)', activity.expense],
    ['Net recorded movement (USD)', activity.net],
    ['Recorded activity only. Net movement is not an account balance or a forecast.'],
    [],
    [
      'Date',
      'Kind',
      'Description',
      'Account',
      'Category',
      'Amount (USD)',
      'Signed movement (USD)',
      'Notes',
    ],
    ...transactions.map((t) => [
      t.transactionDate || t.date || '',
      t.kind,
      t.description,
      t.accountName || '',
      t.categoryName || '',
      t.amount,
      t.kind === 'income' ? t.amount : -t.amount,
      t.notes || '',
    ]),
  ];
}
