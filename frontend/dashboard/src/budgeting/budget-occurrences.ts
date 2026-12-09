import { localBudgetDate, recurringError, validBudgetDate } from './budget-validation';
import type { RecurringTransaction, Transaction } from './types';

// Advanced calendar months against the original schedule day, retaining January 31 across February.
function nextDate(rule: RecurringTransaction, due: string) {
  const date = new Date(`${due}T12:00:00Z`);
  const count = rule.intervalCount;
  const days: Partial<Record<RecurringTransaction['frequency'], number>> = {
    daily: 1,
    weekly: 7,
    biweekly: 14,
  };
  const periods: Partial<Record<RecurringTransaction['frequency'], number>> = {
    monthly: 1,
    quarterly: 3,
    yearly: 12,
  };
  if (['daily', 'weekly', 'biweekly'].includes(rule.frequency)) {
    date.setUTCDate(date.getUTCDate() + count * (days[rule.frequency] ?? 1));
    return date.toISOString().slice(0, 10);
  }
  const months = count * (periods[rule.frequency] ?? 1);
  const day = Number(rule.startDate.slice(-2));
  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth() + months);
  const last = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
  date.setUTCDate(Math.min(day, last));
  return date.toISOString().slice(0, 10);
}

// Prepared one bounded, idempotent demo batch before any storage or graph mutation occurred.
export function generateDemoOccurrences(
  rules: RecurringTransaction[],
  transactions: Transaction[],
  today = localBudgetDate(),
) {
  if (!validBudgetDate(today)) throw new Error('Invalid generation date.');
  const added: Transaction[] = [];
  const keys = new Set(transactions.map((t) => t.notes ?? ''));
  let id = Math.max(0, ...transactions.map((t) => t.id ?? 0));
  let inspected = 0;
  const recurring = rules.map((rule) => {
    if (!rule.isActive) return rule;
    if (rule.endDate && rule.nextDueDate > rule.endDate) return { ...rule, isActive: false };
    const error = recurringError(rule);
    if (error) throw new Error(`${rule.description}: ${error}`);
    if (!rule.id) throw new Error('Save the recurring rule before generating occurrences.');
    let due = rule.nextDueDate;
    while (due <= today && (!rule.endDate || due <= rule.endDate)) {
      // Bounded catch-up work even when an old schedule pointed at already-recorded dates.
      if (++inspected > 5000)
        throw new Error(
          'Too many schedule dates to inspect. Update the next due dates before generating.',
        );
      const key = `[recurring-id:${rule.id}][due:${due}]`;
      if (!keys.has(key)) {
        if (added.length >= 500)
          throw new Error(
            'More than 500 occurrences are due. Adjust the next due dates before generating.',
          );
        added.push({
          id: ++id,
          kind: rule.kind,
          description: rule.description,
          amount: rule.amount,
          accountId: rule.accountId,
          accountName: rule.accountName,
          categoryId: rule.categoryId,
          categoryName: rule.categoryName,
          transactionDate: due,
          notes: key,
        });
        keys.add(key);
      }
      due = nextDate(rule, due);
    }
    return { ...rule, nextDueDate: due, isActive: !rule.endDate || due <= rule.endDate };
  });
  return { added, transactions: [...added, ...transactions], recurring };
}
