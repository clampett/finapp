import type { SimulationResult } from './simulation-types';

// Compared monthly balances as well as headline totals so identical summaries did not hide different repayment paths.
export function debtComparison(result: SimulationResult) {
  const avalanche = result.debt?.avalanche ?? [];
  const snowball = result.debt?.snowball ?? [];
  const months = Math.max(1, avalanche.at(-1)?.month ?? 0, snowball.at(-1)?.month ?? 0);
  const ids = Object.keys(result.debt_labels ?? {});
  const identical = Array.from({ length: months + 1 }, (_, month) => month).every((month) =>
    ids.every(
      (id) => Math.abs((avalanche[month]?.[id] ?? 0) - (snowball[month]?.[id] ?? 0)) < 0.005,
    ),
  );
  let explanation = '';
  if (identical) {
    explanation =
      ids.length === 1
        ? 'Only one debt is selected, so Avalanche and Snowball have the same repayment path.'
        : result.debt_summary?.avalanche.paid_off && months <= 1
          ? 'Your monthly budget pays off all selected debts in the first month, so both strategies match.'
          : 'Both strategies produce the same monthly balances with this selection and payment budget. Priorities only change results when extra money can be directed to different debts.';
  }
  return { months, identical, explanation };
}
