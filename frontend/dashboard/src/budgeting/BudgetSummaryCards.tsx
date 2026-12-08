import { dollars } from '../common/finance';
import { downloadCsv } from '../common/csv-export';
import type {
  getScenarioSalary,
  getScenarioDebts,
  getScenarioBudgetComparison,
} from './budgeting-bridge';
import type { Transaction, RecurringTransaction } from './types';
import { budgetActivity, budgetActivityCsv, nextBudgetItems } from './budget-activity';
import { BudgetMovementChart, BudgetSpendingChart } from './BudgetActivityCharts';
import { budgetMonth } from './budget-validation';
import { useMemo } from 'react';

export interface BudgetSummaryCardsProps {
  currentNetWorth: number;
  currentTotals: { assets: number; debt: number; netWorth: number };
  totalPortfolioValue: number;
  scenarioSalary: ReturnType<typeof getScenarioSalary>;
  scenarioDebts: ReturnType<typeof getScenarioDebts>;
  budgetComparison: ReturnType<typeof getScenarioBudgetComparison>;
  transactions: Transaction[];
  recurring: RecurringTransaction[];
  today: string;
  startDate: string;
  endDate: string;
  search: string;
  paused: boolean;
  onPause: () => void;
  onDates: (start: string, end: string) => void;
  onAddTransaction: () => void;
  onNavigateRecords: () => void;
  onNavigateAssets: () => void;
  onNavigateRecurring: () => void;
  onImportScenarioSalary: () => void;
  onImportScenarioDebts: () => void;
}

// Presented recorded activity separately from monthly plan references and point-in-time wealth.
export function BudgetSummaryCards(props: BudgetSummaryCardsProps) {
  const {
    transactions,
    recurring,
    today,
    startDate,
    endDate,
    search,
    budgetComparison: plan,
    scenarioSalary,
    scenarioDebts,
  } = props;
  const activity = useMemo(() => budgetActivity(transactions), [transactions]);
  const upcoming = useMemo(() => nextBudgetItems(recurring, today), [recurring, today]);
  const month = budgetMonth(new Date(`${today}T12:00:00`));
  const previous = budgetMonth(
    new Date(Number(today.slice(0, 4)), Number(today.slice(5, 7)) - 2, 1),
  );
  const period =
    startDate || endDate
      ? `${startDate || 'First record'} → ${endDate || 'Latest record'}`
      : 'All recorded dates';
  const fullMonth = Boolean(
    startDate &&
    endDate &&
    startDate.slice(-2) === '01' &&
    budgetMonth(new Date(`${startDate}T12:00:00`)).end === endDate,
  );
  const planRows = [
    {
      label: 'Entered income',
      value: plan.plannedIncome,
      actual: activity.income,
      color: 'var(--color-mint)',
    },
    {
      label: 'Living costs + loans',
      value: plan.plannedTotalCommitments,
      actual: activity.expense,
      color: 'var(--ui-paint-fbbf24)',
    },
  ];
  return (
    <>
      <header className="bd-hero bd-reveal">
        <div className="bd-hero-copy">
          <p className="bd-eyebrow">
            <span className="bd-live-dot" />
            TRANSACTIONS AND BALANCES
          </p>
          <h2>Budgeting</h2>
          <p>Record income and expenses, manage recurring payments, and review spending.</p>
          <div className="bd-actions">
            <button type="button" className="bd-button bd-primary" onClick={props.onAddTransaction}>
              + Record a transaction
            </button>
            <button type="button" className="bd-button" onClick={props.onNavigateRecords}>
              View records ↓
            </button>
            <button
              type="button"
              className="bd-button"
              aria-pressed={props.paused}
              onClick={props.onPause}
            >
              {props.paused ? 'Resume motion' : 'Pause motion'}
            </button>
            <button
              type="button"
              className="bd-button"
              onClick={() =>
                downloadCsv(
                  budgetActivityCsv(transactions, startDate, endDate, search),
                  'finapp-budget-activity.csv',
                )
              }
            >
              Export activity CSV ↓
            </button>
          </div>
        </div>
        <div
          className="bd-orbit"
          aria-label={`${activity.count} recorded entries; income ${dollars(activity.income)}, expenses ${dollars(activity.expense)}`}
        >
          <div className="bd-orbit-ring" aria-hidden="true" />
          <div className="bd-orbit-satellite" aria-hidden="true" />
          <div className="bd-orbit-center">
            <span>RECORDED ENTRIES</span>
            <strong>{activity.count}</strong>
            <small>In the selected period</small>
          </div>
          <div className="bd-orbit-label bd-orbit-in">
            <span>↙ Money in</span>
            <strong>{dollars(activity.income)}</strong>
          </div>
          <div className="bd-orbit-label bd-orbit-out">
            <span>↗ Money out</span>
            <strong>{dollars(activity.expense)}</strong>
          </div>
        </div>
      </header>
      <div className="bd-report-bar">
        <div>
          <strong>Recorded activity</strong>
          <span>
            {period}
            {search ? ' · Search applied' : ''}
          </span>
        </div>
        <div className="bd-period" role="group" aria-label="Budget reporting period">
          {[
            { label: 'This month', ...month },
            { label: 'Last month', ...previous },
            { label: 'All dates', start: '', end: '' },
          ].map((p) => (
            <button
              key={p.label}
              type="button"
              aria-pressed={startDate === p.start && endDate === p.end}
              onClick={() => props.onDates(p.start, p.end)}
            >
              {p.label}
            </button>
          ))}
        </div>
      </div>
      <div className="bd-kpis bd-reveal" aria-label="Budget activity summary">
        {[
          {
            label: 'Recorded income',
            value: activity.income,
            hint: 'Money in · selected records',
            tone: 'mint',
          },
          {
            label: 'Recorded expenses',
            value: activity.expense,
            hint: 'Money out · selected records',
            tone: 'amber',
          },
          {
            label: 'Net recorded movement',
            value: activity.net,
            hint: 'Income minus expenses',
            tone: activity.net < 0 ? 'coral' : 'blue',
          },
          {
            label: 'Overall net worth',
            value: props.currentNetWorth,
            hint: 'Current scenario · not date-filtered',
            tone: props.currentNetWorth < 0 ? 'coral' : 'mint',
          },
        ].map((k) => (
          <article key={k.label} className={`bd-kpi bd-tone-${k.tone}`}>
            <span>{k.label}</span>
            <strong>{dollars(k.value)}</strong>
            <small>{k.hint}</small>
          </article>
        ))}
      </div>
      <div className="bd-chart-grid">
        <BudgetMovementChart activity={activity} />
        <BudgetSpendingChart activity={activity} />
      </div>
      <div className="bd-insight-grid">
        <article className="bd-panel bd-plan">
          <div className="bd-panel-heading">
            <div>
              <p className="bd-eyebrow">MONTHLY PLAN</p>
              <h3>Planned and recorded amounts</h3>
              <p>
                {fullMonth
                  ? 'Recorded activity versus the current monthly plan.'
                  : 'Monthly references stay separate from this activity period.'}
              </p>
            </div>
            <span className="bd-chip">Current plan</span>
          </div>
          {planRows.map((r) => (
            <div className="bd-plan-row" key={r.label}>
              <div>
                <span>{r.label}</span>
                <strong>
                  {dollars(r.value)}
                  <small> / month planned</small>
                </strong>
              </div>
              {fullMonth && (
                <>
                  <div className="bd-plan-track">
                    <span
                      style={{
                        width: `${r.value > 0 ? Math.min(100, (r.actual / r.value) * 100) : r.actual > 0 ? 100 : 0}%`,
                        background: r.color,
                      }}
                    />
                  </div>
                  <p>
                    {dollars(r.actual)} recorded
                    {r.value > 0
                      ? ` · ${((r.actual / r.value) * 100).toFixed(1)}% of plan`
                      : ' · No planned amount'}
                  </p>
                </>
              )}
            </div>
          ))}
          <p className="bd-note">
            Income is compared as entered; tax is not automatically deducted from recorded entries.
            Commitments include {dollars(scenarioDebts.totalMonthlyPayment)} in required loan
            payments. This is a reference, not a completeness score.
          </p>
          {!fullMonth && (
            <button
              className="bd-text-button"
              type="button"
              onClick={() => props.onDates(month.start, month.end)}
            >
              View this month’s activity →
            </button>
          )}
          <div className="bd-plan-actions">
            {scenarioSalary.nodes.length > 0 && (
              <button type="button" className="bd-button" onClick={props.onImportScenarioSalary}>
                Import salary
              </button>
            )}
            {scenarioDebts.nodes.length > 0 && (
              <button type="button" className="bd-button" onClick={props.onImportScenarioDebts}>
                Import loan payments
              </button>
            )}
          </div>
        </article>
        <article className="bd-panel">
          <div className="bd-panel-heading">
            <div>
              <p className="bd-eyebrow">RECURRING PAYMENTS</p>
              <h3>Upcoming payments</h3>
              <p>Across all active schedules · next saved due dates.</p>
            </div>
            <span className="bd-calendar-icon" aria-hidden="true">
              ↻
            </span>
          </div>
          <div className="bd-upcoming">
            {upcoming.slice(0, 4).map((r, i) => (
              <div key={r.id ?? i}>
                <span className={`bd-due ${r.overdue ? 'bd-due-overdue' : ''}`}>
                  {r.nextDueDate.slice(8)}
                  <small>
                    {new Date(`${r.nextDueDate}T12:00:00Z`).toLocaleDateString('en-US', {
                      month: 'short',
                      timeZone: 'UTC',
                    })}
                  </small>
                </span>
                <span>
                  <strong>{r.description}</strong>
                  <small>
                    {r.overdue
                      ? 'Overdue · not yet generated'
                      : r.dueToday
                        ? 'Due today'
                        : r.nextDueDate}{' '}
                    · {r.frequency}
                  </small>
                </span>
                <b className={r.kind === 'income' ? 'bd-mint' : ''}>
                  {r.kind === 'income' ? '+' : '−'}
                  {dollars(r.amount)}
                </b>
              </div>
            ))}
          </div>
          {!upcoming.length && (
            <div className="bd-small-empty">
              <strong>No active recurring schedules</strong>
              <p>Save repeating bills and income to see their next dates here.</p>
            </div>
          )}
          <p className="bd-note">
            Each template appears once. Due dates do not mean money has moved; generate due
            occurrences to record them.
          </p>
          <button type="button" className="bd-text-button" onClick={props.onNavigateRecurring}>
            Manage recurring transactions →
          </button>
        </article>
      </div>
      <div className="bd-wealth-strip">
        <div>
          <span className="bd-wealth-icon" aria-hidden="true">
            ◇
          </span>
          <span>
            Balances and holdings<small>Current values · independent of activity filters</small>
          </span>
        </div>
        <dl>
          <div>
            <dt>Scenario assets</dt>
            <dd>{dollars(props.currentTotals.assets)}</dd>
          </div>
          <div>
            <dt>Outstanding debt</dt>
            <dd>{dollars(props.currentTotals.debt)}</dd>
          </div>
          <div>
            <dt>Tracked holdings</dt>
            <dd>{dollars(props.totalPortfolioValue)}</dd>
          </div>
        </dl>
        <button type="button" className="bd-button" onClick={props.onNavigateAssets}>
          Manage assets →
        </button>
      </div>
    </>
  );
}
