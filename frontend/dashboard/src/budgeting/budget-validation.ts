import type { Transaction, RecurringTransaction } from './types';

// Validated calendar dates without accepting rollover dates such as February 31.
export function validBudgetDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T12:00:00Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

// Bounded money before serialization could turn a nonfinite amount into JSON null.
export function validBudgetAmount(value: number, zero = false) {
  return Number.isFinite(value) && value >= (zero ? 0 : 0.01) && value <= 1e9;
}

export function transactionError(draft: Transaction) {
  if (!draft.description.trim() || draft.description.trim().length > 255)
    return 'Enter a description of 1–255 characters.';
  if (!['income', 'expense'].includes(draft.kind)) return 'Choose income or expense.';
  if (!validBudgetAmount(draft.amount))
    return 'Enter a finite amount from $0.01 to $1,000,000,000.';
  if (Math.abs(draft.amount * 100 - Math.round(draft.amount * 100)) > 0.000001)
    return 'Use at most two decimal places for a ledger amount.';
  if (!validBudgetDate(draft.transactionDate || draft.date || ''))
    return 'Enter a valid transaction date.';
  return '';
}

export function recurringError(draft: RecurringTransaction) {
  const error = transactionError({ ...draft, transactionDate: draft.startDate });
  if (error) return error;
  if (!['daily', 'weekly', 'biweekly', 'monthly', 'quarterly', 'yearly'].includes(draft.frequency))
    return 'Choose a supported frequency.';
  if (
    !Number.isInteger(draft.intervalCount) ||
    draft.intervalCount < 1 ||
    draft.intervalCount > 365
  )
    return 'Repeat every 1–365 intervals.';
  if (!validBudgetDate(draft.nextDueDate) || draft.nextDueDate < draft.startDate)
    return 'The next due date must be on or after the start date.';
  if (
    draft.endDate &&
    (!validBudgetDate(draft.endDate) ||
      draft.endDate < draft.startDate ||
      (draft.isActive && draft.nextDueDate > draft.endDate))
  )
    return 'The end date must include the start and next due dates.';
  return '';
}

// Used the local calendar for ledger reporting rather than changing dates at UTC midnight.
export function localBudgetDate(date = new Date()) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

export function budgetMonth(date = new Date()) {
  return {
    start: localBudgetDate(new Date(date.getFullYear(), date.getMonth(), 1)),
    end: localBudgetDate(new Date(date.getFullYear(), date.getMonth() + 1, 0)),
  };
}
