import {
  activeGraph,
  assumptionsFor,
  totals,
  debtPayment,
  expenseAmount,
  recurringToMonthlyAmount,
  type GraphData,
} from '../common/finance';
import { planGraph } from '../workspace/cash-flow-groups';
import type { CsvRows } from '../common/csv-export';

export const flowCategories = [
  { key: 'expenses', label: 'Living expenses', color: 'var(--ui-paint-fbbf24)' },
  { key: 'payments', label: 'Loan payments', color: 'var(--ui-paint-fb7185)' },
  { key: 'plannedSavings', label: 'Cash savings', color: 'var(--ui-paint-22d3ee)' },
  { key: 'plannedInvestment', label: 'Investing', color: 'var(--ui-paint-60a5fa)' },
  { key: 'unassigned', label: 'Unassigned cash', color: 'var(--color-mint)' },
] as const;

// Derived visual amounts from the shared budget engine, without treating account balances as recurring income.
export function cashFlowModel(raw: GraphData) {
  const graph = activeGraph(planGraph(raw));
  const budget = totals(graph);
  const transfers = new Map<string, { fixed: number; percent: number }>();
  const byId = new Map(graph.nodes.map((node) => [node.id, node]));
  for (const edge of graph.edges) {
    const source = byId.get(edge.sourceNodeId),
      target = byId.get(edge.targetNodeId);
    if (
      !source ||
      !target ||
      source.disabled ||
      target.disabled ||
      !['INCOME', 'CHECKING'].includes(source.nodeType) ||
      !['SAVINGS', 'INVESTMENT'].includes(target.nodeType)
    )
      continue;
    const entry = transfers.get(target.id) ?? { fixed: 0, percent: 0 };
    entry.fixed += edge.monthlyFixedFlow ?? 0;
    entry.percent += edge.percentageFlow ?? 0;
    transfers.set(target.id, entry);
  }
  const available = Math.max(0, budget.surplus);
  const fixed = [...transfers.values()].reduce((s, v) => s + v.fixed, 0);
  const percent = [...transfers.values()].reduce((s, v) => s + v.percent, 0);
  const fixedScale = fixed ? Math.min(1, available / fixed) : 0;
  const afterFixed = Math.max(0, available - fixed * fixedScale);
  const rows = graph.nodes
    .filter((node) =>
      ['INCOME', 'EXPENSE', 'DEBT', 'SAVINGS', 'INVESTMENT'].includes(node.nodeType),
    )
    .map((node) => {
      const transfer = transfers.get(node.id);
      const amount = node.disabled
        ? 0
        : node.nodeType === 'INCOME'
          ? recurringToMonthlyAmount(node.amountOrBalance, node.frequency, node.intervalCount)
          : node.nodeType === 'EXPENSE'
            ? expenseAmount(node, graph)
            : node.nodeType === 'DEBT'
              ? debtPayment(node, graph)
              : transfer
                ? transfer.fixed * fixedScale +
                  (afterFixed * transfer.percent) / Math.max(100, percent)
                : 0;
      return { node, amount };
    });
  const allocations = flowCategories.map((category) => ({
    ...category,
    value: budget[category.key],
  }));
  const allocationTotal = allocations.reduce((sum, item) => sum + item.value, 0);
  const commitments = budget.expenses + budget.payments;
  const reserve = Math.max(
    0,
    graph.nodes
      .filter((n) => !n.disabled && ['CHECKING', 'SAVINGS'].includes(n.nodeType))
      .reduce((sum, n) => sum + n.amountOrBalance, 0),
  );
  return {
    graph,
    budget,
    settings: assumptionsFor(graph),
    rows,
    allocations,
    allocationTotal,
    commitments,
    reserve,
    shortfall: Math.max(0, -budget.surplus),
    savingRate:
      budget.takeHome > 0
        ? (budget.plannedSavings + budget.plannedInvestment) / budget.takeHome
        : 0,
    reserveMonths: commitments > 0 ? reserve / commitments : null,
  };
}

// Exported annualized planning amounts separately from recorded transactions and future forecasts.
export function cashFlowCsv(model: ReturnType<typeof cashFlowModel>): CsvRows {
  return [
    ['FinApp cash-flow plan'],
    ['Current monthly amounts multiplied by 12 are annualized, not a forecast. USD.'],
    ['Income basis', model.settings.incomeBasis],
    ['Effective tax estimate (%)', model.settings.taxRate],
    ['Category', 'Monthly (USD)', 'Annualized (USD)'],
    ['Entered income', model.budget.income, model.budget.income * 12],
    ['Estimated tax', model.budget.taxes, model.budget.taxes * 12],
    ['Take-home pay', model.budget.takeHome, model.budget.takeHome * 12],
    ...model.allocations.map((item) => [item.label, item.value, item.value * 12]),
    ['Funding gap', model.shortfall, model.shortfall * 12],
    [],
    ['Flow', 'Type', 'Included', 'Monthly (USD)', 'Annualized (USD)'],
    ...model.rows.map((row) => [
      row.node.name,
      row.node.nodeType,
      !row.node.disabled,
      row.amount,
      row.amount * 12,
    ]),
  ];
}
