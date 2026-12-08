import { lazy, Suspense, useEffect, useMemo } from 'react';
import { dollars, money, type View } from '../common/finance';
import { downloadCsv } from '../common/csv-export';
import { overviewCsv, type overviewInsights } from '../common/overview-insights';
import { BudgetCompass } from '../common/OverviewGraphics';
import { useOverviewBudgetSnapshot } from '../common/useOverviewBudgetSnapshot';
import { revealSearchElement, useSearchTarget } from '../search/SearchNavigation';
import { BudgetMovementChart } from '../budgeting/BudgetActivityCharts';
import { budgetActivity, nextBudgetItems } from '../budgeting/budget-activity';
import { localBudgetDate } from '../budgeting/budget-validation';
import {
  budgetStrategyLabel,
  evaluateBudgetStrategy,
  loadBudgetStrategy,
} from '../budgeting/budget-strategy';
import { FinancialGoals } from '../investing/FinancialGoals';
import type { Holding } from '../investing/portfolio';

const OverviewComposition = lazy(() => import('../common/OverviewComposition'));

type OverviewModel = ReturnType<typeof overviewInsights>;

interface OverviewBudgetDisplayProps {
  model: OverviewModel;
  userId: number;
  demo: boolean;
  portfolioValue: number;
  goalsStorageKey: string;
  holdings: Holding[];
  paused: boolean;
  onTogglePause: () => void;
  onNavigate?: (view: View) => void;
}

export function OverviewBudgetDisplay({
  model,
  userId,
  demo,
  portfolioValue,
  goalsStorageKey,
  holdings,
  paused,
  onTogglePause,
  onNavigate,
}: OverviewBudgetDisplayProps) {
  const { t } = model;
  const today = localBudgetDate();
  const budget = useOverviewBudgetSnapshot(userId, demo, model.graph, true);
  const searchTarget = useSearchTarget('overview');
  useEffect(() => {
    if (searchTarget?.section === 'goals')
      revealSearchElement(document.querySelector<HTMLElement>('.ov-goals'));
  }, [searchTarget]);
  const activity = useMemo(() => budgetActivity(budget.transactions), [budget.transactions]);
  const upcoming = useMemo(
    () => nextBudgetItems(budget.recurring, today),
    [budget.recurring, today],
  );

  const strategyConfig = useMemo(() => loadBudgetStrategy(userId, demo), [userId, demo]);
  const strategyEval = useMemo(
    () =>
      evaluateBudgetStrategy({
        transactions: budget.transactions,
        recurring: budget.recurring,
        totalPortfolioValue: portfolioValue,
        graphNodes: model.graph.nodes,
        config: strategyConfig,
      }),
    [budget.transactions, budget.recurring, portfolioValue, model.graph.nodes, strategyConfig],
  );

  const plannedTransfers = t.plannedSavings + t.plannedInvestment;
  const allocationDenominator = Math.max(
    1,
    t.takeHome,
    model.commitments + plannedTransfers + t.unassigned,
  );
  const committedPct = (model.commitments / allocationDenominator) * 100;
  const transfersPct = (plannedTransfers / allocationDenominator) * 100;
  const unassignedPct = (Math.max(0, t.unassigned) / allocationDenominator) * 100;

  return (
    <>
      <header className="ov-hero ov-hero-budget ov-reveal">
        <div>
          <p className="ov-eyebrow">
            <span className="ov-live-dot" />
            BUDGETING &amp; CASH FLOW FOCUS
          </p>
          <h1>Monthly budget overview</h1>
          <p>
            Track take-home allocation, recorded income and spending, upcoming bills, and your
            budgeting strategy.
          </p>
          <div className="ov-actions">
            {onNavigate && (
              <button
                className="ov-button ov-button-accent"
                type="button"
                onClick={() => onNavigate('budgeting')}
              >
                Open budgeting →
              </button>
            )}
            {onNavigate && (
              <button className="ov-button" type="button" onClick={() => onNavigate('cashflow')}>
                View cash flow →
              </button>
            )}
            <button
              className="ov-button"
              type="button"
              aria-pressed={paused}
              onClick={onTogglePause}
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
        <div className="ov-balance-visual ov-budget-visual">
          <div className="ov-orbit" aria-hidden="true" />
          <span>{t.surplus < 0 ? 'MONTHLY FUNDING GAP' : 'AVAILABLE AFTER BILLS'}</span>
          <strong className={t.surplus < 0 ? 'negative text-coral' : 'positive text-mint'}>
            {money(Math.abs(t.surplus), true)}
          </strong>
          <small>
            {dollars(t.takeHome)} take-home · {dollars(model.commitments)} required commitments
          </small>
          <div
            className="ov-segmented-track"
            aria-label={`Monthly allocation: ${committedPct.toFixed(0)}% bills and loans, ${transfersPct.toFixed(0)}% planned transfers, ${unassignedPct.toFixed(0)}% unassigned`}
          >
            <i style={{ width: `${committedPct}%` }} title="Bills & loans" />
            <em style={{ width: `${transfersPct}%` }} title="Savings & investing transfers" />
            <b style={{ width: `${unassignedPct}%` }} title="Unassigned cash" />
          </div>
          <dl>
            <div>
              <dt>Bills &amp; loans</dt>
              <dd>{dollars(model.commitments)}</dd>
            </div>
            <div>
              <dt>Transfers</dt>
              <dd>{dollars(plannedTransfers)}</dd>
            </div>
            <div>
              <dt>Unassigned</dt>
              <dd>{dollars(t.unassigned)}</dd>
            </div>
          </dl>
        </div>
      </header>

      <div className="ov-metrics grid gap-3.5">
        {[
          {
            label: 'Monthly take-home',
            value: t.takeHome,
            hint: 'After your selected tax estimate',
            tone: 'blue',
          },
          {
            label: 'Bills & required loans',
            value: model.commitments,
            hint: `${dollars(t.expenses)} living + ${dollars(t.payments)} debt`,
            tone: model.coverage !== null && model.coverage > 1 ? 'coral' : 'amber',
          },
          {
            label: 'Recorded net activity',
            value: activity.net,
            displayValue: !budget.loaded
              ? '—'
              : budget.transactionsError
                ? 'Unavailable'
                : undefined,
            hint: !budget.loaded
              ? 'Loading ledger records…'
              : budget.transactionsError
                ? 'Could not load ledger records right now'
                : `${activity.count} recorded ${activity.count === 1 ? 'entry' : 'entries'}`,
            tone: budget.transactionsError ? 'amber' : activity.net < 0 ? 'coral' : 'mint',
          },
          {
            label: 'Liquid reserves',
            value: model.reserves,
            hint:
              model.reserveMonths === null
                ? 'Add monthly costs to compute runway'
                : `${model.reserveMonths.toFixed(1)} months of required costs`,
            tone: 'mint',
          },
        ].map((k) => (
          <article key={k.label} className={`ov-kpi bg-surface ov-tone-${k.tone}`}>
            <span>{k.label}</span>
            <strong>{k.displayValue ?? dollars(k.value)}</strong>
            <small>{k.hint}</small>
          </article>
        ))}
      </div>

      <div className={`ov-status ${t.surplus < 0 ? 'ov-status-warning' : ''}`} role="status">
        <span aria-hidden="true">{t.surplus < 0 ? '!' : '⇄'}</span>
        <div>
          <strong>
            {t.surplus < 0
              ? `Monthly funding gap of ${dollars(-t.surplus)}`
              : `${dollars(t.unassigned)} remains unassigned each month`}
          </strong>
          <p>
            {strategyEval.hasData
              ? `Strategy (${budgetStrategyLabel(strategyConfig)}): ${strategyEval.statusLabel} · ${strategyEval.actualTransactionsPct.toFixed(1)}% transactions vs ${strategyEval.targetTransactionsPct}% target.`
              : budget.transactionsError
                ? 'Recorded ledger is currently unavailable.'
                : `Recorded ledger: ${dollars(activity.income)} in, ${dollars(activity.expense)} out.`}
          </p>
        </div>
        {onNavigate && (
          <button type="button" className="ov-button" onClick={() => onNavigate('budgeting')}>
            Manage ledger →
          </button>
        )}
      </div>

      <div className="ov-chart-grid">
        {!budget.loaded ? (
          <article className="ov-panel" role="status">
            <p className="ov-eyebrow">RECORDED ACTIVITY</p>
            <h3>Recorded income and expenses</h3>
            <p className="ov-note">Loading recorded budget activity…</p>
          </article>
        ) : budget.transactionsError ? (
          <article className="ov-panel" role="status">
            <p className="ov-eyebrow">RECORDED ACTIVITY</p>
            <h3>Recorded income and expenses</h3>
            <p className="ov-note">Could not load recorded budget activity right now.</p>
          </article>
        ) : (
          <BudgetMovementChart activity={activity} />
        )}
        <BudgetCompass model={model} />
      </div>

      <div className="ov-next-grid">
        <article className="ov-panel ov-reveal">
          <div className="ov-panel-heading">
            <div>
              <p className="ov-eyebrow">RECURRING SCHEDULE</p>
              <h3>Upcoming bills &amp; income</h3>
              <p>Next due dates across active recurring templates.</p>
            </div>
            <span className="ov-chip">{upcoming.length} active</span>
          </div>
          {upcoming.length > 0 ? (
            <div className="bd-upcoming">
              {upcoming.slice(0, 4).map((item, i) => (
                <div key={item.id ?? `${item.description}-${i}`}>
                  <span className={`bd-due ${item.overdue ? 'bd-due-overdue' : ''}`}>
                    {item.nextDueDate.slice(8)}
                    <small>
                      {new Date(`${item.nextDueDate}T12:00:00Z`).toLocaleDateString('en-US', {
                        month: 'short',
                        timeZone: 'UTC',
                      })}
                    </small>
                  </span>
                  <span>
                    <strong>{item.description}</strong>
                    <small>
                      {item.overdue
                        ? 'Overdue · not yet generated'
                        : item.dueToday
                          ? 'Due today'
                          : item.nextDueDate}{' '}
                      · {item.frequency}
                    </small>
                  </span>
                  <b className={item.kind === 'income' ? 'bd-mint' : ''}>
                    {item.kind === 'income' ? '+' : '−'}
                    {dollars(item.amount)}
                  </b>
                </div>
              ))}
            </div>
          ) : (
            <p className="ov-note">
              {budget.recurringError
                ? 'Could not load recurring schedules right now.'
                : 'No active recurring schedules yet. Add repeating bills or paychecks in Budgeting.'}
            </p>
          )}
          {onNavigate && (
            <button
              type="button"
              className="ov-link-button"
              onClick={() => onNavigate('budgeting')}
            >
              Manage recurring transactions →
            </button>
          )}
        </article>

        <article className="ov-panel ov-reveal">
          <div className="ov-panel-heading">
            <div>
              <p className="ov-eyebrow">SPENDING &amp; STRATEGY</p>
              <h3>Top spending &amp; target split</h3>
              <p>
                Recorded expense categories alongside your {budgetStrategyLabel(strategyConfig)}{' '}
                split.
              </p>
            </div>
            <span className="ov-chip">{strategyEval.statusLabel}</span>
          </div>

          <div className="ov-strategy-bar">
            <div className="ov-strategy-labels">
              <span>
                Transactions &amp; recurring:{' '}
                <strong>
                  {strategyEval.hasData ? `${strategyEval.actualTransactionsPct.toFixed(1)}%` : '—'}
                </strong>
              </span>
              <span>Target: {strategyEval.targetTransactionsPct}%</span>
            </div>
            <div className="ov-reserve-meter" aria-hidden="true">
              <span
                style={{
                  width: `${strategyEval.hasData ? Math.min(100, strategyEval.actualTransactionsPct) : strategyEval.targetTransactionsPct}%`,
                }}
              />
            </div>
          </div>

          {activity.spending.length > 0 ? (
            <div className="ov-category-bars">
              {activity.spending.slice(0, 4).map((cat) => {
                const pct = activity.expense > 0 ? (cat.value / activity.expense) * 100 : 0;
                return (
                  <div key={cat.id} className="ov-category-item">
                    <div className="ov-category-row">
                      <span>
                        <i style={{ background: cat.color }} aria-hidden="true" />
                        {cat.name}
                      </span>
                      <strong>
                        {dollars(cat.value)} <small>({pct.toFixed(0)}%)</small>
                      </strong>
                    </div>
                    <div className="ov-category-track" aria-hidden="true">
                      <span style={{ width: `${pct}%`, background: cat.color }} />
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="ov-note">
              {budget.transactionsError
                ? 'Could not load recorded expenses right now.'
                : 'No recorded expenses yet. Category spending bars appear as you log transactions.'}
            </p>
          )}

          {onNavigate && (
            <button
              type="button"
              className="ov-link-button"
              onClick={() => onNavigate('budgeting')}
            >
              Adjust strategy &amp; expenses →
            </button>
          )}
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
          initialMode="budget"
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
        Current scenario snapshot · USD. Recorded activity reflects saved ledger entries while
        monthly plan figures reflect active scenario nodes.
      </p>
    </>
  );
}
