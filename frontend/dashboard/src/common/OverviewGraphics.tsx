import { useCurrency, CurrencyCode } from './CurrencyContext';

import type { overviewInsights } from './overview-insights';
type Model = ReturnType<typeof overviewInsights>;

// Drew the signed assets-minus-liabilities bridge, retaining negative net worth below zero.
export function BalanceBridge({ model }: { model: Model }) {
  const { dollars, money } = useCurrency();
  const { t } = model,
    max = Math.max(1, t.assets, t.netWorth),
    min = Math.min(0, t.netWorth);
  const y = (v: number) => 28 + ((max - v) / (max - min)) * 168;
  const steps = [
    { name: 'Assets', start: 0, end: t.assets, value: t.assets, color: 'var(--color-mint)' },
    {
      name: 'What you owe',
      start: t.assets,
      end: t.netWorth,
      value: -t.debt,
      color: 'var(--color-coral)',
    },
    {
      name: 'Net worth',
      start: 0,
      end: t.netWorth,
      value: t.netWorth,
      color: t.netWorth < 0 ? 'var(--color-coral)' : 'var(--ui-paint-60a5fa)',
    },
  ];
  return (
    <article className="ov-panel ov-reveal">
      <div className="ov-panel-heading">
        <div>
          <p className="ov-eyebrow">BALANCE SHEET</p>
          <h3>What you own and owe</h3>
          <p>What you own minus what you owe equals net worth.</p>
        </div>
        <span className="ov-chip">
          Balance sheet · <CurrencyCode />
        </span>
      </div>
      <div className="ov-chart-scroll" tabIndex={0} aria-label="Scrollable balance sheet chart">
        <svg
          viewBox="0 0 560 260"
          className="ov-bridge"
          role="img"
          aria-label={`Assets ${dollars(t.assets)} minus debt ${dollars(t.debt)} equals net worth ${dollars(t.netWorth)}`}
        >
          <line x1="32" x2="540" y1={y(0)} y2={y(0)} className="ov-grid-line" />
          <text x="32" y={y(0) - 7} className="ov-svg-hint">
            {money(0)}
          </text>
          {steps.map((s, i) => (
            <g key={s.name}>
              <rect
                className="ov-bridge-bar"
                x={76 + i * 162}
                y={Math.min(y(s.start), y(s.end))}
                width="90"
                height={Math.max(2, Math.abs(y(s.start) - y(s.end)))}
                rx="9"
                fill={s.color}
                opacity=".85"
              />
              <text
                x={121 + i * 162}
                y={Math.max(16, Math.min(y(s.start), y(s.end)) - 10)}
                textAnchor="middle"
                className="ov-svg-value"
              >
                {money(s.value, true)}
              </text>
              <text x={121 + i * 162} y="234" textAnchor="middle" className="ov-svg-label">
                {s.name}
              </text>
              <title>
                {s.name}: {dollars(s.value)}
              </title>
              {i === 0 && (
                <line
                  x1="166"
                  x2="238"
                  y1={y(t.assets)}
                  y2={y(t.assets)}
                  className="ov-grid-line"
                />
              )}
            </g>
          ))}
        </svg>
      </div>
      <p className="ov-note">
        What you owe includes loans and overdrawn cash accounts. Balances are separate from monthly
        income and payments.
      </p>
    </article>
  );
}

// Compared required monthly costs with take-home pay without turning the ratio into a financial health score.
export function BudgetCompass({ model }: { model: Model }) {
  const { dollars } = useCurrency();
  const ratio = model.coverage,
    length = Math.PI * 83;
  return (
    <article className="ov-panel ov-reveal">
      <div className="ov-panel-heading">
        <div>
          <p className="ov-eyebrow">MONTHLY COMMITMENTS</p>
          <h3>Income and commitments</h3>
          <p>Required living costs and loan payments versus take-home pay.</p>
        </div>
      </div>
      <div className="ov-compass-layout">
        <svg
          className="ov-compass"
          viewBox="0 0 230 148"
          role="img"
          aria-label={`${dollars(model.commitments)} required costs out of ${dollars(model.t.takeHome)} take-home pay; ${ratio === null ? 'no income ratio available' : `${(ratio * 100).toFixed(1)} percent committed`}`}
        >
          <path
            d="M32 110 A83 83 0 0 1 198 110"
            fill="none"
            stroke="var(--color-border)"
            strokeWidth="17"
            strokeLinecap="round"
          />
          <path
            className="ov-compass-arc"
            d="M32 110 A83 83 0 0 1 198 110"
            fill="none"
            stroke={ratio !== null && ratio > 1 ? 'var(--color-coral)' : 'var(--ui-paint-fbbf24)'}
            strokeWidth="17"
            strokeLinecap="round"
            strokeDasharray={`${Math.min(1, ratio ?? 0) * length} ${length}`}
          />
          <text x="115" y="92" textAnchor="middle" className="ov-compass-value">
            {ratio === null ? '—' : `${(ratio * 100).toFixed(1)}%`}
          </text>
          <text x="115" y="115" textAnchor="middle" className="ov-svg-hint">
            {ratio === null ? 'No take-home income' : 'of take-home committed'}
          </text>
        </svg>
        <dl className="ov-month-equation">
          <div>
            <dt>Take-home pay</dt>
            <dd>{dollars(model.t.takeHome)}</dd>
          </div>
          <div>
            <dt>Required costs</dt>
            <dd>−{dollars(model.commitments)}</dd>
          </div>
          <div>
            <dt>{model.t.surplus < 0 ? 'Funding gap' : 'After bills'}</dt>
            <dd className={model.t.surplus < 0 ? 'ov-coral' : 'ov-mint'}>
              {dollars(Math.abs(model.t.surplus))}
            </dd>
          </div>
        </dl>
      </div>
      <p className="ov-note">
        The arc stops at 100%; the label shows the full ratio. Savings and investing transfers come
        after these costs.
      </p>
    </article>
  );
}
