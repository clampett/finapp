import type { GraphData, SimulationType } from '../common/finance';

export const simulationModels: { value: SimulationType; label: string }[] = [
  { value: 'monte_carlo', label: 'Monte Carlo' },
  { value: 'markov', label: 'Markov regimes' },
  { value: 'debt', label: 'Debt payoff' },
];

// Required an explicit active selection for every model; debt runs additionally required an outstanding selected loan.
export function canSimulateSelection(graph: GraphData, type: SimulationType) {
  return type === 'debt'
    ? graph.nodes.some((node) => node.nodeType === 'DEBT' && node.amountOrBalance > 0)
    : graph.nodes.length > 0;
}
