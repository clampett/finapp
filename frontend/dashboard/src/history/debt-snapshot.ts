import type { SimulationResult } from '../simulation/simulation-types';

// Validated deterministic debt schedules separately from wealth percentiles.
export function validDebtSnapshot(result: SimulationResult, years: number): boolean {
  const ids = Object.keys(result.debt_labels ?? {});
  if (
    !ids.length ||
    ids.length > 200 ||
    ids.some((id) => ['month', 'freed_cash_flow'].includes(id)) ||
    !['avalanche', 'snowball'].includes(String(result.inputs?.debt_strategy))
  )
    return false;
  return (['avalanche', 'snowball'] as const).every((strategy) => {
    const rows = result.debt?.[strategy],
      summary = result.debt_summary?.[strategy];
    if (
      !rows?.length ||
      rows.length > years * 12 + 1 ||
      !summary ||
      typeof summary.paid_off !== 'boolean'
    )
      return false;
    if (
      ![summary.total_interest, summary.monthly_budget, summary.remaining_balance].every(
        (n) => Number.isFinite(n) && n >= 0,
      )
    )
      return false;
    if (
      !rows.every(
        (row, index) =>
          row.month === index &&
          Number.isFinite(row.freed_cash_flow) &&
          ids.every((id) => Number.isFinite(row[id]) && row[id] >= 0),
      )
    )
      return false;
    const remaining = ids.reduce((sum, id) => sum + rows.at(-1)![id], 0);
    return (
      Math.abs(remaining - summary.remaining_balance) <= 0.01 * (ids.length + 1) &&
      (summary.paid_off
        ? summary.months === rows.at(-1)!.month &&
          remaining < 0.005 &&
          summary.remaining_balance < 0.005
        : summary.months === null && rows.length === years * 12 + 1 && remaining > 0)
    );
  });
}
