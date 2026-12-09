import { useCurrency } from '../common/CurrencyContext';
import { useId } from 'react';

import { type cashFlowModel } from './cash-flow-model';

type Model = ReturnType<typeof cashFlowModel>;

// Animated real plan routes with CSS so motion started immediately and respected pause/reduced-motion settings.
export function MoneyRiver({
  model,
  multiplier,
  selected,
}: {
  model: Model;
  multiplier: number;
  selected: string | null;
}) {
  const { money } = useCurrency();
  const id = useId().replace(/[^a-z0-9]/gi, '');
  const amount = (value: number) => money(value * multiplier, Math.abs(value * multiplier) >= 1e6);
  const source = model.budget.income;
  const width = (value: number) =>
    Math.max(2, Math.min(26, (value / Math.max(1, model.allocationTotal, source)) * 34));
  const path = (key: string, d: string, value: number, color: string) => (
    <g key={key} opacity={selected && selected !== key ? 0.28 : 1}>
      <path d={d} fill="none" stroke={color} strokeWidth={width(value)} opacity=".2" />
      {value > 0 && (
        <path
          className="cf-river-current"
          d={d}
          fill="none"
          stroke={color}
          strokeWidth="2.5"
          strokeDasharray="2 22"
          strokeLinecap="round"
        />
      )}
    </g>
  );
  return (
    <div className="cf-chart-scroll" tabIndex={0} aria-label="Scrollable money flow diagram">
      <svg
        className="cf-river"
        viewBox="0 0 1000 460"
        role="img"
        aria-labelledby={`${id}-title ${id}-desc`}
      >
        <title id={`${id}-title`}>Income and allocation</title>
        <desc id={`${id}-desc`}>
          Entered income {amount(source)}, estimated tax {amount(model.budget.taxes)}, take-home pay{' '}
          {amount(model.budget.takeHome)}.{' '}
          {model.allocations.map((item) => `${item.label}: ${amount(item.value)}`).join('. ')}.
          Funding gap {amount(model.shortfall)}. Lines emphasize routes; exact values appear on
          every destination.
        </desc>
        {path(
          'income',
          'M192 225 C270 225 280 218 365 218',
          model.budget.takeHome,
          'var(--color-mint)',
        )}
        {path(
          'tax',
          'M192 210 C275 210 272 66 365 66',
          model.budget.taxes,
          'var(--ui-paint-a78bfa)',
        )}
        {model.allocations.map((item, index) =>
          path(
            item.key,
            `M555 218 C650 218 652 ${51 + index * 88} 785 ${51 + index * 88}`,
            item.value,
            item.color,
          ),
        )}
        {model.shortfall > 0 &&
          path(
            'gap',
            'M460 352 C460 306 460 308 460 260',
            model.shortfall,
            'var(--ui-paint-fb7185)',
          )}
        <g transform="translate(12 175)">
          <rect width="180" height="98" rx="18" className="cf-svg-panel" />
          <circle cx="22" cy="24" r="4" fill="var(--color-mint)" />
          <text x="36" y="29" className="cf-svg-label">
            {model.settings.incomeBasis === 'gross' ? 'Gross income' : 'Entered take-home'}
          </text>
          <text x="20" y="63" className="cf-svg-value">
            {amount(source)}
          </text>
          <text x="20" y="83" className="cf-svg-hint">
            {multiplier === 1 ? 'per month' : 'annualized'}
          </text>
        </g>
        <g transform="translate(365 36)">
          <rect width="190" height="60" rx="13" className="cf-svg-panel" />
          <text x="16" y="24" className="cf-svg-label">
            Estimated tax
          </text>
          <text x="16" y="46" className="cf-svg-mid">
            {amount(model.budget.taxes)}
          </text>
        </g>
        <g transform="translate(365 172)">
          <rect width="190" height="92" rx="18" className="cf-svg-panel cf-svg-center" />
          <text x="18" y="27" className="cf-svg-label">
            Take-home pay
          </text>
          <text x="18" y="58" className="cf-svg-value">
            {amount(model.budget.takeHome)}
          </text>
          <text x="18" y="78" className="cf-svg-hint">
            Your available income
          </text>
        </g>
        {model.shortfall > 0 && (
          <g transform="translate(365 352)">
            <rect width="190" height="65" rx="13" className="cf-svg-panel" />
            <text x="16" y="25" className="cf-svg-label">
              Additional funding needed
            </text>
            <text x="16" y="49" className="cf-svg-mid" fill="var(--color-coral)">
              {amount(model.shortfall)}
            </text>
          </g>
        )}
        {model.allocations.map((item, index) => (
          <g
            key={item.key}
            transform={`translate(785 ${16 + index * 88})`}
            opacity={selected && selected !== item.key ? 0.45 : 1}
          >
            <rect width="200" height="70" rx="14" className="cf-svg-panel" />
            <rect width="3" height="34" x="0" y="18" rx="1.5" fill={item.color} />
            <text x="16" y="27" className="cf-svg-label">
              {item.label}
            </text>
            <text x="16" y="53" className="cf-svg-mid">
              {amount(item.value)}
            </text>
          </g>
        ))}
      </svg>
    </div>
  );
}

// Reconciled every donut segment against the allocation total, including unfunded commitments in a deficit.
export function AllocationRing({ model, multiplier }: { model: Model; multiplier: number }) {
  const { dollars, money } = useCurrency();
  const radius = 80,
    circumference = 2 * Math.PI * radius;
  const segments = model.allocations.filter((item) => item.value > 0);
  return (
    <svg
      viewBox="0 0 240 240"
      className="cf-ring"
      role="img"
      aria-label={`Allocation total ${dollars(model.allocationTotal * multiplier)}; ${model.allocations.map((item) => `${item.label} ${dollars(item.value * multiplier)}`).join(', ')}`}
    >
      <circle
        cx="120"
        cy="120"
        r={radius}
        fill="none"
        stroke="var(--color-border)"
        strokeWidth="22"
      />
      {segments.map((item, index) => {
        const length = (item.value / model.allocationTotal) * circumference;
        const start = segments
          .slice(0, index)
          .reduce(
            (sum, segment) => sum + (segment.value / model.allocationTotal) * circumference,
            0,
          );
        return (
          <circle
            key={item.key}
            className="cf-ring-segment"
            cx="120"
            cy="120"
            r={radius}
            fill="none"
            stroke={item.color}
            strokeWidth="22"
            strokeDasharray={`${Math.max(0, length - 4)} ${circumference - Math.max(0, length - 4)}`}
            strokeDashoffset={-start}
            transform="rotate(-90 120 120)"
          >
            <title>
              {item.label}: {dollars(item.value * multiplier)}
            </title>
          </circle>
        );
      })}
      <text x="120" y="108" textAnchor="middle" className="cf-svg-hint">
        Allocation total
      </text>
      <text x="120" y="138" textAnchor="middle" className="cf-svg-value">
        {money(model.allocationTotal * multiplier, true)}
      </text>
      <text x="120" y="160" textAnchor="middle" className="cf-svg-hint">
        {multiplier === 1 ? 'per month' : 'annualized'}
      </text>
    </svg>
  );
}

// Showed an accounting bridge rather than inventing historical spending or a future market forecast.
export function CashWaterfall({ model, multiplier }: { model: Model; multiplier: number }) {
  const { dollars, money } = useCurrency();
  const items = [
    { label: 'Income', value: model.budget.income, color: 'var(--color-mint)' },
    { label: 'Tax', value: -model.budget.taxes, color: 'var(--ui-paint-a78bfa)' },
    { label: 'Living costs', value: -model.budget.expenses, color: 'var(--ui-paint-fbbf24)' },
    { label: 'Loans', value: -model.budget.payments, color: 'var(--ui-paint-fb7185)' },
    { label: 'Savings', value: -model.budget.plannedSavings, color: 'var(--ui-paint-22d3ee)' },
    { label: 'Investing', value: -model.budget.plannedInvestment, color: 'var(--ui-paint-60a5fa)' },
  ];
  let running = 0;
  const steps = items.map((item) => {
    const start = running;
    running += item.value;
    return { ...item, start, end: running };
  });
  steps.push({
    label: running < 0 ? 'Shortfall' : 'Unassigned',
    value: running,
    start: 0,
    end: running,
    color: running < 0 ? 'var(--color-coral)' : 'var(--color-mint)',
  });
  const max = Math.max(1, model.budget.income),
    min = Math.min(0, running),
    y = (value: number) => 28 + ((max - value) / (max - min)) * 172;
  return (
    <div className="cf-chart-scroll" tabIndex={0} aria-label="Scrollable cash flow waterfall">
      <svg
        viewBox="0 0 820 280"
        className="cf-waterfall"
        role="img"
        aria-label={`Income less tax, living costs, loans, savings and investing leaves ${dollars(running * multiplier)} ${running < 0 ? 'funding gap' : 'unassigned'}`}
      >
        {[max, 0, ...(min < 0 ? [min] : [])].map((tick, index) => (
          <g key={index}>
            <line x1="70" x2="810" y1={y(tick)} y2={y(tick)} className="cf-chart-grid" />
            <text x="60" y={y(tick) + 4} textAnchor="end" className="cf-svg-hint">
              {money(tick * multiplier, true)}
            </text>
          </g>
        ))}
        {steps.map((step, index) => (
          <g
            key={step.label}
            className="cf-waterfall-step"
            style={{ animationDelay: `${index * 45}ms` }}
          >
            <rect
              x={82 + index * 104}
              y={Math.min(y(step.start), y(step.end))}
              width="65"
              height={Math.max(2, Math.abs(y(step.start) - y(step.end)))}
              fill={step.color}
              rx="5"
              opacity=".85"
            />
            <text
              x={114 + index * 104}
              y={Math.max(14, Math.min(y(step.start), y(step.end)) - 9)}
              textAnchor="middle"
              className="cf-svg-hint"
            >
              {money(step.value * multiplier, true)}
            </text>
            <text x={114 + index * 104} y="235" textAnchor="middle" className="cf-svg-label">
              {step.label}
            </text>
            <title>
              {step.label}: {dollars(step.value * multiplier)}
            </title>
          </g>
        ))}
      </svg>
    </div>
  );
}
