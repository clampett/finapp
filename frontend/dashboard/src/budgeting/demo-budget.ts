import type { Transaction } from './types';
import { localBudgetDate } from './budget-validation';

// Shared the initial demo ledger with read-only workspace search before Budgeting had first been opened.
export function initialDemoTransactions(): Transaction[] {
  return [
    ['Grocery Trip - Trader Joe’s', 'Groceries', 112.5, 'Weekly groceries'],
    ['Coffee Shop', 'Food & Dining', 6.75, 'Morning coffee'],
    ['Gas Station', 'Transportation', 45, 'Fuel'],
    ['Dinner with Friends', 'Food & Dining', 68.2, 'Weekend dining out'],
    ['Target Home Supplies', 'Household', 38.45, 'Cleaning supplies'],
  ].map(([description, categoryName, amount, notes], i) => ({
    id: i + 1,
    kind: 'expense',
    accountName: 'Checking',
    categoryName: String(categoryName),
    description: String(description),
    amount: Number(amount),
    transactionDate: localBudgetDate(),
    notes: String(notes),
  }));
}
