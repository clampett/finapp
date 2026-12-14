import { assumptionsFor, recurringToMonthlyAmount, type GraphData } from '../common/finance';
import { planGraph } from '../workspace/cash-flow-groups';
import type { Transaction } from './types';
import { localBudgetDate } from './budget-validation';

// Shared the initial demo ledger with read-only workspace search before Budgeting had first been opened.
export function initialDemoTransactions(graph?: GraphData): Transaction[] {
  const expenses: Transaction[] = [
    ['Grocery Trip - Trader Joe’s', 'Groceries', 112.5, 'Weekly groceries'],
    ['Coffee Shop', 'Food & Dining', 6.75, 'Morning coffee'],
    ['Gas Station', 'Transportation', 45, 'Fuel'],
    ['Dinner with Friends', 'Food & Dining', 68.2, 'Weekend dining out'],
    ['Target Home Supplies', 'Household', 38.45, 'Cleaning supplies'],
  ].map(([description, categoryName, amount, notes], i) => ({
    id: i + 1,
    balanceApplied: false,
    kind: 'expense',
    accountName: 'Checking',
    categoryName: String(categoryName),
    description: String(description),
    amount: Number(amount),
    transactionDate: `2026-12-${String(10 + i).padStart(2, '0')}`,
    notes: String(notes),
  }));
  if (!graph) return expenses;
  const plan = planGraph(graph);
  const settings = assumptionsFor(plan);
  const taxFactor = settings.incomeBasis === 'gross' ? 1 - settings.taxRate / 100 : 1;
  // Added labeled sample receipts without treating forecasts or transfers as recorded cash.
  const income = plan.nodes
    .filter((node) => node.nodeType === 'INCOME' && !node.disabled && !node.archived)
    .flatMap((node) => {
      const amount =
        Math.round(
          recurringToMonthlyAmount(node.amountOrBalance, node.frequency, node.intervalCount) *
            taxFactor *
            100,
        ) / 100;
      if (!Number.isFinite(amount) || amount <= 0) return [];
      const destination = plan.edges.find((edge) => edge.sourceNodeId === node.id);
      const account = plan.nodes.find(
        (candidate) =>
          candidate.id === destination?.targetNodeId &&
          !candidate.disabled &&
          ['CHECKING', 'SAVINGS'].includes(candidate.nodeType),
      );
      return [
        {
          kind: 'income' as const,
          balanceApplied: false,
          accountName: account?.name || 'Checking',
          categoryName: 'Income',
          description: `Sample income — ${node.name}`,
          amount,
          transactionDate: localBudgetDate(),
          notes:
            'Illustrative monthly take-home receipt for this demo. Not a bank transaction. The scenario tax estimate was applied when income was entered as gross pay.',
        },
      ];
    })
    .map((transaction, index) => ({ ...transaction, id: expenses.length + index + 1 }));
  return [...expenses, ...income];
}

// Upgraded only the untouched expense-only starter ledger; preserved empty and edited ledgers.
export function resolveDemoTransactions(
  saved: Transaction[] | null,
  graph: GraphData,
  upgradeLegacy = true,
): Transaction[] {
  if (saved === null) return initialDemoTransactions(graph);
  if (!upgradeLegacy) return saved;
  const original = initialDemoTransactions();
  const untouched =
    saved.length === original.length &&
    original.every((row) =>
      saved.some(
        (candidate) =>
          candidate.id === row.id &&
          candidate.kind === row.kind &&
          candidate.description === row.description &&
          candidate.amount === row.amount &&
          candidate.accountName === row.accountName &&
          candidate.categoryName === row.categoryName &&
          candidate.notes === row.notes,
      ),
    );
  if (!untouched) return saved;
  return [
    ...saved.map((row) => ({ ...row, balanceApplied: false })),
    ...initialDemoTransactions(graph).filter((row) => row.kind === 'income'),
  ];
}

// Refreshed only original sample entries for the December 17 classroom presentation.
export function presentationDemoLedger(rows: Transaction[]): Transaction[] {
  const original = initialDemoTransactions();
  return rows.map((row) => {
    const sample = original.find(
      (candidate) =>
        candidate.id === row.id &&
        candidate.description === row.description &&
        candidate.amount === row.amount &&
        candidate.notes === row.notes,
    );
    return sample ? { ...row, transactionDate: sample.transactionDate } : row;
  });
}

// Scheduled future examples separately from recorded activity, without generating cash early.
export function presentationDemoSchedules(
  rows: import('./types').RecurringTransaction[],
  graph: GraphData,
  today = localBudgetDate(),
) {
  const base = today > '2026-12-17' ? today : '2026-12-17';
  const dateAt = (offset: number) => {
    const date = new Date(`${base}T12:00:00`);
    date.setDate(date.getDate() + offset);
    return localBudgetDate(date);
  };
  const updated = rows.map((row, index) =>
    row.notes?.includes('[node-id:') && row.startDate === row.nextDueDate
      ? { ...row, startDate: dateAt(index + 1), nextDueDate: dateAt(index + 1) }
      : row,
  );
  const cash =
    graph.nodes.find((node) => node.nodeType === 'CHECKING' && !node.archived)?.name || 'Checking';
  let id = Math.max(0, ...rows.map((row) => row.id ?? 0));
  for (const [index, [description, amount, categoryName]] of (
    [
      ['Internet service', 65, 'Utilities'],
      ['Auto insurance', 120, 'Insurance'],
      ['Weekly groceries', 135, 'Groceries'],
      ['Mobile phone', 55, 'Utilities'],
    ] as const
  ).entries()) {
    if (updated.some((row) => row.description === description)) continue;
    updated.push({
      id: ++id,
      kind: 'expense',
      accountName: cash,
      categoryName,
      description,
      amount,
      frequency: index === 2 ? 'weekly' : 'monthly',
      intervalCount: 1,
      startDate: dateAt(index + 3),
      nextDueDate: dateAt(index + 3),
      isActive: true,
      notes: '[demo-presentation] Illustrative upcoming payment; not recorded until generated.',
    });
  }
  return updated;
}
