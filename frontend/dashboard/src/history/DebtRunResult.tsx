import { useCurrency, CurrencyCode } from '../common/CurrencyContext';
import { useState } from 'react';
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';

import { DebtStrategyComparison } from '../simulation/DebtStrategyComparison';
import { debtComparison } from '../simulation/debt-comparison';
import type { SimulationResult } from '../simulation/simulation-types';

export function DebtRunResult({ result }: { result: SimulationResult }) {
  const { dollars, currency } = useCurrency();
  const [strategy, setStrategy] = useState<'avalanche' | 'snowball'>(
    result.inputs?.debt_strategy === 'snowball' ? 'snowball' : 'avalanche',
  );
  const points = (result.debt?.[strategy] ?? []).map((row) => ({
    month: row.month,
    balance: Object.keys(result.debt_labels ?? {}).reduce((sum, id) => sum + row[id], 0),
  }));
  return (
    <>
      <p className="history-explainer">
        Original saved debt payoff results · nominal <CurrencyCode />. Saved strategy:{' '}
        {String(result.inputs?.debt_strategy)}. Switching the view below does not change the saved
        run.
      </p>
      <DebtStrategyComparison result={result} strategy={strategy} onChange={setStrategy} />
      <div className="history-chart" aria-label="Saved remaining debt by month">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={points}>
            <CartesianGrid strokeDasharray="3 5" stroke="var(--color-border)" />
            <XAxis
              dataKey="month"
              type="number"
              domain={[0, debtComparison(result).months]}
              tickFormatter={(v) => `${v} mo`}
            />
            <YAxis tickFormatter={(v) => dollars(v)} width={85} />
            <Tooltip formatter={(v) => dollars(Number(v))} />
            <Line
              dataKey="balance"
              name={`Remaining debt (${currency})`}
              stroke="var(--color-primary)"
              dot={false}
              isAnimationActive={false}
            />
          </LineChart>
        </ResponsiveContainer>
      </div>
    </>
  );
}
