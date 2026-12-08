import { dollars } from '../common/finance';
import {
  BUDGET_STRATEGY_PRESETS,
  strategyFromPreset,
  strategyFromStocksAssetsPct,
  strategyFromTransactionsPct,
} from './budget-strategy';
import type {
  BudgetStrategyConfig,
  BudgetStrategyEvaluation,
  BudgetStrategyId,
} from './budget-strategy';

export interface BudgetStrategyCardProps {
  config: BudgetStrategyConfig;
  evaluation: BudgetStrategyEvaluation;
  onChangeConfig: (next: BudgetStrategyConfig) => void;
  onResetDefault: () => void;
}

function formatDeltaPts(delta: number): string {
  if (Math.abs(delta) < 0.05) return 'On target (0.0 pts)';
  const sign = delta > 0 ? '+' : '−';
  return `${sign}${Math.abs(delta).toFixed(1)} pts vs target`;
}

export function BudgetStrategyCard({
  config,
  evaluation,
  onChangeConfig,
  onResetDefault,
}: BudgetStrategyCardProps) {
  const activePreset = BUDGET_STRATEGY_PRESETS.find((p) => p.id === config.strategyId);
  const isDefault =
    config.strategyId === 'balanced_60_40' &&
    config.transactionsPct === 60 &&
    config.stocksAssetsPct === 40;

  return (
    <section className="bd-panel bd-reveal bd-strategy" aria-labelledby="budget-strategy-heading">
      <div className="bd-panel-heading">
        <div>
          <p className="bd-eyebrow">BUDGETING STRATEGY</p>
          <h3 id="budget-strategy-heading">Strategy &amp; allocation accuracy</h3>
          <p>
            Select a target split between transactions &amp; recurring expenses and stocks &amp;
            personal assets, and track how closely your current numbers match.
          </p>
        </div>
        <span
          className={`bd-strategy-badge bd-strategy-status-${evaluation.status}`}
          role="status"
          aria-live="polite"
        >
          {evaluation.hasData && evaluation.accuracyPct !== null
            ? `${evaluation.accuracyPct.toFixed(1)}% accurate · ${evaluation.statusLabel}`
            : evaluation.statusLabel}
        </span>
      </div>

      <div className="bd-strategy-controls">
        <label className="bd-strategy-field">
          <span>Budgeting strategy</span>
          <select
            aria-label="Budgeting strategy"
            value={config.strategyId}
            onChange={(e) =>
              onChangeConfig(strategyFromPreset(e.target.value as BudgetStrategyId, config))
            }
          >
            {BUDGET_STRATEGY_PRESETS.map((preset) => (
              <option key={preset.id} value={preset.id}>
                {preset.label}
              </option>
            ))}
            <option value="custom">
              Custom ({config.transactionsPct}% / {config.stocksAssetsPct}%)
            </option>
          </select>
        </label>

        <div className="bd-strategy-slider-group">
          <div className="bd-strategy-slider-header">
            <span>Target split slider</span>
            <strong>
              {config.transactionsPct}% Transactions / {config.stocksAssetsPct}% Stocks &amp; Assets
            </strong>
          </div>
          <input
            type="range"
            min={0}
            max={100}
            step={1}
            value={config.transactionsPct}
            aria-label="Target percentage for transactions and recurring expenses"
            onChange={(e) => onChangeConfig(strategyFromTransactionsPct(Number(e.target.value)))}
          />
        </div>

        <div className="bd-strategy-pct-pair">
          <label className="bd-strategy-field">
            <span>Transactions &amp; recurring (%)</span>
            <input
              type="number"
              min={0}
              max={100}
              step={1}
              value={config.transactionsPct}
              aria-label="Transactions and recurring percentage"
              onChange={(e) => onChangeConfig(strategyFromTransactionsPct(Number(e.target.value)))}
            />
          </label>
          <label className="bd-strategy-field">
            <span>Stocks &amp; assets (%)</span>
            <input
              type="number"
              min={0}
              max={100}
              step={1}
              value={config.stocksAssetsPct}
              aria-label="Stocks and assets percentage"
              onChange={(e) => onChangeConfig(strategyFromStocksAssetsPct(Number(e.target.value)))}
            />
          </label>
        </div>

        <button
          type="button"
          className="bd-button bd-strategy-reset"
          disabled={isDefault}
          onClick={onResetDefault}
        >
          Reset 60/40
        </button>
      </div>

      <p className="bd-strategy-desc">
        {activePreset
          ? activePreset.description
          : `Custom allocation targeting ${config.transactionsPct}% transactions & recurring expenses and ${config.stocksAssetsPct}% stocks & assets.`}
      </p>

      <div className="bd-strategy-bars" aria-label="Target versus actual allocation comparison">
        <div className="bd-strategy-bar-row">
          <div className="bd-strategy-bar-meta">
            <span>Target split</span>
            <span>
              {config.transactionsPct}% Transactions &amp; recurring · {config.stocksAssetsPct}%
              Stocks &amp; assets
            </span>
          </div>
          <div
            className="bd-strategy-track"
            role="img"
            aria-label={`Target ${config.transactionsPct}% transactions and ${config.stocksAssetsPct}% stocks and assets`}
          >
            <span className="bd-strategy-fill-tx" style={{ width: `${config.transactionsPct}%` }} />
            <span
              className="bd-strategy-fill-assets"
              style={{ width: `${config.stocksAssetsPct}%` }}
            />
          </div>
        </div>

        <div className="bd-strategy-bar-row">
          <div className="bd-strategy-bar-meta">
            <span>Actual split</span>
            <span>
              {evaluation.hasData
                ? `${evaluation.actualTransactionsPct.toFixed(1)}% Transactions & recurring · ${evaluation.actualStocksAssetsPct.toFixed(1)}% Stocks & assets`
                : 'No recorded amounts yet'}
            </span>
          </div>
          <div
            className="bd-strategy-track"
            role="img"
            aria-label={
              evaluation.hasData
                ? `Actual ${evaluation.actualTransactionsPct.toFixed(1)}% transactions and ${evaluation.actualStocksAssetsPct.toFixed(1)}% stocks and assets`
                : 'Actual allocation has no recorded data yet'
            }
          >
            {evaluation.hasData && (
              <>
                <span
                  className="bd-strategy-fill-tx"
                  style={{ width: `${evaluation.actualTransactionsPct}%` }}
                />
                <span
                  className="bd-strategy-fill-assets"
                  style={{ width: `${evaluation.actualStocksAssetsPct}%` }}
                />
              </>
            )}
          </div>
        </div>
      </div>

      <div className="bd-strategy-metrics">
        <article className="bd-strategy-metric bd-strategy-metric-accuracy">
          <span>Strategy accuracy</span>
          <strong>
            {evaluation.hasData && evaluation.accuracyPct !== null
              ? `${evaluation.accuracyPct.toFixed(1)}%`
              : '—'}
          </strong>
          <small>
            {!evaluation.hasData
              ? 'Add expenses, recurring bills, stocks, or assets to score accuracy.'
              : evaluation.deviationPts === 0
                ? 'Exact match with your selected strategy.'
                : `${evaluation.deviationPts.toFixed(1)} percentage points away from ${config.transactionsPct}/${config.stocksAssetsPct} target.`}
          </small>
        </article>

        <article className="bd-strategy-metric">
          <div className="bd-strategy-metric-head">
            <span>
              <i className="bd-strategy-dot bd-strategy-dot-tx" aria-hidden="true" />
              Transactions &amp; recurring
            </span>
            <small>
              {evaluation.hasData ? formatDeltaPts(evaluation.transactionsDeltaPts) : '—'}
            </small>
          </div>
          <strong>{dollars(evaluation.transactionsTotalDollars)}</strong>
          <small>
            {evaluation.hasData
              ? `Actual ${evaluation.actualTransactionsPct.toFixed(1)}% vs ${config.transactionsPct}% target · `
              : ''}
            {dollars(evaluation.recordedTransactionsDollars)} one-off +{' '}
            {dollars(evaluation.recurringMonthlyDollars)}/mo recurring
          </small>
        </article>

        <article className="bd-strategy-metric">
          <div className="bd-strategy-metric-head">
            <span>
              <i className="bd-strategy-dot bd-strategy-dot-assets" aria-hidden="true" />
              Stocks &amp; assets
            </span>
            <small>
              {evaluation.hasData ? formatDeltaPts(evaluation.stocksAssetsDeltaPts) : '—'}
            </small>
          </div>
          <strong>{dollars(evaluation.stocksAssetsTotalDollars)}</strong>
          <small>
            {evaluation.hasData
              ? `Actual ${evaluation.actualStocksAssetsPct.toFixed(1)}% vs ${config.stocksAssetsPct}% target · `
              : ''}
            {dollars(evaluation.stocksDollars)} stocks + {dollars(evaluation.assetsDollars)}{' '}
            personal assets
          </small>
        </article>
      </div>

      <p className="bd-note">
        {evaluation.hasData
          ? `At your current ${dollars(evaluation.combinedTotalDollars)} combined total, a ${config.transactionsPct}/${config.stocksAssetsPct} split equals ${dollars(evaluation.targetTransactionsDollars)} in transactions & recurring and ${dollars(evaluation.targetStocksAssetsDollars)} in stocks & assets. Active recurring templates are normalized to monthly amounts and not double-counted when occurrences are generated.`
          : 'Record an expense transaction, add a recurring bill, track a stock position, or add a personal asset below to measure how closely you follow your selected strategy.'}
      </p>
    </section>
  );
}
