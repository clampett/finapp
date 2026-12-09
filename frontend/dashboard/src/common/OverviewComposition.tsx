import { useCurrency } from './CurrencyContext';
import { useState } from 'react';
import { PieChart, Pie, Cell, ResponsiveContainer } from 'recharts';
import { overviewBreakdown, totals } from './finance';
import type { AssetHolding, AssetViewMode, GraphData, OverviewMode } from './finance';

// Presented monthly flows and balance-sheet views with separate percentage denominators.
export default function OverviewComposition({
  graph,
  portfolioValue = 0,
  holdings = [],
  initialMode = 'budget',
  initialAssetView = 'overview',
}: {
  graph: GraphData;
  portfolioValue?: number;
  holdings?: AssetHolding[];
  initialMode?: OverviewMode;
  initialAssetView?: AssetViewMode;
}) {
  const { dollars, money } = useCurrency();
  const t = totals(graph, portfolioValue);
  const [mode, setMode] = useState<OverviewMode>(initialMode);
  // Retained the asset detail level separately from the budget/assets/debt selector.
  const [assetView, setAssetView] = useState<AssetViewMode>(initialAssetView);
  const [active, setActive] = useState<number | null>(null);
  // Derived chart slices and legend percentages from one reconciled breakdown.
  const breakdown = overviewBreakdown(graph, mode, portfolioValue, assetView, holdings);
  // Shared the highlighted slice between chart hover and keyboard focus in the legend.
  const hovered = active === null ? null : breakdown.items[active];
  const labels = {
    budget: 'Monthly allocation',
    assets: 'Assets',
    debt: 'Outstanding debt',
  };

  return (
    <section
      className="composition-panel my-6 p-[clamp(18px,3vw,30px)] border border-(--ui-border-2d4055) rounded-[18px] bg-[radial-gradient(ellipse_at_top_left,var(--ui-surface-223b3a4a),transparent_65%),var(--ui-surface-111b29)]"
      aria-labelledby="composition-title"
    >
      <header className="flex items-start justify-between gap-5 flex-wrap">
        <div>
          <div className="text-[9px] text-(--ui-text-a9b7ce) tracking-[1.7px] font-semibold mb-2.5">
            ALLOCATION DETAILS
          </div>
          <h3
            id="composition-title"
            className="mt-2 text-[23px] tracking-[-0.5px] font-semibold text-text m-0"
          >
            Financial breakdown
          </h3>
          <p className="mt-1.75 text-(--ui-text-91a6bf) text-xs m-0">
            View monthly allocations, asset balances and debt.
          </p>
        </div>
        <div className="flex flex-col items-end gap-2 max-sm:items-start">
          <div
            className="flex p-1 gap-0.75 bg-(--ui-surface-0d1622) border border-(--ui-border-2e4157) rounded-[10px]"
            role="group"
            aria-label="Financial breakdown"
          >
            {(['budget', 'assets', 'debt'] as const).map((value) => (
              <button
                key={value}
                type="button"
                className="p-[9px_13px] border-0 rounded-[7px] bg-transparent text-(--ui-text-94aac1) text-xs cursor-pointer aria-pressed:bg-(--ui-surface-28433f) aria-pressed:text-(--ui-text-a3e9d1) hover:text-(--ui-text-edf2fa) transition-colors"
                aria-pressed={mode === value}
                onClick={() => {
                  // Switched the financial view before clearing its previous slice highlight.
                  setMode(value);
                  setAssetView('overview');
                  setActive(null);
                }}
              >
                {value === 'budget' ? 'Monthly budget' : value === 'assets' ? 'Assets' : 'Debts'}
              </button>
            ))}
          </div>
          {mode === 'assets' && (
            <div
              className="flex p-1 gap-0.75 bg-(--ui-surface-0d1622) border border-(--ui-border-2e4157) rounded-[10px]"
              role="group"
              aria-label="Asset breakdown view"
            >
              <button
                type="button"
                className="p-[9px_13px] border-0 rounded-[7px] bg-transparent text-(--ui-text-94aac1) text-xs cursor-pointer aria-pressed:bg-(--ui-surface-28433f) aria-pressed:text-(--ui-text-a3e9d1) hover:text-(--ui-text-edf2fa) transition-colors"
                aria-pressed={assetView === 'overview'}
                onClick={() => {
                  setAssetView('overview');
                  setActive(null);
                }}
              >
                By category
              </button>
              <button
                type="button"
                className="p-[9px_13px] border-0 rounded-[7px] bg-transparent text-(--ui-text-94aac1) text-xs cursor-pointer aria-pressed:bg-(--ui-surface-28433f) aria-pressed:text-(--ui-text-a3e9d1) hover:text-(--ui-text-edf2fa) transition-colors"
                aria-pressed={assetView === 'breakdown'}
                onClick={() => {
                  // Expanded accounts and holdings without changing the total asset valuation.
                  setAssetView('breakdown');
                  setActive(null);
                }}
              >
                By account &amp; holding
              </button>
            </div>
          )}
        </div>
      </header>
      <div className="grid grid-cols-[minmax(240px,0.9fr)_minmax(270px,1.1fr)] items-center gap-7.5 py-6 max-md:grid-cols-1 max-md:gap-1.25">
        <div
          className="relative h-80 min-w-0 max-md:h-72.5"
          role="img"
          aria-label={`${labels[mode]}: ${dollars(breakdown.total)}. ${breakdown.items.map((item) => `${item.label}: ${dollars(item.value)}`).join('. ')}`}
        >
          {breakdown.total > 0 ? (
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={breakdown.items}
                  dataKey="value"
                  nameKey="label"
                  innerRadius="68%"
                  outerRadius="88%"
                  paddingAngle={breakdown.items.length > 1 ? 3 : 0}
                  cornerRadius={4}
                  stroke="none"
                  isAnimationActive={false}
                  onMouseEnter={(_entry, index) => setActive(index)}
                  onMouseLeave={() => setActive(null)}
                >
                  {breakdown.items.map((item, index) => (
                    <Cell
                      key={item.label + index}
                      fill={item.color}
                      fillOpacity={active === null || active === index ? 1 : 0.35}
                    />
                  ))}
                </Pie>
              </PieChart>
            </ResponsiveContainer>
          ) : (
            <div className="w-57.5 h-57.5 border-24 border-(--ui-border-233247) rounded-full absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2" />
          )}
          {/* Kept hover details inside the donut's reserved center, avoiding a
              second floating tooltip covering the same label and amount. */}
          <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[60%] max-w-40 flex flex-col items-center justify-center gap-1.75 pointer-events-none text-center">
            <span className="text-xs text-(--ui-text-9db1c9) min-h-8 flex items-center justify-center leading-4">
              {hovered?.label ?? labels[mode]}
            </span>
            <strong className="text-[clamp(26px,3vw,38px)] tracking-[-1px] font-semibold text-text">
              {money(hovered?.value ?? breakdown.total, true)}
            </strong>
            <small className="text-[10px] text-(--ui-text-69839e)">
              {hovered
                ? `${((hovered.value / breakdown.total) * 100).toFixed(1)}% of ${mode === 'budget' ? 'budget' : mode === 'assets' ? 'assets' : 'debt'}`
                : mode === 'budget'
                  ? 'per month'
                  : 'current balance'}
            </small>
          </div>
        </div>
        <div className="min-w-0">
          <div className="max-h-68.75 overflow-y-auto">
            {breakdown.items.map((item, index) => (
              <div
                key={item.label + index}
                className={`grid grid-cols-[9px_minmax(0,1fr)_auto_44px] items-center gap-3 p-[11px_9px] rounded-lg text-xs cursor-pointer hover:bg-(--ui-surface-hover-1a2838) transition-colors ${active === index ? 'highlighted bg-(--ui-surface-263b4d)' : ''}`}
                onMouseEnter={() => setActive(index)}
                onMouseLeave={() => setActive(null)}
                tabIndex={0}
                onFocus={() => setActive(index)}
                onBlur={() => setActive(null)}
              >
                <i
                  className="w-2 h-2 rounded-full inline-block"
                  style={{ background: item.color }}
                />
                <span className="text-(--ui-text-acbfd5) min-w-0 truncate" title={item.label}>
                  {item.label}
                </span>
                <strong className="font-semibold tabular-nums text-text">
                  {dollars(item.value)}
                </strong>
                <small className="text-(--ui-text-7993ae) text-right text-[11px]">
                  {((item.value / breakdown.total) * 100).toFixed(1)}%
                </small>
              </div>
            ))}
            {!breakdown.items.length && (
              <p className="text-[11px] leading-[1.8] text-(--ui-text-839bb6)">
                No{' '}
                {mode === 'debt'
                  ? 'debt balances'
                  : mode === 'assets'
                    ? 'asset balances'
                    : 'monthly amounts'}{' '}
                to display. Add or edit your nodes to build this view.
              </p>
            )}
          </div>
          <div className="flex justify-between gap-3.75 mt-3 p-[16px_9px] border-t border-(--ui-border-304359) text-[13px]">
            <span>{labels[mode]}</span>
            <strong className="font-semibold text-text">{dollars(breakdown.total)}</strong>
          </div>
          <p className="text-[11px] leading-[1.8] text-(--ui-text-839bb6) m-0 mt-3">
            {mode === 'budget'
              ? 'Taxes, bills, required loan payments, scheduled transfers, and unassigned cash reconcile your starting monthly plan. Saving transfers are allocations, not living expenses. Extra investing chosen inside a simulation is not included here.'
              : mode === 'assets'
                ? assetView === 'breakdown'
                  ? 'Accounts and stock holdings are shown separately. Percentages use total assets, not net worth. Unavailable holding details are grouped under stock holdings; debts are shown separately.'
                  : 'Checking, savings, investments, and personal assets are grouped by category. Percentages use total assets; net worth is total assets minus outstanding debt.'
                : 'Each slice is a loan’s remaining principal, not its monthly payment. Monthly payments are shown under Monthly budget.'}
          </p>
          {breakdown.shortfall > 0 && (
            <p className="mt-3 p-3 bg-(--ui-surface-402832) text-(--ui-text-f2b1be) rounded-lg text-xs leading-[1.7]">
              Monthly shortfall:{' '}
              <strong className="font-semibold">{dollars(breakdown.shortfall)}</strong>. Commitments
              exceed take-home pay. The chart shows allocations; it does not create income to cover
              the gap.
            </p>
          )}
        </div>
      </div>
      <footer className="border-t border-(--ui-border-293b50) pt-4.5 flex justify-between flex-wrap gap-3 text-[11px] text-(--ui-text-7e98b2)">
        <span>
          Net worth{' '}
          <strong
            className={`ml-2.5 text-sm font-semibold ${t.netWorth < 0 ? 'negative text-coral' : 'positive text-mint'}`}
          >
            {dollars(t.netWorth)}
          </strong>
        </span>
        <span>Active nodes only · Updates with your scenario</span>
      </footer>
    </section>
  );
}
