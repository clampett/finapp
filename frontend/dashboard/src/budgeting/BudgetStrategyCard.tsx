import { useMemo, useState } from 'react';
import { dollars } from '../common/finance';
import type { GraphNode } from '../common/finance';
import {
  BUDGET_STRATEGY_PRESETS,
  DEFAULT_BUDGET_STRATEGY,
  budgetStrategyLabel,
  evaluateBudgetStrategy,
  loadSavedBudgetStrategy,
  normalizeBudgetStrategyConfig,
  saveBudgetStrategy,
  strategyFromPreset,
  strategyFromStocksAssetsPct,
  strategyFromTransactionsPct,
} from './budget-strategy';
import type {
  BudgetStrategyConfig,
  BudgetStrategyEvaluation,
  BudgetStrategyId,
} from './budget-strategy';
import type { RecurringTransaction, Transaction } from './types';

export interface BudgetStrategyCardProps {
  savedConfig: BudgetStrategyConfig | null;
  draftConfig: BudgetStrategyConfig;
  evaluation: BudgetStrategyEvaluation;
  isSelecting: boolean;
  saveError?: string | null;
  onChangeDraft: (next: BudgetStrategyConfig) => void;
  onSaveStrategy: (next: BudgetStrategyConfig) => void;
  onStartChangeStrategy: () => void;
  onCancelChangeStrategy: () => void;
  onResetDraftDefault: () => void;
}

function PctNumberInput({
  value,
  ariaLabel,
  onCommit,
}: {
  value: number;
  ariaLabel: string;
  onCommit: (next: number) => void;
}) {
  const [draftText, setDraftText] = useState<string | null>(null);
  return (
    <input
      type="number"
      min={0}
      max={100}
      step={1}
      value={draftText ?? String(value)}
      aria-label={ariaLabel}
      onChange={(e) => {
        const raw = e.target.value;
        setDraftText(raw);
        if (raw.trim() === '') return;
        const num = Number(raw);
        if (Number.isFinite(num)) onCommit(num);
      }}
      onBlur={() => setDraftText(null)}
    />
  );
}

function formatDeltaPts(delta: number): string {
  if (Math.abs(delta) < 0.05) return 'On target (0.0 pts)';
  const sign = delta > 0 ? '+' : '−';
  return `${sign}${Math.abs(delta).toFixed(1)} pts vs target`;
}

export function BudgetStrategyCard({
  savedConfig,
  draftConfig,
  evaluation,
  isSelecting,
  saveError,
  onChangeDraft,
  onSaveStrategy,
  onStartChangeStrategy,
  onCancelChangeStrategy,
  onResetDraftDefault,
}: BudgetStrategyCardProps) {
  const showSelector = isSelecting || savedConfig === null;
  const activePreset = BUDGET_STRATEGY_PRESETS.find((p) => p.id === draftConfig.strategyId);
  const isDraftDefault =
    draftConfig.strategyId === 'balanced_60_40' &&
    draftConfig.transactionsPct === 60 &&
    draftConfig.stocksAssetsPct === 40;

  if (showSelector) {
    return (
      <section className="bd-panel bd-reveal bd-strategy" aria-labelledby="budget-strategy-heading">
        <div className="bd-panel-heading">
          <div>
            <p className="bd-eyebrow">BUDGETING STRATEGY</p>
            <h3 id="budget-strategy-heading">Select a budgeting strategy</h3>
            <p>
              Choose how your target split divides between transactions &amp; recurring expenses and
              stocks &amp; personal assets. The default is 60% / 40%.
            </p>
          </div>
          {savedConfig !== null && (
            <button type="button" className="bd-button" onClick={onCancelChangeStrategy}>
              Cancel
            </button>
          )}
        </div>

        <form
          className="bd-strategy-setup"
          onSubmit={(e) => {
            e.preventDefault();
            onSaveStrategy(draftConfig);
          }}
        >
          <div className="bd-strategy-controls">
            <label className="bd-strategy-field">
              <span>Budgeting strategy</span>
              <select
                aria-label="Budgeting strategy"
                value={draftConfig.strategyId}
                onChange={(e) =>
                  onChangeDraft(strategyFromPreset(e.target.value as BudgetStrategyId, draftConfig))
                }
              >
                {BUDGET_STRATEGY_PRESETS.map((preset) => (
                  <option key={preset.id} value={preset.id}>
                    {preset.label}
                  </option>
                ))}
                <option value="custom">
                  Custom ({draftConfig.transactionsPct}% / {draftConfig.stocksAssetsPct}%)
                </option>
              </select>
            </label>

            <div className="bd-strategy-slider-group">
              <div className="bd-strategy-slider-header">
                <span>Target split slider</span>
                <strong>
                  {draftConfig.transactionsPct}% Transactions / {draftConfig.stocksAssetsPct}%
                  Stocks &amp; Assets
                </strong>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                step={1}
                value={draftConfig.transactionsPct}
                aria-label="Target percentage for transactions and recurring expenses"
                onChange={(e) => onChangeDraft(strategyFromTransactionsPct(Number(e.target.value)))}
              />
            </div>

            <div className="bd-strategy-pct-pair">
              <label className="bd-strategy-field">
                <span>Transactions &amp; recurring (%)</span>
                <PctNumberInput
                  value={draftConfig.transactionsPct}
                  ariaLabel="Transactions and recurring percentage"
                  onCommit={(val) => onChangeDraft(strategyFromTransactionsPct(val))}
                />
              </label>
              <label className="bd-strategy-field">
                <span>Stocks &amp; assets (%)</span>
                <PctNumberInput
                  value={draftConfig.stocksAssetsPct}
                  ariaLabel="Stocks and assets percentage"
                  onCommit={(val) => onChangeDraft(strategyFromStocksAssetsPct(val))}
                />
              </label>
            </div>
          </div>

          {saveError && (
            <p className="bd-strategy-error" role="alert">
              {saveError}
            </p>
          )}

          <div className="bd-strategy-setup-footer">
            <p className="bd-strategy-desc">
              {activePreset
                ? activePreset.description
                : `Custom allocation targeting ${draftConfig.transactionsPct}% transactions & recurring expenses and ${draftConfig.stocksAssetsPct}% stocks & assets.`}
            </p>
            <div className="bd-strategy-setup-actions">
              <button
                type="button"
                className="bd-button"
                disabled={isDraftDefault}
                onClick={onResetDraftDefault}
              >
                Reset 60/40
              </button>
              <button type="submit" className="bd-button bd-primary">
                Save strategy
              </button>
            </div>
          </div>
        </form>
      </section>
    );
  }

  return (
    <section className="bd-panel bd-reveal bd-strategy" aria-labelledby="budget-strategy-heading">
      <div className="bd-panel-heading">
        <div>
          <p className="bd-eyebrow">BUDGETING STRATEGY</p>
          <h3 id="budget-strategy-heading">{budgetStrategyLabel(savedConfig)}</h3>
          <p>
            Tracking transactions &amp; recurring expenses ({savedConfig.transactionsPct}%) against
            stocks &amp; personal assets ({savedConfig.stocksAssetsPct}%).
          </p>
        </div>
        <div className="bd-strategy-header-actions">
          <span
            className={`bd-strategy-badge bd-strategy-status-${evaluation.status}`}
            role="status"
            aria-live="polite"
          >
            {evaluation.hasData && evaluation.accuracyPct !== null
              ? `${evaluation.accuracyPct.toFixed(1)}% accurate · ${evaluation.statusLabel}`
              : evaluation.statusLabel}
          </span>
          <button type="button" className="bd-button" onClick={onStartChangeStrategy}>
            Change strategy
          </button>
        </div>
      </div>

      <div className="bd-strategy-bars" aria-label="Target versus actual allocation comparison">
        <div className="bd-strategy-bar-row">
          <div className="bd-strategy-bar-meta">
            <span>Target split</span>
            <span>
              {savedConfig.transactionsPct}% Transactions &amp; recurring ·{' '}
              {savedConfig.stocksAssetsPct}% Stocks &amp; assets
            </span>
          </div>
          <div
            className="bd-strategy-track"
            role="img"
            aria-label={`Target ${savedConfig.transactionsPct}% transactions and ${savedConfig.stocksAssetsPct}% stocks and assets`}
          >
            {savedConfig.transactionsPct > 0 && (
              <span
                className="bd-strategy-fill-tx"
                style={{ width: `${savedConfig.transactionsPct}%` }}
              />
            )}
            {savedConfig.stocksAssetsPct > 0 && (
              <span
                className="bd-strategy-fill-assets"
                style={{ width: `${savedConfig.stocksAssetsPct}%` }}
              />
            )}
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
                {evaluation.actualTransactionsPct > 0 && (
                  <span
                    className="bd-strategy-fill-tx"
                    style={{ width: `${evaluation.actualTransactionsPct}%` }}
                  />
                )}
                {evaluation.actualStocksAssetsPct > 0 && (
                  <span
                    className="bd-strategy-fill-assets"
                    style={{ width: `${evaluation.actualStocksAssetsPct}%` }}
                  />
                )}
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
                : `${evaluation.deviationPts.toFixed(1)} percentage points away from ${savedConfig.transactionsPct}/${savedConfig.stocksAssetsPct} target.`}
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
              ? `Actual ${evaluation.actualTransactionsPct.toFixed(1)}% vs ${savedConfig.transactionsPct}% target · `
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
              ? `Actual ${evaluation.actualStocksAssetsPct.toFixed(1)}% vs ${savedConfig.stocksAssetsPct}% target · `
              : ''}
            {dollars(evaluation.stocksDollars)} stocks + {dollars(evaluation.assetsDollars)}{' '}
            personal assets
          </small>
        </article>
      </div>

      <p className="bd-note">
        {evaluation.hasData
          ? `At your current ${dollars(evaluation.combinedTotalDollars)} combined total, a ${savedConfig.transactionsPct}/${savedConfig.stocksAssetsPct} split equals ${dollars(evaluation.targetTransactionsDollars)} in transactions & recurring and ${dollars(evaluation.targetStocksAssetsDollars)} in stocks & assets. Active recurring templates are normalized to monthly amounts and not double-counted when occurrences are generated.`
          : 'Record an expense transaction, add a recurring bill, track a stock position, or add a personal asset below to measure how closely you follow your selected strategy.'}
      </p>
    </section>
  );
}

export interface BudgetStrategyPanelProps {
  userId: number;
  isDemo: boolean;
  transactions: Transaction[];
  recurring: RecurringTransaction[];
  totalPortfolioValue: number;
  graphNodes: GraphNode[];
}

// Keyed by account scope in BudgetingTab so switching accounts resets draft/selection state cleanly.
export function BudgetStrategyPanel({
  userId,
  isDemo,
  transactions,
  recurring,
  totalPortfolioValue,
  graphNodes,
}: BudgetStrategyPanelProps) {
  const [savedConfig, setSavedConfig] = useState<BudgetStrategyConfig | null>(() =>
    loadSavedBudgetStrategy(userId, isDemo),
  );
  const [draftConfig, setDraftConfig] = useState<BudgetStrategyConfig>(
    () => savedConfig ?? { ...DEFAULT_BUDGET_STRATEGY },
  );
  const [isSelecting, setIsSelecting] = useState(() => savedConfig === null);
  const [saveError, setSaveError] = useState<string | null>(null);

  const activeConfig = savedConfig ?? draftConfig;
  const evaluation = useMemo(
    () =>
      evaluateBudgetStrategy({
        transactions,
        recurring,
        totalPortfolioValue,
        graphNodes,
        config: activeConfig,
      }),
    [transactions, recurring, totalPortfolioValue, graphNodes, activeConfig],
  );

  const handleChangeDraft = (next: BudgetStrategyConfig) => {
    setSaveError(null);
    setDraftConfig(next);
    setIsSelecting(true);
  };

  const handleSaveStrategy = (next: BudgetStrategyConfig) => {
    const normalized = normalizeBudgetStrategyConfig(next);
    if (!saveBudgetStrategy(userId, isDemo, normalized)) {
      setSaveError(
        !isDemo && userId <= 0
          ? 'Sign in to save your budgeting strategy.'
          : 'Could not save your budgeting strategy to browser storage. Check storage permissions and try again.',
      );
      return;
    }
    setSaveError(null);
    setSavedConfig(normalized);
    setDraftConfig(normalized);
    setIsSelecting(false);
  };

  const handleStartChangeStrategy = () => {
    setSaveError(null);
    setDraftConfig(savedConfig ?? { ...DEFAULT_BUDGET_STRATEGY });
    setIsSelecting(true);
  };

  const handleCancelChangeStrategy = () => {
    if (!savedConfig) return;
    setSaveError(null);
    setDraftConfig(savedConfig);
    setIsSelecting(false);
  };

  const handleResetDraftDefault = () => {
    handleChangeDraft({ ...DEFAULT_BUDGET_STRATEGY });
  };

  return (
    <BudgetStrategyCard
      savedConfig={savedConfig}
      draftConfig={draftConfig}
      evaluation={evaluation}
      isSelecting={isSelecting}
      saveError={saveError}
      onChangeDraft={handleChangeDraft}
      onSaveStrategy={handleSaveStrategy}
      onStartChangeStrategy={handleStartChangeStrategy}
      onCancelChangeStrategy={handleCancelChangeStrategy}
      onResetDraftDefault={handleResetDraftDefault}
    />
  );
}
