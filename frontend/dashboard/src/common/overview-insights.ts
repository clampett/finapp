import { activeGraph, totals, type GraphData } from './finance';
import { planGraph } from '../workspace/cash-flow-groups';
import type { CsvRows } from './csv-export';
import type { Holding } from '../investing/portfolio';

// Derived summary graphics from the same active real-plan balances and budget used elsewhere.
export function overviewInsights(raw: GraphData, portfolioValue = 0) {
  const graph = activeGraph(planGraph(raw));
  const t = totals(graph, portfolioValue);
  const commitments = t.expenses + t.payments;
  const reserves = Math.max(
    0,
    graph.nodes
      .filter((n) => !n.disabled && ['CHECKING', 'SAVINGS'].includes(n.nodeType))
      .reduce((s, n) => s + n.amountOrBalance, 0),
  );
  return {
    graph,
    t,
    commitments,
    reserves,
    coverage: t.takeHome > 0 ? commitments / t.takeHome : null,
    reserveMonths: commitments > 0 ? reserves / commitments : null,
    activeCount: graph.nodes.filter((n) => !n.disabled).length,
    assetShare: t.assets + t.debt > 0 ? t.assets / (t.assets + t.debt) : 0,
  };
}

// Exported point-in-time balances and monthly planning equivalents in separately labeled sections.
export function overviewCsv(model: ReturnType<typeof overviewInsights>): CsvRows {
  const { t } = model;
  return [
    ['FinApp overview snapshot'],
    ['USD. Scenario balances and available portfolio valuations; not a forecast.'],
    ['Balance sheet', 'USD'],
    ['Assets', t.assets],
    ['Liabilities including overdrafts', t.debt],
    ['Net worth', t.netWorth],
    ['Liquid reserves net of overdrafts', model.reserves],
    [],
    ['Monthly plan', 'USD per month'],
    ['Entered income', t.income],
    ['Estimated tax', t.taxes],
    ['Take-home pay', t.takeHome],
    ['Living expenses', t.expenses],
    ['Required loan payments', t.payments],
    ['After bills', t.surplus],
    ['Funded savings transfers', t.plannedSavings],
    ['Funded investment transfers', t.plannedInvestment],
    ['Unassigned cash', t.unassigned],
  ];
}

export interface HoldingPositionSummary {
  symbol: string;
  companyName: string | null;
  shares: number;
  lastPrice: number;
  marketValue: number;
  costBasis: number;
  gainLoss: number | null;
  gainLossPct: number | null;
  weightPct: number;
}

// Aggregated stock holdings by ticker so Portfolio Focus displays accurate weights and unrealized returns.
export function summarizeHoldings(holdings: Holding[]): {
  positions: HoldingPositionSummary[];
  totalValue: number;
  topConcentrationPct: number;
} {
  const grouped = new Map<
    string,
    {
      symbol: string;
      companyName: string | null;
      shares: number;
      lastPrice: number;
      marketValue: number;
      costBasis: number;
      hasCostBasis: boolean;
    }
  >();

  for (const h of holdings) {
    const symbol = h.symbol?.trim().toUpperCase();
    const shares = Number(h.shares);
    const price = Number(h.lastPrice ?? 0);
    if (!symbol || !Number.isFinite(shares) || shares <= 0) continue;
    const validPrice = Number.isFinite(price) && price > 0 ? price : 0;
    const marketValue = shares * validPrice;
    const purchase = Number(h.purchasePrice ?? 0);
    const hasPurchase = Number.isFinite(purchase) && purchase > 0;

    const existing = grouped.get(symbol);
    if (existing) {
      existing.shares += shares;
      existing.marketValue += marketValue;
      if (validPrice > 0) existing.lastPrice = validPrice;
      if (!existing.companyName && h.companyName) existing.companyName = h.companyName;
      if (hasPurchase) {
        existing.costBasis += shares * purchase;
      }
      // Required a known cost for every lot before reporting a gain for the combined holding.
      existing.hasCostBasis = existing.hasCostBasis && hasPurchase && validPrice > 0;
    } else {
      grouped.set(symbol, {
        symbol,
        companyName: h.companyName ?? null,
        shares,
        lastPrice: validPrice,
        marketValue,
        costBasis: hasPurchase ? shares * purchase : 0,
        hasCostBasis: hasPurchase && validPrice > 0,
      });
    }
  }

  const totalValue = Array.from(grouped.values()).reduce((sum, item) => sum + item.marketValue, 0);
  const positions: HoldingPositionSummary[] = Array.from(grouped.values())
    .sort((a, b) => b.marketValue - a.marketValue || a.symbol.localeCompare(b.symbol))
    .map((item) => {
      const gainLoss =
        item.hasCostBasis && item.marketValue > 0 ? item.marketValue - item.costBasis : null;
      const gainLossPct =
        gainLoss !== null && item.costBasis > 0 ? (gainLoss / item.costBasis) * 100 : null;
      const weightPct = totalValue > 0 ? (item.marketValue / totalValue) * 100 : 0;
      return {
        symbol: item.symbol,
        companyName: item.companyName,
        shares: item.shares,
        lastPrice: item.lastPrice,
        marketValue: item.marketValue,
        costBasis: item.costBasis,
        gainLoss,
        gainLossPct,
        weightPct,
      };
    });

  return {
    positions,
    totalValue,
    topConcentrationPct: positions.length > 0 ? positions[0].weightPct : 0,
  };
}

export function annualizedDividendTotal(
  dividendFlows: { amount: number; frequency: string; interval_count?: number }[],
): number {
  const periodsPerYear: Record<string, number> = {
    monthly: 12,
    quarterly: 4,
    semiannual: 2,
    annual: 1,
  };
  return dividendFlows.reduce((sum, flow) => {
    const periods = periodsPerYear[flow.frequency] ?? 0;
    const interval = Math.max(1, flow.interval_count ?? 1);
    const amount = Number(flow.amount);
    if (!periods || !Number.isFinite(amount) || amount <= 0) return sum;
    return sum + (amount * periods) / interval;
  }, 0);
}
