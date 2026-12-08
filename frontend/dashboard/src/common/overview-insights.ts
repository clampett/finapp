import { activeGraph, totals, type GraphData } from './finance';
import { planGraph } from '../workspace/cash-flow-groups';
import type { CsvRows } from './csv-export';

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
