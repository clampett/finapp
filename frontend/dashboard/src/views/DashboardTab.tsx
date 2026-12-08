import type { GraphData, View } from '../common/finance';
import { dollars, money } from '../common/finance';
import { FinancialGoals } from '../investing/FinancialGoals';
import type { Holding } from '../investing/portfolio';
import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { useSearchTarget, revealSearchElement } from '../search/SearchNavigation';
import { overviewCsv, overviewInsights } from '../common/overview-insights';
import type { OverviewLayout } from '../common/overview-layout';
import { BalanceBridge, BudgetCompass } from '../common/OverviewGraphics';
import { downloadCsv } from '../common/csv-export';
const OverviewComposition = lazy(() => import('../common/OverviewComposition'));
const OverviewBudgetDisplay = lazy(() =>
  import('./OverviewBudgetDisplay').then((m) => ({ default: m.OverviewBudgetDisplay })),
);
const OverviewInvestingDisplay = lazy(() =>
  import('./OverviewInvestingDisplay').then((m) => ({ default: m.OverviewInvestingDisplay })),
);

interface DashboardTabProps {
  graph: GraphData;
  portfolioValue?: number;
  goalsStorageKey: string;
  holdings?: Holding[];
  dividendFlows?: { kind: string; amount: number; frequency: string; interval_count: number }[];
  userId?: number;
  demo?: boolean;
  layout?: OverviewLayout;
  onNavigate?: (view: View) => void;
}

// Connected the overview's new graphics to the canonical real plan, without generating historical performance.
export function DashboardTab({
  graph,
  portfolioValue = 0,
  goalsStorageKey,
  holdings = [],
  dividendFlows = [],
  userId = 0,
  demo = false,
  layout = 'default',
  onNavigate,
}: DashboardTabProps) {
  const model = useMemo(() => overviewInsights(graph, portfolioValue), [graph, portfolioValue]);
  const { t } = model;
  const [paused, setPaused] = useState(false);
  const searchTarget = useSearchTarget('overview');
  useEffect(() => {
    if (layout === 'default' && searchTarget?.section === 'goals')
      revealSearchElement(document.querySelector<HTMLElement>('.ov-goals'));
  }, [layout, searchTarget]);
  if (layout === 'budgeting') {
    return (
      <div className={`ov-workspace ${paused ? 'ov-paused' : ''}`}>
        <Suspense
          fallback={
            <div className="ov-panel" role="status">
              Loading budgeting overview…
            </div>
          }
        >
          <OverviewBudgetDisplay
            model={model}
            userId={userId}
            demo={demo}
            portfolioValue={portfolioValue}
            goalsStorageKey={goalsStorageKey}
            holdings={holdings}
            paused={paused}
            onTogglePause={() => setPaused((p) => !p)}
            onNavigate={onNavigate}
          />
        </Suspense>
      </div>
    );
  }
  if (layout === 'investing') {
    return (
      <div className={`ov-workspace ${paused ? 'ov-paused' : ''}`}>
        <Suspense
          fallback={
            <div className="ov-panel" role="status">
              Loading portfolio overview…
            </div>
          }
        >
          <OverviewInvestingDisplay
            model={model}
            userId={userId}
            demo={demo}
            portfolioValue={portfolioValue}
            goalsStorageKey={goalsStorageKey}
            holdings={holdings}
            dividendFlows={dividendFlows}
            paused={paused}
            onTogglePause={() => setPaused((p) => !p)}
            onNavigate={onNavigate}
          />
        </Suspense>
      </div>
    );
  }
  return (
    <div className={`ov-workspace ${paused ? 'ov-paused' : ''}`}>
      <header className="ov-hero ov-reveal">
        <div>
          <p className="ov-eyebrow">
            <span className="ov-live-dot" />
            ACCOUNT SUMMARY
          </p>
          <h1>Financial overview</h1>
          <p>Review balances, monthly commitments and progress toward your goals.</p>
          <div className="ov-actions">
            <button
              className="ov-button"
              type="button"
              aria-pressed={paused}
              onClick={() => setPaused(!paused)}
            >
              {paused ? 'Resume motion' : 'Pause motion'}
            </button>
            <button
              className="ov-button"
              type="button"
              onClick={() => downloadCsv(overviewCsv(model), 'finapp-overview-snapshot.csv')}
            >
              Export snapshot CSV ↓
            </button>
          </div>
        </div>
        <div className="ov-balance-visual">
          <div className="ov-orbit" aria-hidden="true" />
          <span>YOUR NET WORTH</span>
          <strong className={t.netWorth < 0 ? 'negative text-coral' : 'positive text-mint'}>
            {money(t.netWorth, true)}
          </strong>
          <small>{model.activeCount} active plan nodes · available portfolio valuation</small>
          <div className="ov-balance-track" aria-hidden="true">
            <i style={{ width: `${model.assetShare * 100}%` }} />
            <b style={{ width: `${(t.assets + t.debt > 0 ? 1 - model.assetShare : 0) * 100}%` }} />
          </div>
          <dl>
            <div>
              <dt>Assets</dt>
              <dd>{dollars(t.assets)}</dd>
            </div>
            <div>
              <dt>Liabilities</dt>
              <dd>{dollars(t.debt)}</dd>
            </div>
          </dl>
        </div>
      </header>
      <div className="ov-metrics grid gap-3.5">
        {[
          {
            label: 'Total assets',
            value: t.assets,
            hint: 'Cash, investments, holdings & property',
            tone: 'mint',
          },
          {
            label: 'Outstanding liabilities',
            value: t.debt,
            hint: 'Loan balances and overdrafts',
            tone: 'coral',
          },
          {
            label: 'Monthly take-home',
            value: t.takeHome,
            hint: 'After your selected tax estimate',
            tone: 'blue',
          },
          {
            label: t.surplus < 0 ? 'Monthly funding gap' : 'Available after bills',
            value: Math.abs(t.surplus),
            hint: 'Before savings and investing transfers',
            tone: t.surplus < 0 ? 'coral' : 'mint',
          },
        ].map((k) => (
          <article key={k.label} className={`ov-kpi bg-surface ov-tone-${k.tone}`}>
            <span>{k.label}</span>
            <strong>{dollars(k.value)}</strong>
            <small>{k.hint}</small>
          </article>
        ))}
      </div>
      <div className={`ov-status ${t.surplus < 0 ? 'ov-status-warning' : ''}`} role="status">
        <span aria-hidden="true">{t.surplus < 0 ? '!' : '↗'}</span>
        <div>
          <strong>
            {!model.activeCount
              ? 'No scenario data yet.'
              : t.surplus < 0
                ? 'Your current monthly plan has a funding gap.'
                : 'Your current income covers the modeled bills.'}
          </strong>
          <p>
            {!model.activeCount
              ? 'Build your scenario in Node Graph to populate this view.'
              : t.surplus < 0
                ? `${dollars(-t.surplus)} per month needs another source of funding or a change to the plan.`
                : `${dollars(t.unassigned)} stays unassigned after funded savings and investment transfers.`}
          </p>
        </div>
        {onNavigate && (
          <button type="button" className="ov-button" onClick={() => onNavigate('cashflow')}>
            View cash flow →
          </button>
        )}
      </div>
      <div className="ov-chart-grid">
        <BalanceBridge model={model} />
        <BudgetCompass model={model} />
      </div>
      <div className="ov-next-grid">
        <article className="ov-panel">
          <p className="ov-eyebrow">CASH RESERVES</p>
          <h3>Liquid reserves</h3>
          <strong className="ov-reserve-value">{dollars(model.reserves)}</strong>
          <p className="ov-note">
            {model.reserveMonths === null
              ? 'Add monthly costs to calculate coverage.'
              : `About ${model.reserveMonths.toFixed(1)} months of current required costs.`}{' '}
            Checking and savings, net of overdrafts; investments and property are excluded.
          </p>
          <div className="ov-reserve-meter" aria-hidden="true">
            <span style={{ width: `${Math.min(100, ((model.reserveMonths ?? 0) / 6) * 100)}%` }} />
          </div>
          <p className="ov-note">
            Scale: 0–6 months. A planning ratio, not guaranteed available cash.
          </p>
        </article>
        <article className="ov-panel">
          <p className="ov-eyebrow">QUICK ACCESS</p>
          <h3>Manage your plan</h3>
          <div className="ov-shortcuts">
            {[
              {
                view: 'budgeting',
                icon: '↔',
                title: 'Manage transactions',
                hint: 'Transactions, schedules and assets',
              },
              {
                view: 'graph',
                icon: '⌘',
                title: 'Edit scenario',
                hint: 'Connected nodes and simulation tools',
              },
              {
                view: 'ai',
                icon: '✧',
                title: 'Compare scenarios',
                hint: 'Compare assumptions with AI Coach',
              },
            ].map((link) => (
              <button
                key={link.view}
                type="button"
                disabled={!onNavigate}
                onClick={() => onNavigate?.(link.view as View)}
              >
                <i aria-hidden="true">{link.icon}</i>
                <span>
                  <strong>{link.title}</strong>
                  <small>{link.hint}</small>
                </span>
                <b aria-hidden="true">↗</b>
              </button>
            ))}
          </div>
        </article>
      </div>
      <Suspense
        fallback={
          <div className="ov-panel" role="status">
            Loading financial breakdown…
          </div>
        }
      >
        <OverviewComposition
          graph={model.graph}
          portfolioValue={portfolioValue}
          holdings={holdings}
        />
      </Suspense>
      <div className="ov-goals">
        <FinancialGoals
          key={goalsStorageKey}
          netWorth={t.netWorth}
          income={t.takeHome}
          storageKey={goalsStorageKey}
        />
      </div>
      <p className="ov-note">
        Current scenario snapshot · USD. Monthly figures are plan equivalents, not recorded
        transaction history. What-if alternatives remain in Node Graph.
      </p>
    </div>
  );
}
