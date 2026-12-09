import { useCurrency } from '../common/CurrencyContext';
import type { GraphData, ScenarioAssumptions, SimulationType } from '../common/finance';
import { debtPayment } from '../common/finance';
import { NumberField } from '../common/NumberField';
import { BudgetControls } from '../workspace/BudgetControls';

interface SimulationParametersProps {
  graphData: GraphData;
  simulationType: SimulationType;
  settings: ScenarioAssumptions;
  onAssumptionsChange: (a: ScenarioAssumptions) => void;
  onDebtMinimumChange?: (id: string, amount: number | undefined) => void;
  marketSource: 'historical' | 'manual';
  setMarketSource: (s: 'historical' | 'manual') => void;
  assetClass: string;
  setAssetClass: (a: string) => void;
  returnMode: 'forward' | 'observed';
  setReturnMode: (m: 'forward' | 'observed') => void;
  annualReturn: number;
  setAnnualReturn: (r: number) => void;
  annualVolatility: number;
  setAnnualVolatility: (v: number) => void;
  years: number;
  setYears: (y: number) => void;
  horizons: number[];
  rate: number;
  setRate: (r: number) => void;
  scheduledInvesting: boolean;
  setScheduledInvesting: (s: boolean) => void;
  target: number;
  setTarget: (t: number) => void;
  fee: number;
  setFee: (f: number) => void;
  borrowingApr: number;
  setBorrowingApr: (b: number) => void;
  inflation: boolean;
  setInflation: (i: boolean) => void;
  inflationRate: number;
  strategy: 'avalanche' | 'snowball';
  setStrategy: (s: 'avalanche' | 'snowball') => void;
  allocation: {
    plannedInvestment: number;
    plannedSavings: number;
    unassigned: number;
    investment: number;
    cash: number;
    overcommitted: boolean;
  };
  setLoading: (l: boolean) => void;
  setError: (e: string) => void;
}

// Kept parameter changes in parent-owned state so the existing forecast refresh flow was preserved.
export function SimulationParameters({
  graphData,
  simulationType,
  settings,
  onAssumptionsChange,
  onDebtMinimumChange,
  marketSource,
  setMarketSource,
  assetClass,
  setAssetClass,
  returnMode,
  setReturnMode,
  annualReturn,
  setAnnualReturn,
  annualVolatility,
  setAnnualVolatility,
  years,
  setYears,
  horizons,
  rate,
  setRate,
  scheduledInvesting,
  setScheduledInvesting,
  target,
  setTarget,
  fee,
  setFee,
  borrowingApr,
  setBorrowingApr,
  inflation,
  setInflation,
  inflationRate,
  strategy,
  setStrategy,
  allocation,
  setLoading,
  setError,
}: SimulationParametersProps) {
  const { dollars } = useCurrency();
  return (
    <section>
      <div className="text-[8px] text-(--ui-text-889ab6) mb-1.5 font-semibold tracking-wider">
        ASSUMPTIONS
      </div>
      <h3 className="text-sm font-semibold text-text mb-4 mt-0">Simulation settings</h3>
      <BudgetControls graph={graphData} onChange={onAssumptionsChange} compact />
      {simulationType === 'debt' && (
        <details className="my-4 rounded-lg border border-border p-3">
          <summary className="cursor-pointer text-xs font-medium">Edit minimum payments</summary>
          <p className="text-xs text-muted leading-relaxed">
            These are the selected loans’ required monthly payments, added together. The slider adds
            extra surplus above them. Changes here update the loan nodes in your scenario.
          </p>
          {graphData.nodes
            .filter((n) => n.nodeType === 'DEBT' && n.amountOrBalance > 0)
            .map((node) => (
              <label key={node.id} className="mt-3 flex flex-col gap-2 text-xs text-muted">
                {node.name} — minimum / month ($)
                <NumberField
                  min={0}
                  max={1e9}
                  step={0.01}
                  disabled={!onDebtMinimumChange}
                  value={node.minPayment ?? ''}
                  placeholder={String(debtPayment(node, graphData))}
                  onChange={(event) => {
                    const value =
                      event.target.value === '' ? undefined : Number(event.target.value);
                    if (
                      value === undefined ||
                      (Number.isFinite(value) && value >= 0 && value <= 1e9)
                    ) {
                      setLoading(true);
                      setError('');
                      onDebtMinimumChange?.(node.id, value);
                    }
                  }}
                />
                <small>
                  Current minimum: {dollars(debtPayment(node, graphData))}. Leave blank to use
                  payment routes or the default.
                </small>
              </label>
            ))}
        </details>
      )}
      {simulationType !== 'debt' && (
        <section className="my-4.25 p-0 border-0">
          <label className="flex flex-col gap-2 text-[11px] text-(--ui-text-b9c5d9) mt-4.25">
            Market assumptions
            <select
              className="w-full min-w-0 mt-2 px-2.5 py-1.5 text-xs rounded-[7px] border border-border bg-base text-text"
              value={marketSource}
              onChange={(e) => setMarketSource(e.target.value as 'historical' | 'manual')}
            >
              <option value="historical">Free historical calibration</option>
              <option value="manual">Editable price return assumptions</option>
            </select>
          </label>
          <label className="flex flex-col gap-2 text-[11px] text-(--ui-text-b9c5d9) mt-4.25">
            Investment benchmark
            <select
              className="w-full min-w-0 mt-2 px-2.5 py-1.5 text-xs rounded-[7px] border border-border bg-base text-text"
              value={assetClass}
              onChange={(e) => setAssetClass(e.target.value)}
            >
              <option value="US_STOCKS">US stocks · SPY</option>
              <option value="BONDS">US bonds · AGG</option>
              <option value="INTL_STOCKS">International stocks · EFA</option>
              <option value="REAL_ESTATE">Real estate · VNQ</option>
            </select>
          </label>
          <div className="bg-(--ui-surface-0c1520) border border-(--ui-border-2a3d51) rounded-[9px] p-3.25 my-4">
            <p className="text-[10px] text-(--ui-text-95abc2) leading-[1.6] mb-3.5 mt-0">
              {marketSource === 'manual'
                ? 'Used for this simulation'
                : returnMode === 'forward'
                  ? 'Historical risk with an editable forward return'
                  : 'Observed historical return; these values are fallbacks only'}
            </p>
            {marketSource === 'historical' && (
              <label className="inline-flex items-center gap-2 text-[11px] text-(--ui-text-b9c5d9) cursor-pointer mb-3">
                <input
                  type="checkbox"
                  className="accent-(--ui-paint-82c9b1) w-3.25 h-3.25"
                  checked={returnMode === 'forward'}
                  onChange={(e) => setReturnMode(e.target.checked ? 'forward' : 'observed')}
                />{' '}
                Use an editable forward return
              </label>
            )}
            <label className="flex flex-col gap-2 text-[11px] text-(--ui-text-b9c5d9) mt-4.25">
              {marketSource === 'manual'
                ? 'Annual price return (%)'
                : returnMode === 'observed'
                  ? 'Fallback annual return (%)'
                  : 'Forward expected return (%)'}
              <NumberField
                type="number"
                min={-50}
                max={50}
                step={0.1}
                value={annualReturn}
                onChange={(e) => setAnnualReturn(Number(e.target.value))}
              />
            </label>
            <label className="flex flex-col gap-2 text-[11px] text-(--ui-text-b9c5d9) mt-4.25">
              {marketSource === 'historical' ? 'Fallback volatility (%)' : 'Annual volatility (%)'}
              <NumberField
                type="number"
                min={0}
                max={100}
                step={0.1}
                value={annualVolatility}
                onChange={(e) => setAnnualVolatility(Number(e.target.value))}
              />
            </label>
          </div>
        </section>
      )}
      <label className="flex flex-col gap-2 text-[11px] text-(--ui-text-b9c5d9) mt-4.25">
        Time horizon
        <select
          className="w-full min-w-0 mt-2 px-2.5 py-1.5 text-xs rounded-[7px] border border-border bg-base text-text"
          value={years}
          onChange={(e) => {
            setLoading(true);
            setError('');
            setYears(Number(e.target.value));
          }}
        >
          {horizons.map((y) => (
            <option key={y} value={y}>
              {y} {y === 1 ? 'year' : 'years'}
            </option>
          ))}
        </select>
      </label>
      <label
        className="flex items-center justify-between gap-3 text-[11px] text-(--ui-text-b9c5d9) mt-4.25"
        htmlFor="allocation"
      >
        <span>
          {simulationType === 'debt'
            ? 'Extra surplus toward debt'
            : 'Invest still-unassigned money'}
        </span>
        <strong className="text-(--ui-text-cebeff)">{rate}%</strong>
      </label>
      {simulationType !== 'debt' && (
        <label className="inline-flex items-center gap-2 text-[11px] text-(--ui-text-b9c5d9) cursor-pointer mt-3">
          <input
            type="checkbox"
            className="accent-(--ui-paint-82c9b1) w-3.25 h-3.25"
            checked={scheduledInvesting}
            onChange={(e) => setScheduledInvesting(e.target.checked)}
          />{' '}
          Include scheduled investment transfers
        </label>
      )}
      <input
        id="allocation"
        type="range"
        className="w-full mt-3 accent-brand cursor-pointer"
        min={0}
        max={100}
        step={0.1}
        value={rate}
        onChange={(e) => {
          setLoading(true);
          setError('');
          setRate(Number(e.target.value));
        }}
      />
      <p className="text-(--ui-text-8b9ab1) text-[11px] mt-2 mb-0 leading-[1.6]">
        {simulationType === 'debt'
          ? 'Minimum payments are included once. This adds a share of your remaining monthly surplus.'
          : `${dollars(allocation.plannedInvestment)} scheduled + ${rate}% of ${dollars(allocation.unassigned)} unassigned = ${dollars(allocation.investment)}/mo invested initially. Remaining cash savings: ${dollars(allocation.cash)}/mo.`}
      </p>
      {simulationType !== 'debt' && (
        <p className="text-(--ui-text-8b9ab1) text-[11px] mt-2 mb-0 leading-[1.6]">
          For $0 in new investments, turn off scheduled transfers and set the slider to 0%.
          Uninvested surplus stays in cash. Losses can still affect existing investments; expenses
          above take-home income can drain assets and create debt. Set a negative forward return to
          explore a prolonged market decline.
        </p>
      )}
      {simulationType !== 'debt' && (
        <>
          <label className="flex flex-col gap-2 text-[11px] text-(--ui-text-b9c5d9) mt-4.25">
            {inflation ? 'Net-worth target (today’s USD)' : 'Net-worth target (future USD)'}
            <NumberField
              type="number"
              min={0}
              max={1e12}
              step={0.01}
              value={target}
              onChange={(e) => setTarget(Number(e.target.value))}
            />
            <small className="text-muted">
              Entered in USD and compared with ending net worth after the same inflation adjustment.
              Display currency affects labels only.
            </small>
          </label>
          <details className="my-5 border border-(--ui-border-2d3f55) rounded-lg">
            <summary className="text-[11px] p-3 text-(--ui-text-adbed0) cursor-pointer font-medium select-none">
              Growth, fees & shortfalls
            </summary>
            <div className="px-3 pt-1 pb-3">
              <label className="flex flex-col gap-2 text-[11px] text-(--ui-text-b9c5d9) mt-4.25">
                Annual income growth (%)
                <NumberField
                  type="number"
                  min={-50}
                  max={25}
                  step={0.1}
                  value={settings.incomeGrowth}
                  onChange={(e) =>
                    onAssumptionsChange({
                      ...settings,
                      incomeGrowth: Number(e.target.value),
                    })
                  }
                />
              </label>
              <label className="flex flex-col gap-2 text-[11px] text-(--ui-text-b9c5d9) mt-4.25">
                Annual living-cost growth (%)
                <NumberField
                  type="number"
                  min={-25}
                  max={25}
                  step={0.1}
                  value={settings.expenseGrowth}
                  onChange={(e) =>
                    onAssumptionsChange({
                      ...settings,
                      expenseGrowth: Number(e.target.value),
                    })
                  }
                />
              </label>
              <label className="flex flex-col gap-2 text-[11px] text-(--ui-text-b9c5d9) mt-4.25">
                Additional portfolio fee (%)
                <NumberField
                  type="number"
                  min={0}
                  max={10}
                  step={0.05}
                  value={fee}
                  onChange={(e) => setFee(Number(e.target.value))}
                />
              </label>
              <label className="flex flex-col gap-2 text-[11px] text-(--ui-text-b9c5d9) mt-4.25">
                Shortfall borrowing APR (%)
                <NumberField
                  type="number"
                  min={0}
                  max={100}
                  step={0.1}
                  value={borrowingApr}
                  onChange={(e) => setBorrowingApr(Number(e.target.value))}
                />
              </label>
              <p className="text-(--ui-text-8b9ab1) text-[11px] mt-3 mb-0 leading-[1.6]">
                Growth is nominal and applied annually. Income continues through the horizon;
                retirement withdrawals are not modeled. The additional fee is separate from costs
                already reflected in adjusted fund prices.
              </p>
            </div>
          </details>
        </>
      )}
      {simulationType !== 'debt' && (
        <label className="flex items-center justify-between gap-2.5 mt-5 text-[11px] cursor-pointer">
          <span>
            Adjust for inflation
            <small className="block text-(--ui-text-7f91ac) text-[9px] mt-1">
              {inflationRate}% annually · today’s purchasing power
            </small>
          </span>
          <input
            type="checkbox"
            className="accent-brand w-4 h-4"
            checked={inflation}
            disabled={inflationRate === 0}
            onChange={(e) => {
              setLoading(true);
              setError('');
              setInflation(e.target.checked);
            }}
          />
        </label>
      )}
      {simulationType === 'debt' && (
        <div className="flex flex-col gap-2 mt-4.5">
          {(['avalanche', 'snowball'] as const).map((s) => (
            <button
              key={s}
              type="button"
              aria-pressed={strategy === s}
              className={`text-left p-[10px_12px] rounded-[7px] border transition-colors cursor-pointer ${
                strategy === s
                  ? 'border-(--ui-border-a78bfa) bg-(--ui-surface-2a2440)'
                  : 'border-(--ui-border-354259) bg-(--ui-surface-182233) hover:border-(--ui-border-4f6080)'
              }`}
              onClick={() => setStrategy(s)}
            >
              <strong className="block text-[11px] text-text font-semibold">
                {s === 'avalanche' ? 'Avalanche' : 'Snowball'}
              </strong>
              <small className="block text-[10px] text-(--ui-text-97a5bd) mt-1">
                {s === 'avalanche' ? 'Highest APR first' : 'Smallest balance first'}
              </small>
            </button>
          ))}
          {/* Added an in-context repayment guide below the strategy controls without changing the simulation inputs. */}
          <div className="mt-5 rounded-xl border border-border bg-surface p-4 text-[11px] leading-[1.8] text-muted space-y-4">
            <div>
              <span className="text-[9px] font-semibold tracking-widest text-mint">
                REPAYMENT DETAILS
              </span>
              <h4 className="mt-2 mb-0 text-sm font-semibold text-text">
                How payments are allocated
              </h4>
            </div>
            <p className="m-0">
              Every selected loan starts with its own balance, annual interest rate and monthly
              minimum. The minimums are added together to form your starting payment commitment.
              Open “Edit minimum payments” to review each amount. An entered override takes
              precedence over payment connections; without either, the model uses 2% of the starting
              loan balance as its default minimum.
            </p>
            <div>
              <h5 className="mt-0 mb-1 text-[11px] font-semibold text-text">
                What the slider changes
              </h5>
              <p className="m-0">
                Extra surplus is the money left after your selected tax estimate, living costs and
                minimum payments. The slider directs a share of that remainder toward debt. For
                example, $400 in minimums plus 50% of a $200 surplus gives a $500 monthly payment
                budget. At 0%, no extra surplus is added. At 100%, all of that surplus is directed
                toward repayment. The comparison caps payments at what your monthly cash flow can
                afford; it does not sell your investments or spend existing cash balances to
                increase this budget.
              </p>
            </div>
            <div>
              <h5 className="mt-0 mb-1 text-[11px] font-semibold text-text">
                Two priorities, the same budget
              </h5>
              <p className="m-0">
                Both strategies first cover affordable minimum payments. Avalanche sends the
                remaining money to the highest APR; Snowball sends it to the smallest remaining
                balance. When a loan is cleared, its payment stays in the budget and rolls into the
                other loans. This is why the total can keep falling faster even after one colored
                area disappears from the chart.
              </p>
            </div>
            <div>
              <h5 className="mt-0 mb-1 text-[11px] font-semibold text-text">
                Reading the chart and totals
              </h5>
              <p className="m-0">
                Each colored area represents a loan’s remaining balance, stacked to show total debt.
                Interest is charged monthly before payments, using each loan’s APR divided by
                twelve. The comparison cards show interest accrued and whether repayment finishes
                within your chosen horizon. A balance still above zero at the final month means the
                debt has not been cleared; the end of the chart is not a payoff date. If payments
                cannot cover interest, a balance can grow.
              </p>
            </div>
            <div>
              <h5 className="mt-0 mb-1 text-[11px] font-semibold text-text">
                When both strategies match
              </h5>
              <p className="m-0">
                One loan leaves no competing priority. Results can also match when the smallest debt
                already has the highest rate, or when the budget clears everything at once.
                Switching strategies changes the displayed schedule immediately; it does not change
                the payment budget. Compare interest as well as payoff time, since two plans can
                finish in the same month and still accrue different interest.
              </p>
            </div>
            <p className="m-0 border-t border-border pt-3">
              This comparison uses only your selected active nodes and their internal connections.
              Rates and the monthly payment budget stay fixed; new purchases, loan fees and future
              rate changes are not modeled. Amounts are nominal dollars. Save the simulation to keep
              this exact set of inputs and results in History before trying another plan.
            </p>
          </div>
        </div>
      )}
    </section>
  );
}
