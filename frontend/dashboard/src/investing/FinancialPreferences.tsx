import { useCurrency } from '../common/CurrencyContext';
import {
  displayCurrencies,
  currencyFormatters,
  type DisplayCurrencyCode,
} from '../common/display-currency';
import { useFxRates } from '../common/FxRatesContext';
import { currencyNames, rateFor, formatRate, fetchedTime } from '../common/fx-rates';
import { useState } from 'react';
import type { FormEvent } from 'react';
import type { GraphData } from '../common/finance';
import { assumptionsFor, parseGraph } from '../common/finance';
import {
  normalizeSimulationDefaults,
  simulationFieldNames,
  simulationFields,
} from '../simulation/simulationPreferences';
import type { SimulationDefaults } from '../simulation/simulationPreferences';
import { useSettingsDraft } from '../settings/settings-drafts';

const card = 'space-y-4 rounded-xl border border-border bg-surface p-5 sm:p-6';
const field = 'w-full rounded-lg border border-border bg-raised px-3 py-2 text-sm text-text';
const action =
  'cursor-pointer rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-fg disabled:opacity-40 disabled:cursor-not-allowed';

export function SimulationPreferences({
  defaults,
  onSave,
  graph,
  onUpdate,
  ready,
}: {
  defaults: SimulationDefaults;
  onSave: (value: SimulationDefaults) => void;
  graph: GraphData;
  onUpdate: (graph: GraphData) => void;
  ready: boolean;
}) {
  const [notice, setNotice] = useState('');
  const [draft, setDraft] = useState(defaults);
  const defaultsDirty = useSettingsDraft('simulation-defaults');
  const assumptionsDirty = useSettingsDraft('scenario-assumptions');
  const assumptions = assumptionsFor(graph);
  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const values = Object.fromEntries(
      simulationFieldNames.map((name) => [name, Number(data.get(name))]),
    );
    try {
      for (const name of simulationFieldNames) {
        const value = values[name],
          field = simulationFields[name];
        if (
          !Number.isFinite(value) ||
          value < field.min ||
          value > field.max ||
          (name === 'years' && !Number.isInteger(value))
        )
          throw new Error(`Enter a valid ${field.label.toLowerCase()}.`);
      }
      const next = normalizeSimulationDefaults({ ...draft, ...values });
      onSave(next);
      setDraft(next);
      defaultsDirty(false);
      setNotice('Saved. New simulations in this profile will use these settings.');
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Simulation defaults could not be saved.');
    }
  }
  return (
    <>
      <form className={card} onChange={() => defaultsDirty(true)} onSubmit={save}>
        <div>
          <h3 className="text-base font-semibold text-text">Forecast and debt defaults</h3>
          <p className="mt-1 text-sm text-muted">
            Applied when you open a new simulation. You can adjust the inputs for an individual run.
          </p>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          {simulationFieldNames.map((name) => {
            const { label, min, max, step } = simulationFields[name];
            return (
              <label key={name} className="space-y-1 text-sm text-muted">
                <span>{label}</span>
                <input
                  className={field}
                  name={name}
                  type="number"
                  min={min}
                  max={max}
                  step={step}
                  defaultValue={defaults[name]}
                  required
                />
              </label>
            );
          })}
          <label className="space-y-1 text-sm text-muted">
            Default graph simulation
            <select
              className={field}
              value={draft.model}
              onChange={(event) =>
                setDraft({ ...draft, model: event.target.value as SimulationDefaults['model'] })
              }
            >
              <option value="monte_carlo">Monte Carlo</option>
              <option value="markov">Markov regimes</option>
              <option value="debt">Debt payoff</option>
            </select>
          </label>
          <label className="space-y-1 text-sm text-muted">
            Historical asset class
            <select
              className={field}
              value={draft.assetClass}
              onChange={(event) =>
                setDraft({
                  ...draft,
                  assetClass: event.target.value as SimulationDefaults['assetClass'],
                })
              }
            >
              <option value="US_STOCKS">US stocks · SPY</option>
              <option value="BONDS">US bonds · AGG</option>
              <option value="INTL_STOCKS">International stocks · EFA</option>
              <option value="REAL_ESTATE">Real estate · VNQ</option>
            </select>
          </label>
          <label className="flex gap-2 items-center text-sm text-muted">
            <input
              type="checkbox"
              checked={draft.scheduledInvesting}
              onChange={(event) => setDraft({ ...draft, scheduledInvesting: event.target.checked })}
            />
            Include scheduled investment transfers
          </label>
          <label className="space-y-1 text-sm text-muted">
            Market return source
            <select
              className={field}
              value={draft.marketSource}
              onChange={(event) =>
                setDraft({
                  ...draft,
                  marketSource: event.target.value === 'manual' ? 'manual' : 'historical',
                })
              }
            >
              <option value="historical">Historical sample</option>
              <option value="manual">Manual return and volatility</option>
            </select>
          </label>
          <label className="space-y-1 text-sm text-muted">
            Historical return baseline
            <select
              className={field}
              value={draft.returnMode}
              onChange={(event) =>
                setDraft({
                  ...draft,
                  returnMode: event.target.value === 'observed' ? 'observed' : 'forward',
                })
              }
            >
              <option value="forward">Center on the annual return assumption</option>
              <option value="observed">Use observed historical returns</option>
            </select>
          </label>
          <label className="space-y-1 text-sm text-muted">
            Debt comparison shown first
            <select
              className={field}
              value={draft.strategy}
              onChange={(event) =>
                setDraft({
                  ...draft,
                  strategy: event.target.value === 'snowball' ? 'snowball' : 'avalanche',
                })
              }
            >
              <option value="avalanche">Avalanche · highest APR first</option>
              <option value="snowball">Snowball · smallest balance first</option>
            </select>
          </label>
        </div>
        <p className="text-sm text-muted">
          Inflation adjusts purchasing power. Fees reduce the modeled investment return. Shortfall
          APR is applied to unfunded expenses.
        </p>
        <div className="flex flex-wrap items-center gap-3">
          <button className={action}>Save simulation defaults</button>
          <span role="status" className="text-sm text-muted">
            {notice}
          </span>
        </div>
      </form>
      {ready && (
        <form
          className={card}
          onChange={() => assumptionsDirty(true)}
          onSubmit={(event) => {
            event.preventDefault();
            const data = new FormData(event.currentTarget);
            try {
              const next = parseGraph({
                ...graph,
                assumptions: {
                  incomeBasis: data.get('incomeBasis') === 'net' ? 'net' : 'gross',
                  taxRate: Number(data.get('taxRate')),
                  incomeGrowth: Number(data.get('incomeGrowth')),
                  expenseGrowth: Number(data.get('expenseGrowth')),
                },
              });
              onUpdate(next);
              setNotice('Scenario assumptions applied. Check the workspace for save status.');
              assumptionsDirty(false);
            } catch (error) {
              setNotice(
                error instanceof Error
                  ? error.message
                  : 'Scenario assumptions could not be applied.',
              );
            }
          }}
        >
          <h3 className="text-base font-semibold text-text">Scenario cash flow assumptions</h3>
          <p className="text-sm text-muted">
            Updates this scenario’s calculations across the dashboard. The effective tax estimate
            applies to gross income.
          </p>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="space-y-1 text-sm text-muted">
              Income basis
              <select className={field} name="incomeBasis" defaultValue={assumptions.incomeBasis}>
                <option value="gross">Gross pay</option>
                <option value="net">Take-home pay</option>
              </select>
            </label>
            {(
              [
                ['taxRate', 'Effective tax (%)', 0, 60],
                ['incomeGrowth', 'Annual income growth (%)', -50, 25],
                ['expenseGrowth', 'Annual expense growth (%)', -25, 25],
              ] as const
            ).map(([name, label, min, max]) => (
              <label key={name} className="space-y-1 text-sm text-muted">
                {label}
                <input
                  className={field}
                  name={name}
                  type="number"
                  min={min}
                  max={max}
                  step="any"
                  defaultValue={assumptions[name]}
                  required
                />
              </label>
            ))}
          </div>
          <button className={action}>Apply cash flow assumptions</button>
        </form>
      )}
    </>
  );
}

// Applied the same display preference throughout the workspace while retaining canonical USD inputs.
export function BalancePreferences({
  graph,
  onUpdate,
  storageStatus,
}: {
  graph: GraphData;
  onUpdate: (graph: GraphData) => void;
  userId: number;
  storageStatus?: string;
}) {
  const display = useCurrency();
  const fx = useFxRates();
  const [currency, setCurrency] = useState(display.requestedCurrency);
  const selectedRate = rateFor(currency, fx.quotes, fx.now);
  const quote = fx.quotes.find((q) => q.code === currency);
  const [notice, setNotice] = useState('');
  const [balanceNotice, setBalanceNotice] = useState('');
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const currencyDirty = useSettingsDraft('currency-display');
  const balancesDirty = useSettingsDraft('starting-balances');
  const nodes = graph.nodes.filter(
    (node) =>
      !node.archived &&
      ['CHECKING', 'SAVINGS', 'INVESTMENT', 'DEBT', 'ASSET'].includes(node.nodeType),
  );
  return (
    <>
      <form
        className={card}
        onChange={() => currencyDirty(true)}
        onSubmit={(event) => {
          event.preventDefault();
          try {
            display.saveDisplay(currency);
            currencyDirty(false);
            setNotice(
              `Applied ${currency} across this profile. Entered amounts and CSV exports remain USD.`,
            );
          } catch (error) {
            setNotice(
              error instanceof Error ? error.message : 'Currency display could not be saved.',
            );
          }
        }}
      >
        <h3 className="text-base font-semibold text-text">Workspace display currency</h3>
        <p className="text-xs text-muted">
          Applied: {display.currency}
          {display.unavailable
            ? ` · ${display.requestedCurrency} rate pending`
            : ` · ${formatRate(display.rate)} per USD`}
        </p>
        <p className="text-sm text-muted">
          Applies to balances, cash flow, chart labels and simulation results throughout this
          profile. Rates are fetched automatically from the same currency feed used in Investments.
          Saved amounts and simulation calculations remain in USD.
        </p>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="space-y-1 text-sm text-muted">
            Display currency
            <select
              className={field}
              value={currency}
              onChange={(event) => {
                setCurrency(event.target.value as DisplayCurrencyCode);
              }}
            >
              {displayCurrencies.map((code) => (
                <option key={code} value={code}>
                  {code} · {currencyNames[code]}
                </option>
              ))}
            </select>
          </label>
          <div
            className="rounded-lg border border-border bg-raised px-4 py-3 text-sm"
            aria-label="Fetched display exchange rate"
          >
            <span className="block text-muted">
              {currency === 'USD' ? 'Base currency' : 'Last fetched exchange rate'}
            </span>
            <strong className="block mt-1 text-text">
              {selectedRate === null
                ? 'Rate unavailable'
                : `1 USD = ${formatRate(selectedRate)} ${currency}`}
            </strong>
            <span className="block mt-1 text-xs text-muted">
              {quote
                ? `Fetched ${fetchedTime(quote.as_of)}`
                : currency === 'USD'
                  ? 'USD amounts need no conversion.'
                  : 'Refresh rates to make this currency available.'}
            </span>
          </div>
        </div>
        {selectedRate !== null && (
          <p className="text-sm text-muted">
            Preview: $1,000.00 ={' '}
            {currencyFormatters({ currency, rate: selectedRate }).dollars(1000)}
          </p>
        )}
        {fx.error && (
          <p className="text-xs text-coral" role="status">
            {fx.error} Last available rates are used when available.
          </p>
        )}
        <div className="flex flex-wrap items-center gap-3">
          <button className={action} disabled={selectedRate === null}>
            Apply display currency
          </button>
          <button
            type="button"
            className="rounded-lg border border-border px-4 py-2 text-sm text-text disabled:opacity-50"
            disabled={fx.loading}
            onClick={() => void fx.refresh()}
          >
            {fx.loading ? 'Refreshing rates…' : 'Refresh exchange rates'}
          </button>
          <span role="status" className="text-sm text-muted">
            {notice}
          </span>
        </div>
      </form>
      <form
        className={card}
        onChange={() => balancesDirty(true)}
        onSubmit={(event) => {
          event.preventDefault();
          try {
            const next = parseGraph({
              ...graph,
              nodes: graph.nodes.map((node) => {
                if (!(node.id in drafts)) return node;
                const amount = Number(drafts[node.id]);
                if (
                  !drafts[node.id].trim() ||
                  !Number.isFinite(amount) ||
                  Math.abs(amount) > 1e12 ||
                  (!['CHECKING', 'SAVINGS'].includes(node.nodeType) && amount < 0)
                )
                  throw new Error(`Enter a valid USD balance for ${node.name}.`);
                return { ...node, amountOrBalance: amount };
              }),
            });
            onUpdate(next);
            setDrafts({});
            balancesDirty(false);
            setBalanceNotice(
              'Starting balances applied to Overview, Node Graph, cash flow and new simulations. Check workspace save status for persistence.',
            );
          } catch (error) {
            setBalanceNotice(
              error instanceof Error ? error.message : 'Starting balances could not be applied.',
            );
          }
        }}
      >
        <h3 className="text-base font-semibold text-text">Scenario starting balances</h3>
        <p className="text-sm text-muted">
          Enter USD amounts for the graph accounts used by your forecasts. Stock holdings are
          managed separately in Investments. These changes update the current scenario, not
          previously saved simulation results.
        </p>
        {nodes.length ? (
          <>
            <div className="grid gap-4 sm:grid-cols-2">
              {nodes.map((node) => (
                <label key={node.id} className="space-y-1 text-sm text-muted">
                  <span className="block">
                    {node.name} · {node.nodeType.toLowerCase()}{' '}
                    {node.scenarioKind === 'what-if' ? '· What-if' : ''}{' '}
                    {node.disabled ? '· Disabled' : ''} (USD)
                  </span>
                  <input
                    className={field}
                    type="number"
                    name={node.id}
                    value={drafts[node.id] ?? String(node.amountOrBalance)}
                    onChange={(event) => setDrafts({ ...drafts, [node.id]: event.target.value })}
                    min={['CHECKING', 'SAVINGS'].includes(node.nodeType) ? -1e12 : 0}
                    max={1e12}
                    step="any"
                    required
                  />
                  <span className="block text-xs">
                    Current saved balance: {display.dollars(node.amountOrBalance)}
                  </span>
                </label>
              ))}
            </div>
            <button className={action}>Apply starting balances</button>
          </>
        ) : (
          <p className="text-sm text-muted">
            Add a checking, savings, investment, debt or asset node in Node Graph to edit its
            balance here.
          </p>
        )}
        <p role="status" className="text-sm text-muted">
          {balanceNotice}
        </p>
        {storageStatus && (
          <p role="status" className="text-xs text-muted">
            {storageStatus}
          </p>
        )}
      </form>
    </>
  );
}
