import { totals, type GraphData } from '../common/finance';
import { planGraph } from '../workspace/cash-flow-groups';

export type BudgetStrategyId =
  | 'balanced_60_40'
  | 'pay_yourself_first_80_20'
  | 'wealth_builder_70_30'
  | 'aggressive_investing_50_50'
  | 'custom';

export interface BudgetStrategyPreset {
  id: Exclude<BudgetStrategyId, 'custom'>;
  label: string;
  description: string;
  transactionsPct: number;
  stocksAssetsPct: number;
}

export interface BudgetStrategyConfig {
  strategyId: BudgetStrategyId;
  transactionsPct: number;
  stocksAssetsPct: number;
}

export const BUDGET_STRATEGY_PRESETS: readonly BudgetStrategyPreset[] = [
  {
    id: 'balanced_60_40',
    label: 'Balanced 60 / 40 (Default)',
    description: '60% monthly spending and debt payments, 40% saving and investment transfers.',
    transactionsPct: 60,
    stocksAssetsPct: 40,
  },
  {
    id: 'pay_yourself_first_80_20',
    label: '80 / 20 Pay Yourself First',
    description:
      'Allows up to 80% for monthly spending and debt payments while dedicating 20% to saving and investing.',
    transactionsPct: 80,
    stocksAssetsPct: 20,
  },
  {
    id: 'wealth_builder_70_30',
    label: '70 / 30 Wealth Builder',
    description:
      '70% monthly spending and debt payments paired with 30% saving and investment transfers.',
    transactionsPct: 70,
    stocksAssetsPct: 30,
  },
  {
    id: 'aggressive_investing_50_50',
    label: '50 / 50 Aggressive Investing',
    description:
      'Equal 50% split between monthly spending and debt payments and saving and investment transfers.',
    transactionsPct: 50,
    stocksAssetsPct: 50,
  },
];

export const DEFAULT_BUDGET_STRATEGY: BudgetStrategyConfig = {
  strategyId: 'balanced_60_40',
  transactionsPct: 60,
  stocksAssetsPct: 40,
};

function clampPct(value: number, fallback: number): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.max(0, Math.min(100, Math.round(value)));
}

export function normalizeStrategyPercentages(transactionsPct: number): {
  transactionsPct: number;
  stocksAssetsPct: number;
} {
  const tx = clampPct(transactionsPct, DEFAULT_BUDGET_STRATEGY.transactionsPct);
  return {
    transactionsPct: tx,
    stocksAssetsPct: 100 - tx,
  };
}

export function matchingPresetId(transactionsPct: number): BudgetStrategyId {
  const match = BUDGET_STRATEGY_PRESETS.find((p) => p.transactionsPct === transactionsPct);
  return match ? match.id : 'custom';
}

export function strategyFromTransactionsPct(transactionsPct: number): BudgetStrategyConfig {
  const { transactionsPct: tx, stocksAssetsPct } = normalizeStrategyPercentages(transactionsPct);
  return {
    strategyId: matchingPresetId(tx),
    transactionsPct: tx,
    stocksAssetsPct,
  };
}

export function strategyFromStocksAssetsPct(stocksAssetsPct: number): BudgetStrategyConfig {
  const stocks = clampPct(stocksAssetsPct, DEFAULT_BUDGET_STRATEGY.stocksAssetsPct);
  return strategyFromTransactionsPct(100 - stocks);
}

export function strategyFromPreset(
  strategyId: BudgetStrategyId,
  current: BudgetStrategyConfig = DEFAULT_BUDGET_STRATEGY,
): BudgetStrategyConfig {
  if (strategyId === 'custom') {
    const { transactionsPct, stocksAssetsPct } = normalizeStrategyPercentages(
      current.transactionsPct,
    );
    return {
      strategyId: 'custom',
      transactionsPct,
      stocksAssetsPct,
    };
  }
  const preset =
    BUDGET_STRATEGY_PRESETS.find((p) => p.id === strategyId) ?? BUDGET_STRATEGY_PRESETS[0];
  return {
    strategyId: preset.id,
    transactionsPct: preset.transactionsPct,
    stocksAssetsPct: preset.stocksAssetsPct,
  };
}

export function normalizeBudgetStrategyConfig(
  config: Partial<BudgetStrategyConfig> | null | undefined,
): BudgetStrategyConfig {
  const { transactionsPct, stocksAssetsPct } = normalizeStrategyPercentages(
    Number(config?.transactionsPct),
  );
  const derivedId = matchingPresetId(transactionsPct);
  const strategyId: BudgetStrategyId = config?.strategyId === 'custom' ? 'custom' : derivedId;
  return {
    strategyId,
    transactionsPct,
    stocksAssetsPct,
  };
}

function hasValidStrategyScope(userId: number, isDemo: boolean): boolean {
  return isDemo || (Number.isFinite(userId) && userId > 0);
}

export function budgetStrategyStorageKey(userId: number, isDemo: boolean): string {
  const scopedId = isDemo ? userId || 1 : Number.isFinite(userId) && userId > 0 ? userId : 0;
  return `finapp-budget-strategy-v1:${isDemo ? 'demo' : 'user'}:${scopedId}`;
}

export function budgetStrategyLabel(config: BudgetStrategyConfig): string {
  const preset = BUDGET_STRATEGY_PRESETS.find((p) => p.id === config.strategyId);
  return preset ? preset.label : `Custom (${config.transactionsPct}% / ${config.stocksAssetsPct}%)`;
}

export function loadSavedBudgetStrategy(
  userId: number,
  isDemo: boolean,
): BudgetStrategyConfig | null {
  if (typeof localStorage === 'undefined' || !hasValidStrategyScope(userId, isDemo)) return null;
  try {
    const raw = localStorage.getItem(budgetStrategyStorageKey(userId, isDemo));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<BudgetStrategyConfig> | null;
    if (!parsed || typeof parsed !== 'object' || !Number.isFinite(Number(parsed.transactionsPct))) {
      return null;
    }
    return normalizeBudgetStrategyConfig(parsed);
  } catch {
    return null;
  }
}

export function loadBudgetStrategy(userId: number, isDemo: boolean): BudgetStrategyConfig {
  return loadSavedBudgetStrategy(userId, isDemo) ?? { ...DEFAULT_BUDGET_STRATEGY };
}

export function saveBudgetStrategy(
  userId: number,
  isDemo: boolean,
  config: BudgetStrategyConfig,
): boolean {
  if (typeof localStorage === 'undefined' || !hasValidStrategyScope(userId, isDemo)) return false;
  try {
    const payload = normalizeBudgetStrategyConfig(config);
    localStorage.setItem(budgetStrategyStorageKey(userId, isDemo), JSON.stringify(payload));
    return true;
  } catch {
    return false;
  }
}

export type BudgetStrategyStatus = 'empty' | 'on_target' | 'close' | 'off_target';

export interface BudgetStrategyEvaluation {
  hasData: boolean;
  spendingMonthlyDollars: number;
  debtMonthlyDollars: number;
  commitmentsMonthlyDollars: number;
  investmentMonthlyDollars: number;
  savingsMonthlyDollars: number;
  savingMonthlyDollars: number;
  allocatedMonthlyDollars: number;
  actualTransactionsPct: number;
  actualStocksAssetsPct: number;
  targetTransactionsPct: number;
  targetStocksAssetsPct: number;
  targetTransactionsDollars: number;
  targetStocksAssetsDollars: number;
  transactionsDeltaPts: number;
  stocksAssetsDeltaPts: number;
  deviationPts: number;
  accuracyPct: number | null;
  status: BudgetStrategyStatus;
  statusLabel: string;
}

function toCents(amount: unknown): number {
  const num = Number(amount);
  if (!Number.isFinite(num) || num <= 0) return 0;
  return Math.round(num * 100);
}

// Compared monthly commitments with funded monthly transfers; excluded balances and ledger history.
export function evaluateBudgetStrategy({
  graph,
  config,
}: {
  graph: GraphData;
  config: BudgetStrategyConfig;
}): BudgetStrategyEvaluation {
  const { transactionsPct: targetTransactionsPct, stocksAssetsPct: targetStocksAssetsPct } =
    normalizeStrategyPercentages(config.transactionsPct);
  const monthly = totals(planGraph(graph));
  const recordedCents = toCents(monthly.expenses);
  const recurringCents = toCents(monthly.payments);
  const transactionsCents = recordedCents + recurringCents;
  const stocksCents = toCents(monthly.plannedInvestment);
  const assetsCents = toCents(monthly.plannedSavings);

  const stocksAssetsCents = stocksCents + assetsCents;
  const totalCents = transactionsCents + stocksAssetsCents;

  const spendingMonthlyDollars = recordedCents / 100;
  const debtMonthlyDollars = recurringCents / 100;
  const commitmentsMonthlyDollars = transactionsCents / 100;
  const investmentMonthlyDollars = stocksCents / 100;
  const savingsMonthlyDollars = assetsCents / 100;
  const savingMonthlyDollars = stocksAssetsCents / 100;
  const allocatedMonthlyDollars = totalCents / 100;

  if (totalCents <= 0) {
    return {
      hasData: false,
      spendingMonthlyDollars,
      debtMonthlyDollars,
      commitmentsMonthlyDollars,
      investmentMonthlyDollars,
      savingsMonthlyDollars,
      savingMonthlyDollars,
      allocatedMonthlyDollars: 0,
      actualTransactionsPct: 0,
      actualStocksAssetsPct: 0,
      targetTransactionsPct,
      targetStocksAssetsPct,
      targetTransactionsDollars: 0,
      targetStocksAssetsDollars: 0,
      transactionsDeltaPts: 0,
      stocksAssetsDeltaPts: 0,
      deviationPts: 0,
      accuracyPct: null,
      status: 'empty',
      statusLabel: 'No data yet',
    };
  }

  const rawTxPct = (transactionsCents / totalCents) * 100;
  const actualTransactionsPct = Math.round(rawTxPct * 10) / 10;
  const actualStocksAssetsPct = Math.round((100 - actualTransactionsPct) * 10) / 10;
  const rawDelta = rawTxPct - targetTransactionsPct;
  const transactionsDeltaPts = Math.round(rawDelta * 10) / 10;
  const stocksAssetsDeltaPts = Math.round(-rawDelta * 10) / 10;
  const deviationPts = Math.round(Math.abs(rawDelta) * 10) / 10;
  const accuracyPct = Math.round(Math.max(0, Math.min(100, 100 - Math.abs(rawDelta))) * 10) / 10;

  const targetTransactionsCents = Math.round((totalCents * targetTransactionsPct) / 100);
  const targetStocksAssetsCents = totalCents - targetTransactionsCents;

  let status: BudgetStrategyStatus = 'off_target';
  let statusLabel = 'Outside target range';
  if (accuracyPct >= 90) {
    status = 'on_target';
    statusLabel = 'On target';
  } else if (accuracyPct >= 75) {
    status = 'close';
    statusLabel = 'Close to target';
  }

  return {
    hasData: true,
    spendingMonthlyDollars,
    debtMonthlyDollars,
    commitmentsMonthlyDollars,
    investmentMonthlyDollars,
    savingsMonthlyDollars,
    savingMonthlyDollars,
    allocatedMonthlyDollars,
    actualTransactionsPct,
    actualStocksAssetsPct,
    targetTransactionsPct,
    targetStocksAssetsPct,
    targetTransactionsDollars: targetTransactionsCents / 100,
    targetStocksAssetsDollars: targetStocksAssetsCents / 100,
    transactionsDeltaPts,
    stocksAssetsDeltaPts,
    deviationPts,
    accuracyPct,
    status,
    statusLabel,
  };
}
