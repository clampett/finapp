import { useCurrency } from './CurrencyContext';
import type { RunSummary } from '../history/run-store';

// Traced actual asset components into net worth and separated loans/overdrafts from monthly spending.
export function BalanceEquation({
  assets,
  liabilities,
  investments = 0,
  property = 0,
}: {
  assets: number;
  liabilities: number;
  investments?: number;
  property?: number;
}) {
  const { money, dollars } = useCurrency();
  const net = assets - liabilities;
  const components = [
    {
      name: 'Cash & savings',
      value: Math.max(0, assets - investments - property),
      tone: 'mint',
      icon: '▤',
    },
    { name: 'Investments', value: investments, tone: 'blue', icon: '↗' },
    { name: 'Property & valuables', value: property, tone: 'violet', icon: '⌂' },
  ];
  return (
    <div
      className="balance-equation wealth-map"
      data-workspace-animation="balance"
      aria-label={`What you own ${dollars(assets)}, less what you owe ${dollars(liabilities)}, leaves net worth ${dollars(net)}`}
    >
      <div className="wealth-owned-heading">
        <span>What you own</span>
        <strong>{money(assets, true)}</strong>
      </div>
      <div className="wealth-aggregation">
        <div className="wealth-sources">
          {components.map((item, i) => (
            <div
              className={`wealth-source equation-value equation-${item.tone}`}
              key={item.name}
              style={{ animationDelay: `${i * 1.6}s` }}
            >
              <span className="wealth-source-icon" aria-hidden="true">
                {item.icon}
              </span>
              <div>
                <span>{item.name}</span>
                <strong title={dollars(item.value)}>{money(item.value, true)}</strong>
              </div>
              <div className="wealth-source-bar">
                <i
                  style={{
                    width: `${assets > 0 ? Math.max(0, Math.min(100, (item.value / assets) * 100)) : 0}%`,
                  }}
                />
              </div>
            </div>
          ))}
        </div>
        <svg
          className="wealth-branches"
          viewBox="0 0 90 210"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          {['M0 32 C45 32 40 105 90 105', 'M0 105 H90', 'M0 178 C45 178 40 105 90 105'].map(
            (d, i) => (
              <g key={d}>
                <path d={d} className="wealth-branch-base" />
                {components[i].value > 0 && (
                  <path
                    d={d}
                    className={`wealth-branch-active wealth-${components[i].tone}`}
                    style={{ animationDelay: `${i * 0.8}s` }}
                  />
                )}
              </g>
            ),
          )}
        </svg>
        <div className={`wealth-net equation-value equation-${net < 0 ? 'coral' : 'blue'}`}>
          <span>Net worth</span>
          <strong title={dollars(net)}>{money(net, true)}</strong>
          <small>
            {net < 0
              ? 'You owe more than you own'
              : net === 0
                ? 'Assets and debt are balanced'
                : 'What remains after debt'}
          </small>
        </div>
      </div>
      <div className="wealth-owed">
        <span className="wealth-owed-icon" aria-hidden="true">
          −
        </span>
        <div>
          <span>What you owe</span>
          <small>Loans & overdrawn accounts</small>
        </div>
        <strong title={dollars(liabilities)}>{money(liabilities, true)}</strong>
      </div>
      <p className="wealth-explanation">
        Net worth is what you own after subtracting what you owe.
      </p>
    </div>
  );
}

// Connected recorded inflows and outflows to a ledger; omitted flow motion where the corresponding amount was zero.
export function LedgerActivity({
  income,
  expense,
  count,
  period = 'Selected records',
}: {
  income: number;
  expense: number;
  count: number;
  period?: string;
}) {
  const { dollars } = useCurrency();
  return (
    <div
      className="ledger-activity"
      data-workspace-animation="ledger"
      aria-label={`${period}: ${count} entries, income ${dollars(income)}, expenses ${dollars(expense)}`}
    >
      <div className="ledger-heading">
        <span>{period}</span>
        <strong>
          {count} {count === 1 ? 'entry' : 'entries'}
        </strong>
      </div>
      <div className="ledger-route">
        <div className="ledger-total ledger-income">
          <span>Income</span>
          <strong>{dollars(income)}</strong>
        </div>
        <svg viewBox="0 0 100 42" aria-hidden="true">
          <path d="M3 21 H97" className="ledger-line" />
          {income > 0 && <path d="M3 21 H97" className="ledger-packet ledger-in-packet" />}
          <path d="m87 13 10 8-10 8" className="ledger-arrow" />
        </svg>
        <div className="ledger-receipt" aria-hidden="true">
          <i />
          <i />
          <i />
          <i />
        </div>
        <svg viewBox="0 0 100 42" aria-hidden="true">
          <path d="M3 21 H97" className="ledger-line" />
          {expense > 0 && <path d="M3 21 H97" className="ledger-packet ledger-out-packet" />}
          <path d="m87 13 10 8-10 8" className="ledger-arrow" />
        </svg>
        <div className="ledger-total ledger-expense">
          <span>Expenses</span>
          <strong>{dollars(expense)}</strong>
        </div>
      </div>
      <div className="ledger-net">
        <span>Income − expenses</span>
        <strong className={income >= expense ? 'text-mint' : 'text-coral'}>
          {dollars(income - expense)}
        </strong>
      </div>
    </div>
  );
}

// Summarized current monthly allocations without presenting balances as transaction history.
export function MonthlyPlanMotion({
  income,
  bills,
  saved,
}: {
  income: number;
  bills: number;
  saved: number;
}) {
  const { dollars } = useCurrency();
  const denominator = Math.max(1, income, bills + saved);
  return (
    <div className="monthly-plan-motion" data-workspace-animation="monthly-plan">
      <span>Monthly allocation</span>
      {[
        { label: 'Take-home', amount: income, tone: 'mint' },
        { label: 'Bills & loans', amount: bills, tone: 'coral' },
        { label: 'Saving & investing', amount: saved, tone: 'blue' },
      ].map((row, index) => (
        <div className={`plan-motion-row equation-${row.tone}`} key={row.label}>
          <span>{row.label}</span>
          <strong>{dollars(row.amount)}</strong>
          <div>
            <i
              className={row.amount > 0 ? 'plan-motion-fill' : ''}
              style={{
                width: `${Math.min(100, (row.amount / denominator) * 100)}%`,
                animationDelay: `${index * 1.2}s`,
              }}
            />
          </div>
        </div>
      ))}
    </div>
  );
}

// Displayed real saved-run metadata in an animated archive stack; showed an honest empty state before any run was saved.
export function SavedRunStack({ items }: { items: RunSummary[] }) {
  const names = { monte_carlo: 'Monte Carlo', markov: 'Markov regimes', debt: 'Debt payoff' };
  return (
    <div
      className="saved-run-stack"
      data-workspace-animation="history"
      aria-label="Saved runs on this page"
    >
      <span>Saved runs on this page</span>
      {items.length ? (
        items.slice(0, 3).map((run, index) => (
          <div
            className="saved-run-preview"
            key={run.id}
            style={{ animationDelay: `${index * 1.4}s` }}
          >
            <i aria-hidden="true">✓</i>
            <div>
              <strong title={run.title}>{run.title}</strong>
              <small>
                {names[run.kind]} · {run.years} {run.years === 1 ? 'year' : 'years'}
              </small>
            </div>
          </div>
        ))
      ) : (
        <p>No saved runs on this page</p>
      )}
    </div>
  );
}
