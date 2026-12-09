import { useCurrency, CurrencyCode } from '../common/CurrencyContext';
import { useMemo, useState } from 'react';
import { typeLabel, type GraphData, type View } from '../common/finance';
import { downloadCsv } from '../common/csv-export';
import { BudgetControls } from '../workspace/BudgetControls';
import { cashFlowCsv, cashFlowModel } from './cash-flow-model';
import { AllocationRing, CashWaterfall, MoneyRiver } from './CashFlowCharts';
import './cash-flow.css';

const explanations: Record<string, string> = {
  expenses:
    'Living costs use your entered recurring amounts, or their active funding routes when connected. Weekly and annual amounts are converted to monthly equivalents.',
  payments:
    'These are required loan payments, not total debt balances. Explicit minimum overrides take priority over funding routes, followed by the existing default payment rule.',
  plannedSavings:
    'Cash savings are transfers you have scheduled to savings accounts. They move money you already own and are capped at the affordable after-bill surplus.',
  plannedInvestment:
    'Investing shows scheduled transfers to investment accounts. Existing holdings and investment returns are not counted as monthly income.',
  unassigned:
    'This is income left after bills and scheduled transfers. It stays unassigned until you choose a destination; it is not an additional income stream.',
};

// Composed one live planning view from the canonical graph shared by Budgeting, Overview and simulations.
export function CashFlowTab({
  graph,
  onUpdate,
  onNavigate,
  search,
}: {
  graph: GraphData;
  onUpdate: (graph: GraphData) => boolean;
  onNavigate: (view: View) => void;
  search: string;
}) {
  const { dollars } = useCurrency();
  const model = useMemo(() => cashFlowModel(graph), [graph]);
  const [annual, setAnnual] = useState(false),
    [paused, setPaused] = useState(false);
  const [selected, setSelected] = useState<string | null>(null),
    [filter, setFilter] = useState('all');
  const [notice, setNotice] = useState('');
  const multiplier = annual ? 12 : 1;
  const unit = annual ? 'annualized' : 'per month';
  const fmt = (value: number) => dollars(value * multiplier);
  const rows = model.rows.filter(
    ({ node }) =>
      (filter === 'all' ||
        (filter === 'transfers' && ['SAVINGS', 'INVESTMENT'].includes(node.nodeType)) ||
        node.nodeType === filter) &&
      node.name.toLowerCase().includes(search.trim().toLowerCase()),
  );
  const empty = !model.graph.nodes.some(
    (node) => !node.disabled && ['INCOME', 'EXPENSE', 'DEBT'].includes(node.nodeType),
  );
  const status = empty
    ? 'Build your monthly plan'
    : model.shortfall > 0
      ? 'Your plan needs more funding'
      : 'Your income covers your bills';
  return (
    <section
      className={`cf-workspace ${paused ? 'cf-paused' : ''}`}
      aria-label="Cash flow workspace"
    >
      <header className="cf-hero cf-reveal">
        <div>
          <p className="cf-eyebrow">
            <span className="cf-live-dot" />
            MONTHLY PLAN
          </p>
          <h2>Cash flow</h2>
          <p className="cf-subtitle">
            Review income, expenses, loan payments and planned transfers.
          </p>
        </div>
        <div className="cf-actions">
          <div className="cf-period" role="group" aria-label="Cash flow display period">
            <button type="button" aria-pressed={!annual} onClick={() => setAnnual(false)}>
              Monthly
            </button>
            <button type="button" aria-pressed={annual} onClick={() => setAnnual(true)}>
              Annualized
            </button>
          </div>
          <button
            className="cf-button"
            type="button"
            aria-pressed={paused}
            onClick={() => setPaused(!paused)}
          >
            {paused ? 'Resume motion' : 'Pause motion'}
          </button>
          <button
            type="button"
            className="cf-button"
            onClick={() => downloadCsv(cashFlowCsv(model), 'finapp-cash-flow-plan.csv')}
          >
            Export plan CSV ↓
          </button>
        </div>
      </header>
      <div className="cf-kpis cf-reveal" aria-label="Cash flow summary">
        {[
          {
            label: 'Take-home pay',
            value: model.budget.takeHome,
            hint:
              model.settings.incomeBasis === 'gross'
                ? 'After your estimated tax'
                : 'Income entered after tax',
            tone: 'mint',
          },
          {
            label: 'Living costs & loans',
            value: model.commitments,
            hint: `${fmt(model.budget.payments)} in loan payments`,
            tone: 'amber',
          },
          {
            label: 'Scheduled saving',
            value: model.budget.plannedSavings + model.budget.plannedInvestment,
            hint: `${(model.savingRate * 100).toFixed(1)}% of take-home pay`,
            tone: 'blue',
          },
          {
            label: model.shortfall ? 'Funding gap' : 'Still unassigned',
            value: model.shortfall || model.budget.unassigned,
            hint: model.shortfall
              ? 'Bills exceed take-home pay'
              : 'After bills and scheduled transfers',
            tone: model.shortfall ? 'coral' : 'mint',
          },
        ].map((item) => (
          <article className={`cf-kpi cf-tone-${item.tone}`} key={item.label}>
            <span>{item.label}</span>
            <strong>{fmt(item.value)}</strong>
            <small>
              {unit} · {item.hint}
            </small>
          </article>
        ))}
      </div>
      <div className={`cf-status ${model.shortfall ? 'cf-status-warning' : ''}`} role="status">
        <span className="cf-status-mark">{model.shortfall ? '!' : '↗'}</span>
        <div>
          <strong>{status}</strong>
          <p>
            {empty
              ? 'Add income and expenses in Node Graph to calculate cash flow.'
              : model.shortfall
                ? `${fmt(model.shortfall)} ${unit} still needs funding from reserves, reduced spending or another income source.`
                : `${fmt(model.budget.surplus)} ${unit} is available after bills, before scheduled saving.`}
          </p>
        </div>
        <button type="button" className="cf-button" onClick={() => onNavigate('graph')}>
          {empty ? 'Build in Node Graph' : 'Edit your plan'} ↗
        </button>
      </div>
      <article className="cf-panel cf-reveal">
        <div className="cf-panel-heading">
          <div>
            <p className="cf-eyebrow">ALLOCATION</p>
            <h3>Cash-flow allocation</h3>
            <p>Planned monthly amounts. Select a destination to highlight its allocation.</p>
          </div>
          <span className="cf-chip">
            {annual ? 'Current month × 12' : 'Monthly plan'} · <CurrencyCode />
          </span>
        </div>
        <MoneyRiver model={model} multiplier={multiplier} selected={selected} />
        <div className="cf-flow-legend" role="group" aria-label="Highlight a cash flow destination">
          {model.allocations.map((item) => (
            <button
              type="button"
              key={item.key}
              aria-pressed={selected === item.key}
              onClick={() => setSelected(selected === item.key ? null : item.key)}
            >
              <i style={{ background: item.color }} />
              {item.label}
            </button>
          ))}
        </div>
        {selected && (
          <div className="cf-explainer" role="status">
            <strong>{model.allocations.find((item) => item.key === selected)?.label}</strong>
            <p>{explanations[selected]}</p>
            <button type="button" className="cf-text-button" onClick={() => setSelected(null)}>
              Show all routes
            </button>
          </div>
        )}
      </article>
      <div className="cf-chart-grid-layout">
        <article className="cf-panel cf-reveal">
          <div className="cf-panel-heading">
            <div>
              <p className="cf-eyebrow">{annual ? 'ANNUALIZED TOTALS' : 'MONTHLY TOTALS'}</p>
              <h3>Income and deductions</h3>
              <p>Income less taxes, expenses, payments and transfers.</p>
            </div>
          </div>
          <CashWaterfall model={model} multiplier={multiplier} />
          <p className="cf-footnote">
            {annual
              ? 'Annualized figures hold this month’s plan constant. They are not a forecast.'
              : 'Saving transfers move money between your accounts; they are not spending.'}
          </p>
        </article>
        <article className="cf-panel cf-reveal">
          <div className="cf-panel-heading">
            <div>
              <p className="cf-eyebrow">ALLOCATION SHARES</p>
              <h3>Allocation breakdown</h3>
              <p>Shares of the total allocation shown below.</p>
            </div>
          </div>
          <div className="cf-allocation">
            <AllocationRing model={model} multiplier={multiplier} />
            <dl>
              {model.allocations.map((item) => (
                <div key={item.key}>
                  <dt>
                    <i style={{ background: item.color }} />
                    {item.label}
                  </dt>
                  <dd>
                    {fmt(item.value)}
                    <small>
                      {model.allocationTotal
                        ? ((item.value / model.allocationTotal) * 100).toFixed(1)
                        : '0.0'}
                      %
                    </small>
                  </dd>
                </div>
              ))}
            </dl>
          </div>
          {model.shortfall > 0 && (
            <p className="cf-footnote cf-warning-text">
              Allocation exceeds take-home pay by {fmt(model.shortfall)}. The difference is a
              funding gap, not extra income.
            </p>
          )}
        </article>
      </div>
      <div className="cf-detail-grid">
        <article className="cf-panel">
          <p className="cf-eyebrow">CASH RESERVES</p>
          <h3>Reserve coverage</h3>
          <div className="cf-reserve">
            <span>Liquid reserves</span>
            <strong>{dollars(model.reserve)}</strong>
          </div>
          <p className="cf-footnote">
            {model.reserveMonths === null
              ? 'Add monthly costs to calculate reserve coverage.'
              : `About ${model.reserveMonths.toFixed(1)} months of current living costs and required loan payments.`}{' '}
            Based on checking and savings, net of overdrafts. Investments and property are excluded.
          </p>
          <div className="cf-meter" aria-hidden="true">
            <span style={{ width: `${Math.min(100, ((model.reserveMonths ?? 0) / 6) * 100)}%` }} />
          </div>
          <p className="cf-footnote">
            Scale: 0–6 months of coverage. This is a planning ratio, not a liquidity guarantee.
          </p>
          <button type="button" className="cf-text-button" onClick={() => onNavigate('budgeting')}>
            Review recorded transactions →
          </button>
        </article>
        <article className="cf-panel">
          <p className="cf-eyebrow">ASSUMPTIONS</p>
          <h3>Income and tax settings</h3>
          <p className="cf-footnote">
            These controls update the same income and tax assumptions used by the graph and
            simulations.
          </p>
          <BudgetControls
            graph={model.graph}
            compact
            onChange={(assumptions) => onUpdate({ ...graph, assumptions })}
          />
          {model.budget.overcommitted && (
            <p className="cf-warning-text">
              Scheduled transfers exceed what is affordable. This view shows the funded amounts,
              using the same proportional caps as the simulation engine.
            </p>
          )}
          <p className="cf-footnote">
            What-if alternatives stay in Node Graph. This tab shows the real plan, including
            disabled flows you can turn back on.
          </p>
        </article>
      </div>
      <article className="cf-panel cf-reveal">
        <div className="cf-panel-heading">
          <div>
            <p className="cf-eyebrow">ACCOUNTS</p>
            <h3>Cash-flow items</h3>
            <p>
              Switch flows on or off and watch the charts respond. Changes also update your graph
              and forecasts.
            </p>
          </div>
          <label className="cf-filter">
            Show
            <select
              aria-label="Filter cash flows"
              value={filter}
              onChange={(event) => setFilter(event.target.value)}
            >
              <option value="all">All flows</option>
              <option value="INCOME">Income</option>
              <option value="EXPENSE">Living costs</option>
              <option value="DEBT">Loan payments</option>
              <option value="transfers">Savings & investing</option>
            </select>
          </label>
        </div>
        {search && (
          <p className="cf-footnote">
            Search filters this list; charts and totals still describe the full plan.
          </p>
        )}
        <div className="cf-table-scroll">
          <table className="cf-table">
            <thead>
              <tr>
                <th>Flow</th>
                <th>Type</th>
                <th>{annual ? 'Annualized amount' : 'Monthly amount'}</th>
                <th>Included in plan</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ node, amount }) => (
                <tr key={node.id} className={node.disabled ? 'cf-row-paused' : ''}>
                  <td>
                    <strong>{node.name}</strong>
                    <small>
                      {node.disabled
                        ? 'Paused'
                        : node.frequency && node.frequency !== 'monthly'
                          ? `${node.frequency} amount, normalized monthly`
                          : ['SAVINGS', 'INVESTMENT'].includes(node.nodeType)
                            ? 'Funded scheduled transfer'
                            : 'Recurring plan amount'}
                    </small>
                  </td>
                  <td>{node.nodeType === 'DEBT' ? 'Loan payment' : typeLabel(node.nodeType)}</td>
                  <td>{fmt(amount)}</td>
                  <td>
                    <label className="cf-switch">
                      <input
                        type="checkbox"
                        aria-label={`Include ${node.name}`}
                        checked={!node.disabled}
                        onChange={() => {
                          const enabled = Boolean(node.disabled);
                          if (
                            onUpdate({
                              ...graph,
                              nodes: graph.nodes.map((item) =>
                                item.id === node.id ? { ...item, disabled: !enabled } : item,
                              ),
                            })
                          )
                            setNotice(
                              `${node.name} ${enabled ? 'included' : 'paused'}. All charts reflect the updated plan.`,
                            );
                        }}
                      />
                      <span aria-hidden="true" />
                      <span>{node.disabled ? 'Paused' : 'Included'}</span>
                    </label>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!rows.length && (
          <div className="cf-empty">
            {model.rows.length
              ? 'No flows match this filter. Choose All flows or adjust your search.'
              : 'Your plan is empty. Add income, costs or scheduled transfers in Node Graph.'}
          </div>
        )}
        <p className="cf-footnote" role="status">
          {notice ||
            'Amounts are planning equivalents, not bank transactions or a cash account balance.'}
        </p>
      </article>
    </section>
  );
}
