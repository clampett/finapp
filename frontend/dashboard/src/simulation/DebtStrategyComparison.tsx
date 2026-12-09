import { useCurrency } from '../common/CurrencyContext';

import { duration, type SimulationResult } from './simulation-types';
import { debtComparison } from './debt-comparison';

export function DebtStrategyComparison({
  result,
  strategy,
  onChange,
}: {
  result: SimulationResult;
  strategy: 'avalanche' | 'snowball';
  onChange: (strategy: 'avalanche' | 'snowball') => void;
}) {
  const { money } = useCurrency();
  const comparison = debtComparison(result);
  return (
    <section aria-label="Compare debt strategies" className="mb-5 space-y-3">
      <div className="grid grid-cols-2 gap-3 max-[500px]:grid-cols-1">
        {(['avalanche', 'snowball'] as const).map((kind) => {
          const summary = result.debt_summary?.[kind];
          if (!summary) return null;
          return (
            <button
              key={kind}
              type="button"
              aria-pressed={strategy === kind}
              aria-label={`View ${kind === 'avalanche' ? 'Avalanche' : 'Snowball'} repayment`}
              onClick={() => onChange(kind)}
              className={`rounded-xl border p-4 text-left cursor-pointer transition-colors ${strategy === kind ? 'border-mint bg-mint/10' : 'border-border bg-surface hover:bg-hover-bg'}`}
            >
              <span className="flex justify-between gap-2 text-sm font-semibold text-text">
                {kind === 'avalanche' ? 'Avalanche' : 'Snowball'}
                {strategy === kind && <span className="text-xs text-mint">Selected ✓</span>}
              </span>
              <span className="mt-1 block text-xs text-muted">
                {kind === 'avalanche' ? 'Highest APR first' : 'Smallest balance first'}
              </span>
              <span className="mt-3 block text-sm text-text">
                {summary.paid_off
                  ? `Debt-free in ${duration(summary.months!)}`
                  : `${money(summary.remaining_balance)} remaining`}
              </span>
              <span className="mt-1 block text-xs text-muted">
                {money(summary.total_interest)} interest · {money(summary.monthly_budget)}/month
                budget
              </span>
            </button>
          );
        })}
      </div>
      {comparison.identical && (
        <p
          role="status"
          className="m-0 rounded-lg border border-border bg-surface p-3 text-xs leading-relaxed text-muted"
        >
          {comparison.explanation}
        </p>
      )}
      <p role="status" className="m-0 text-xs text-mint">
        Showing {strategy === 'avalanche' ? 'Avalanche' : 'Snowball'} balances · both charts use the
        same month scale.
      </p>
    </section>
  );
}
